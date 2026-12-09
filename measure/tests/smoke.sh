#!/bin/bash
# Docker smoke test for the measurement container (docs/08 Verification, smoke checks 1-6).
# Needs Docker and python3. Measures a tiny local site, not the open web: fixture_site.py
# serves it on the host and the container reaches it as hobbes-fixture.test (SiteOne's
# security analyzer skipped every URL on host.docker.internal).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
MEASURE="$HERE/.."
HAZEL_TOOLS="$HERE/../../reference-projects/hazel/hobbes/tools"
SITE_PORT=8765
HOST="hobbes-fixture.test:$SITE_PORT"
NAME=hobbes-measure-smoke
T="$(mktemp -d)"
SITE_PID=""

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  [ -z "$SITE_PID" ] || { kill "$SITE_PID"; wait "$SITE_PID"; } 2>/dev/null || true
  rm -rf "$T"
}
trap cleanup EXIT

step() { echo "== $*"; }

step "1. build"
docker build -q --platform linux/amd64 -t hobbes-measure "$MEASURE" >/dev/null

python3 "$HERE/fixture_site.py" "$SITE_PORT" &
SITE_PID=$!

step "2. health"
docker run -d --platform linux/amd64 --name "$NAME" -p 8080:8080 \
  --add-host hobbes-fixture.test:host-gateway hobbes-measure >/dev/null
for _ in $(seq 1 30); do curl -sf localhost:8080/health >/dev/null && break || sleep 1; done
[ "$(curl -s -o /dev/null -w '%{http_code}' localhost:8080/health)" = 200 ]

PAGES="[{\"label\":\"Home\",\"url\":\"http://$HOST/\"},{\"label\":\"Product\",\"url\":\"http://$HOST/products/a\"}]"
post() { curl -sN --max-time 1500 -X POST "localhost:8080/$1" -H 'Content-Type: application/json' -d "$2" > "$T/$3.ndjson"; }

# Parses a job's stream, saves its files under $T/raw, and checks it. $1 = stream name, $2 = check.
check() {
  python3 - "$T" "$1" "$2" <<'PY'
import json, sys
from pathlib import Path

t, name, kind = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
events = [json.loads(line) for line in (t / f"{name}.ndjson").read_text().splitlines()]
files = [e for e in events if "file" in e]
names = [e["file"] for e in files]
(t / "raw").mkdir(exist_ok=True)
for e in files:
    (t / "raw" / e["file"]).write_text(e["text"])

if kind == "challenge":
    assert len(events) == 1 and events[0]["error"] == "challenge", events
    sys.exit()

versions = events[-1]["done"]["versions"]
assert all(versions.get(k) for k in ("chrome", "lighthouse", "axe_core", "siteone", "node", "python")), versions

if kind in ("mobile", "desktop"):
    runs = [n for n in names if "-r" in n and n.endswith(".psi.json")]
    assert len(runs) == 10, runs                     # 2 pages x 5 runs
    assert names[:10] == runs, names                 # each run streamed as it landed, before the rest
    assert sum(n.endswith(".axe.json") for n in names) == 2, names
    for e in files:                                  # axe saw Lighthouse's emulation for this device
        if e["file"].endswith(".axe.json"):
            env = json.loads(e["text"])["axe"]["testEnvironment"]
            ua_mark = "Android" if kind == "mobile" else "Macintosh"
            assert env["windowWidth"] == {"mobile": 412, "desktop": 1350}[kind], env
            assert ua_mark in env["userAgent"] and "Headless" not in env["userAgent"], env
    assert f"ranges-{kind}.json" in names, names
    lh = json.loads(next(e["text"] for e in files if e["file"] == runs[0]))["lighthouseResult"]
    assert lh["lighthouseVersion"] == "13.7.0" and "Chrome/158." in lh["userAgent"], lh["userAgent"]
else:
    assert sum(n.endswith(".seo.json") for n in names) == 3, names   # 2 pages + site.seo.json
    assert "crawl.json" in names and "crawl-report.html" in names, names
PY
}

