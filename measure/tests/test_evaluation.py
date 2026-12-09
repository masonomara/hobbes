import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / "hobbes" / "tools"
HAZEL = HERE.parent.parent / "reference-projects" / "hazel" / "hobbes" / "tools" / "evaluation.py"
os.environ.setdefault("HOBBES_TOML", str(HERE / "fixtures" / "hobbes.toml"))
sys.path.insert(0, str(TOOLS))
import evaluation
import psi
import seo
import systems

PAGES = [("Home", "https://example.test/"), ("Product", "https://example.test/products/x")]
TOML = "".join(f'[[golden_path]]\nlabel = "{label}"\nurl = "{url}"\n\n' for label, url in PAGES)


def lighthouse(button_nodes=2):
    def binary(title, nodes):
        return {"title": title, "scoreDisplayMode": "binary", "score": 0,
                "details": {"items": nodes}}

    def node(sel):
        return {"node": {"selector": sel, "snippet": f"<{sel}>"}}

    return {"lighthouseResult": {
        "categories": {
            "accessibility": {"auditRefs": [{"id": "button-name"}, {"id": "image-alt"}]},
            "performance": {"score": 0.5, "auditRefs": [{"id": "render-blocking-insight"}]},
            "best-practices": {"auditRefs": [{"id": "errors-in-console"}]},
        },
        "audits": {
            "button-name": binary("Buttons have an accessible name",
                                  [node(f"button.b{i}") for i in range(button_nodes)]),
            "image-alt": binary("Images have alt", [node("img.hero")]),
            "render-blocking-insight": {
                "title": "Render blocking requests", "description": "Requests [block](https://x.test) paint.",
                "score": 0, "scoreDisplayMode": "metricSavings",
                "details": {"items": [{"url": "https://example.test/a.css", "wastedMs": 300}]}},
            "errors-in-console": {"title": "Errors in console", "scoreDisplayMode": "binary",
                                  "score": 0, "details": {"items": [{"description": "boom"}]}},
        },
        "runWarnings": [],
    }}


def crawl_json():
    return {
        "tables": {
            "seo": {"rows": [{"urlPathAndQuery": "/", "description": ""},
                             {"urlPathAndQuery": "/products/x", "description": "ok"}]},
            "security": {"rows": [{"header": "Content-Security-Policy", "critical": 1,
                                   "warning": 0, "recommendation": "Set a CSP"}]},
        },
        "summary": {"items": [{"text": "2 pages without aria"}]},
        "_detail": {"accessibility": [
            {"analysis": "missing-aria-labels", "severity": "critical", "occurs": 3,
             "detail": "<button>", "urls": ["https://example.test/"]}]},
    }


def build_raw(raw, button_nodes=2):
    raw.mkdir(parents=True, exist_ok=True)
    for _, url in PAGES:
        for strat in evaluation.STRATS:
            psi.cache_path(raw, url, strat).write_text(json.dumps(lighthouse(button_nodes)))
        seo.cache_path(raw, url).write_text(json.dumps(
            {"html": "<html><head><title>T</title></head><body><h1>A</h1><img src='/a.png'></body></html>"}))
    (raw / "crawl.json").write_text(json.dumps(crawl_json()))


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.run_dir = Path(self.tmp.name) / "2026-01-01-A"
        self.raw = self.run_dir / "raw"
        for p in (mock.patch.object(evaluation, "DEFAULT_URLS", PAGES),
                  mock.patch.object(psi, "golden_path", return_value=PAGES)):
            p.start()
            self.addCleanup(p.stop)