# Chrome processes in the container: `live_chrome` counts running ones, `zombie_chrome` exited
# ones nobody reaped.
chrome_in_state() {
  docker exec "$NAME" sh -c 'for s in /proc/[0-9]*/stat; do cat "$s" 2>/dev/null; echo; done' \
    | awk -v want="$1" '$2 ~ /^\(chrome/ && (want == "Z" ? $3 == "Z" : $3 != "Z")' | wc -l | tr -d ' '
}
live_chrome() { chrome_in_state live; }
zombie_chrome() { chrome_in_state Z; }

step "3. lab, both devices"
for device in mobile desktop; do
  post lab "{\"device\":\"$device\",\"pages\":$PAGES}" "$device"
  check "$device" "$device"
done
[ "$(zombie_chrome)" = 0 ] || { echo "zombie Chrome processes left after the lab jobs"; exit 1; }

step "4. a challenge page fails the run"
post lab "{\"device\":\"mobile\",\"pages\":[{\"url\":\"http://$HOST/blocked\"}]}" blocked
check blocked challenge
post lab "{\"device\":\"mobile\",\"pages\":[{\"url\":\"http://$HOST/blocked-untitled\"}]}" blocked-untitled
check blocked-untitled challenge

step "5. site job"
post site "{\"pages\":$PAGES,\"sample_path\":\"/products/\"}" site
check site site

step "6. parity: Hazel's unchanged evaluation.py reads the container's raw/"
cp -R "$MEASURE/hobbes/tools" "$T/tools"
cp "$HAZEL_TOOLS/evaluation.py" "$T/tools/evaluation.py"
cat > "$T/hobbes.toml" <<TOML
[[golden_path]]
label = "Home"
url = "http://$HOST/"
[[golden_path]]
label = "Product"
url = "http://$HOST/products/a"
[cycle]
sample_path = "/products/"
TOML
HOBBES_TOML="$T/hobbes.toml" python3 -I "$T/tools/evaluation.py" --run-dir "$T" --out "$T/02-evaluation.md" >/dev/null
# Each section must hold a finding, not just a heading (docs/08 smoke check 6).
for id in A11Y-1 SEO-1 PERF-1 SEC-1 BP-1; do
  grep -q "$id" "$T/02-evaluation.md" || { echo "evaluation.py found no $id"; exit 1; }
done

step "7. the axe pass fails for a host that doesn't resolve"
if docker exec "$NAME" node lab.mjs axe http://unresolvable.invalid/ mobile >/dev/null 2>&1; then
  echo "the axe pass exited 0 for an unresolvable host"; exit 1
fi


step "8. a timed-out run leaves no Chrome running"
docker exec "$NAME" sh -c "printf '[[golden_path]]\nurl = \"http://$HOST/\"\n' > /tmp/smoke.toml"
docker exec -e HOBBES_TOML=/tmp/smoke.toml -w /app/hobbes/tools "$NAME" python3 -c "
import subprocess, psi
try:
    psi.run_lab('lighthouse', 'http://$HOST/', 'mobile', 5)
except subprocess.TimeoutExpired:
    pass
else:
    raise SystemExit('the run finished inside 5 s, so no timeout was tested')
"
sleep 5
[ "$(live_chrome)" = 0 ] || { echo "Chrome still running after a timeout"; exit 1; }

# Starts a lab job and hangs up after $1 seconds. Prints the HTTP status it got.
hang_up_after() {
  curl -s -o /dev/null -w '%{http_code}' --max-time "$1" -X POST localhost:8080/lab \
    -H 'Content-Type: application/json' -d "{\"device\":\"mobile\",\"pages\":$PAGES}" || true
}

step "9. a caller that hangs up stops the job"
hang_up_after 20 >/dev/null
sleep 15
[ "$(live_chrome)" = 0 ] || { echo "Chrome still running after the caller hung up"; exit 1; }
[ "$(hang_up_after 3)" = 200 ] || { echo "the next job wasn't accepted"; exit 1; }
sleep 15

echo "smoke: all checks passed"