class Parity(Base):
    def test_markdown_matches_hazels_unchanged_evaluation(self):
        build_raw(self.raw)
        tools = Path(self.tmp.name) / "tools"
        shutil.copytree(TOOLS, tools, ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copy(HAZEL, tools / "evaluation.py")
        toml = Path(self.tmp.name) / "hobbes.toml"
        toml.write_text(TOML)
        env = {**os.environ, "HOBBES_TOML": str(toml)}

        def run(script, out):
            subprocess.run([sys.executable, str(script), "--run-dir", str(self.run_dir), "--out", str(out)],
                           check=True, env=env, capture_output=True)
            return [l for l in out.read_text().splitlines() if not l.startswith("Site:")]

        hazel = run(tools / "evaluation.py", Path(self.tmp.name) / "hazel.md")
        port = run(TOOLS / "evaluation.py", Path(self.tmp.name) / "port.md")
        self.assertEqual(hazel, port)
        text = "\n".join(port)
        for fid in ("A11Y-1", "SEO-1", "PERF-1", "SEC-1", "BP-1"):
            self.assertIn(f"### {fid} ·", text)


class Keys(Base):
    def catalog_json(self):
        return evaluation.as_json(evaluation.catalog(self.raw))

    def test_every_finding_has_a_unique_key_and_runs_repeat(self):
        build_raw(self.raw)
        first = self.catalog_json()
        keys = [f["key"] for f in first["findings"]]
        self.assertTrue(keys)
        self.assertTrue(all(keys))
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(first, self.catalog_json())

    def test_the_expected_keys_exist(self):
        build_raw(self.raw)
        keys = {f["key"] for f in self.catalog_json()["findings"]}
        self.assertLessEqual({
            "a11y/lighthouse/button-name", "a11y/lighthouse/image-alt", "a11y/siteone/missing-aria-labels",
            "seo/description-missing", "seo/image-alt", "perf/lab-score",
            "perf/lighthouse/render-blocking-insight", "sec/headers", "bp/lighthouse/errors-in-console",
        }, keys)

    def test_fewer_failing_nodes_change_the_title_not_the_key(self):
        build_raw(self.raw, button_nodes=2)
        before = {f["key"]: f["title"] for f in self.catalog_json()["findings"]}
        build_raw(self.raw, button_nodes=1)
        after = {f["key"]: f["title"] for f in self.catalog_json()["findings"]}
        key = "a11y/lighthouse/button-name"
        self.assertNotEqual(before[key], after[key])
        self.assertEqual(set(before), set(after))

    def test_a_long_golden_url_loads_its_own_seo_file(self):
        base = "https://example.test/" + "a" * 70
        pages = [("One", base + "1"), ("Two", base + "2")]
        self.assertEqual(psi._hazel_slug(pages[0][1]), psi._hazel_slug(pages[1][1]))
        self.raw.mkdir(parents=True)
        with mock.patch.object(evaluation, "DEFAULT_URLS", pages), \
             mock.patch.object(psi, "golden_path", return_value=pages):
            for label, url in pages:
                seo.cache_path(self.raw, url).write_text(json.dumps({"html": f"<p>{label}</p>"}))
            self.assertEqual(evaluation.load_seo(self.raw), {"One": "<p>One</p>", "Two": "<p>Two</p>"})

    def test_a_long_golden_url_loads_its_own_axe_file(self):
        base = "https://example.test/" + "a" * 70
        pages = [("One", base + "1"), ("Two", base + "2")]
        self.raw.mkdir(parents=True)
        with mock.patch.object(evaluation, "DEFAULT_URLS", pages), \
             mock.patch.object(psi, "golden_path", return_value=pages):
            for label, url in pages:
                axe = psi.cache_path(self.raw, url, "mobile").name.replace(".psi.json", ".axe.json")
                (self.raw / axe).write_text(json.dumps({"axe": {"page": label}}))
            self.assertEqual(evaluation.load_axe(self.raw),
                             {("One", "mobile"): {"page": "One"}, ("Two", "mobile"): {"page": "Two"}})

    def test_two_pages_with_one_label_keep_both_pages(self):
        pages = [("/products", "https://example.test/products/a"), ("/products", "https://example.test/products/b")]
        self.raw.mkdir(parents=True)
        with mock.patch.object(evaluation, "DEFAULT_URLS", pages), \
             mock.patch.object(psi, "golden_path", return_value=pages):
            for _, url in pages:
                for strat in evaluation.STRATS:
                    psi.cache_path(self.raw, url, strat).write_text(json.dumps({"lighthouseResult": {"u": url}}))
                    (self.raw / f"{psi.slug(url)}-{strat}.axe.json").write_text(json.dumps({"axe": {"u": url}}))
                seo.cache_path(self.raw, url).write_text(json.dumps({"html": url}))
            urls = {url for _, url in pages}
            self.assertEqual({v["u"] for v in evaluation.load_psi(self.raw).values()}, urls)
            self.assertEqual(len(evaluation.load_psi(self.raw)), 4)
            self.assertEqual({v["u"] for v in evaluation.load_axe(self.raw).values()}, urls)
            self.assertEqual(len(evaluation.load_axe(self.raw)), 4)
            self.assertEqual(set(evaluation.load_seo(self.raw).values()), urls)


class Systems(Base):
    def test_system_for_lookups_and_catch_alls(self):
        self.assertEqual(systems.system_for("a11y/lighthouse/image-alt", "A11Y"), "Images")
        self.assertEqual(systems.system_for("seo/image-alt", "SEO"), "Images")
        self.assertEqual(systems.system_for("perf/lighthouse/x", "PERF"), "Performance")

    def test_every_system_name_is_listed(self):
        for name in list(systems.BY_KEY.values()) + list(systems.CATCH_ALL.values()):
            self.assertIn(name, systems.SYSTEMS)

    def test_as_json_names_a_system_for_each_finding(self):
        build_raw(self.raw)
        out = evaluation.as_json(evaluation.catalog(self.raw))
        self.assertEqual(out["systems"], systems.SYSTEMS)
        for f in out["findings"]:
            self.assertIn(f["system"], systems.SYSTEMS)
        by_key = {f["key"]: f["system"] for f in out["findings"]}
        self.assertEqual(by_key["a11y/lighthouse/image-alt"], "Images")
        self.assertEqual(by_key["sec/headers"], "Response headers")


class Axe(Base):
    def test_only_rules_lighthouse_does_not_run_become_findings_after_hazels(self):
        build_raw(self.raw)
        before = evaluation.as_json(evaluation.catalog(self.raw))["findings"]
        before_a11y = [f["displayId"] + f["key"] for f in before if f["domain"] == "A11Y"]
        violations = [
            {"id": "button-name", "help": "h", "description": "d",
             "nodes": [{"target": ["button.x"], "html": "<button>"}]},
            {"id": "region", "help": "Content in landmarks", "description": "All content belongs in a landmark.",
             "nodes": [{"target": ["p.a"], "html": "<p>a</p>"},
                       {"target": [["#host", "p.inner"]], "html": "<p>b</p>"}]},
        ]
        psi_slug = psi.cache_path(self.raw, PAGES[0][1], "mobile").name.replace(".psi.json", "")
        (self.raw / f"{psi_slug}.axe.json").write_text(json.dumps({"axe": {"violations": violations}}))
        after = evaluation.as_json(evaluation.catalog(self.raw))["findings"]
        a11y = [f for f in after if f["domain"] == "A11Y"]
        self.assertEqual([f["displayId"] + f["key"] for f in a11y[:-1]], before_a11y)
        self.assertEqual(a11y[-1]["key"], "a11y/axe/region")
        self.assertNotIn("a11y/axe/button-name", [f["key"] for f in after])
        self.assertIn("#host >>> p.inner", "\n".join(a11y[-1]["evidence"]))
        self.assertEqual(a11y[-1]["title"], "region — 2 node(s)")


if __name__ == "__main__":
    unittest.main()
