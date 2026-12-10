#!/usr/bin/env python3
"""
evaluation.py — the problem catalog. Reads a scan's raw artifacts into a dense,
deterministic list of findings: every problem, with verbatim evidence, for an agent.
job.py turns it into findings.json (as_json() and render()).

WHY DETERMINISTIC: findings get rebuilt every scan. Same raw → same findings,
IDs and all. Everything here is extracted and sorted, never written fresh per
run. The fix, the effort, the impact, and the source-file root cause are NOT
here on purpose. Those are judgment, and judgment lives in the plan.

Sources, all under raw/:
  raw/*.psi.json   — PSI/Lighthouse per golden page × mobile/desktop (A11Y, PERF, BP)
  raw/*.axe.json   — the full axe-core pass, for the rules Lighthouse doesn't run (A11Y)
  raw/*.seo.json   — page HTML per golden page (SEO specifics, re-parsed)
  raw/crawl.json   — SiteOne whole-site crawl (sitewide SEO/A11Y/SEC/BP counts + detail)

USAGE (the parity checks against Hazel's copy run it this way):
  python3 hobbes/tools/evaluation.py --run-dir DIR   # writes DIR/02-evaluation.md
  python3 hobbes/tools/evaluation.py --run-dir DIR --out PATH
"""

import argparse
import json
import re
import sys
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # python3 -I leaves this folder out
import config
from crawl import count_for, detail_rows, flagged, header_set, rollup_texts, table_rows
from psi import DEFAULT_URLS, a11y_audit_failed, audit, axe_path, score, unique_labels
from psi import cache_path as psi_cache
from seo import OG_REQUIRED, head_ok, parse_page
from seo import cache_path as seo_cache
from systems import SYSTEMS, system_for

STRATS = ("mobile", "desktop")

# ── static knowledge overlay: id -> (what it is, why it matters / where it lives) ──
# the deterministic "how it works deeply". site-specific root cause stays for the plan.
A11Y_KNOW = {
    "button-name": (
        "A <button> has no accessible name.",
        "A screen reader announces it as just 'button'. This typically hits icon-only buttons — media zoom toggles, quantity steppers, drawer close icons — that need aria-label or visually-hidden text.",
    ),
    "image-alt": (
        "An <img> has no alt attribute.",
        "A screen reader skips it or reads the filename. These are usually content/card images; alt comes from the image's alt field in the CMS/admin or the template's <img> tag.",
    ),
    "link-name": (
        "A link has no discernible text.",
        "Announced as 'link' with no destination. Usually icon/image links missing aria-label.",
    ),
    "frame-title": (
        "An <iframe> has no title attribute.",
        "Announced with no purpose. Often a third-party embed (Mailchimp popup, video, map) we don't author directly — fix in the embed config or wrap it.",
    ),
    "label-content-name-mismatch": (
        "A control's visible text isn't contained in its accessible name.",
        "Voice-control users can't activate it by its visible label. Common on slideshow/hero slide links and pagination, where an aria-label omits the visible text.",
    ),
    "color-contrast": (
        "Text/background contrast is below WCAG AA.",
        "Low-vision users can't read it. Often sale/sold-out price text, placeholder grey, or button text on hover — a token/CSS value, not markup.",
    ),
    "heading-order": (
        "Headings skip a level (e.g. h3 with no h2).",
        "Breaks the document outline a screen reader navigates by. A common cause: card/sub titles (h3/h5) under a section with no h2.",
    ),
}
# SiteOne's whole-site a11y analyses (HTML-report detail), keyed by table class:
# (display name, why it matters, the summary-rollup needle for the page count).
CRAWL_A11Y_KNOW = {
    "missing-aria-labels": (
        "Missing aria labels",
        "An interactive element has no accessible name (aria-label / aria-labelledby). A screen reader announces it by role alone — 'button', 'link', 'textbox'. This hits icon-only controls and unlabeled inputs like the search box.",
        "without aria",
    ),
    "missing-roles": (
        "Missing roles",
        "A landmark or interactive element has no role, so assistive tech can't place it in the page structure or navigate to it.",
        "without role",
    ),
    "missing-image-alt-attributes": (
        "Missing image alt",
        "An <img> has no alt attribute. A screen reader skips it or reads the filename. These are content/card images; alt comes from the admin image field or the template <img>.",
        "without image alt",
    ),
    "missing-html-lang-attribute": (
        "Missing html lang",
        "The page's <html> has no lang attribute, so a screen reader can't choose the right pronunciation.",
        "without html lang",
    ),
    "missing-labels": (
        "Missing form labels",
        "A form control has no associated <label>. The field is announced with no name, so its purpose is unclear.",
        "without form label",
    ),
}
BP_KNOW = {
    "errors-in-console": (
        "JavaScript errors logged to the browser console.",
        "Each is a script failing at runtime — broken behavior, often from a third-party embed or a first-party script. Read the messages; they name the file.",
    ),
    "deprecations": (
        "Use of a deprecated browser API.",
        "Will break in a future browser version. Usually inside a third-party script.",
    ),
    "image-aspect-ratio": (
        "An image is displayed at a ratio that doesn't match its file.",
        "Looks stretched/squashed; can also shift layout. A width/height or CSS sizing mismatch.",
    ),
    "inspector-issues": (
        "Issues Chrome's Issues panel flagged (cookies, mixed content, etc.).",
        "Browser-level warnings; open the raw audit for the specifics.",
    ),
}
BP_CRAWL_WHY = {
    "Invalid inline SVGs": "Malformed inline SVG markup — can render wrong or bloat the DOM. Usually a template partial or a third-party-injected icon.",
    "Duplicate inline SVGs": "The same SVG inlined many times instead of defined once and referenced (<use>). Minor HTML bloat; common where an icon set is inlined per use — low priority.",
    "Non-clickable phone numbers": "A phone number shown as text with no tel: link. On mobile it can't be tapped to call.",
    "Large inline SVGs": "Oversized inline SVGs bloat the HTML payload — consider an external asset or <use> reference.",
    "DOM depth": "Deeply nested DOM raises style/layout cost and memory. Usually a section/snippet nesting issue.",
}
# SiteOne's best-practices table folds in checks other domains already own.
# skip them here so a problem is reported once, in its home section.
BP_CRAWL_SKIP = {
    "Heading structure",
    "Title uniqueness",
    "Description uniqueness",
    "Brotli support",
}


def trunc(s, n):
    s = " ".join((s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def kb(n):
    return f"{round(n / 1024)} KB"


def ms(n):
    return f"{round(n)} ms"


def short_url(u):
    if not u:
        return ""
    p = urllib.parse.urlparse(u)
    tail = (p.path or "/").split("/")[-1] or p.path
    return trunc((tail + (("?" + p.query) if p.query else "")) or u, 60)


_SEV_RANK = {"critical": 0, "warning": 1, "notice": 2, "ok": 3}


def detail_evidence(rows, cap=6):
    """Turn HTML-report detail rows into catalog evidence: the offending element,
    its occurrence count and severity, and the affected URLs (paths). Critical
    first, then heaviest by occurrence, capped with an explicit +N — never
    silently trimmed."""
    rows = sorted(rows, key=lambda r: (_SEV_RANK.get(r.get("severity"), 9), -r.get("occurs", 0)))
    ev = []
    for r in rows[:cap]:
        urls = [urllib.parse.urlparse(u).path or u for u in r.get("urls", [])[:3]]
        more = len(r.get("urls", [])) - len(urls)
        loc = ", ".join(urls) + (f" (+{more} more)" if more > 0 else "")
        mark = trunc(r.get("detail", ""), 110)
        head = f"[{r['severity']}] ×{r['occurs']}"
        ev.append(f"{head} · `{mark}`" + (f" · {loc}" if loc else ""))
    if len(rows) > cap:
        ev.append(f"(+{len(rows) - cap} more pattern(s) — see raw/crawl-report.html)")
    return ev


def detail_measured(rows):
    """The totals over HTML-report detail rows."""
    crit = sum(1 for r in rows if r["severity"] == "critical")
    total = f"{sum(r['occurs'] for r in rows)} element(s) across {len(rows)} pattern(s)"
    return f"{total} · {crit} critical" if crit else total


def count_text(r):
    return f"{int(r.get('critical') or 0)} critical, {int(r.get('warning') or 0)} warning"


def heading_tree(levels):
    return " → ".join(f"h{lv}" for lv in levels[:12]) + ("…" if len(levels) > 12 else "")


def pages():
    return unique_labels(DEFAULT_URLS)


# ── loaders ──────────────────────────────────────────────────────────────────
def _load_runs(raw, path, field):
    """{(label, strategy): the file's `field`} for each page × device that has a file."""
    return {(label, strat): json.loads(f.read_text()).get(field, {})
            for label, url in pages() for strat in STRATS
            if (f := path(raw, url, strat)).exists()}


def load_psi(raw):
    return _load_runs(raw, psi_cache, "lighthouseResult")


def load_axe(raw):
    return _load_runs(raw, axe_path, "axe")


def load_seo(raw):
    return {label: json.loads(f.read_text()).get("html", "")
            for label, url in pages() if (f := seo_cache(raw, url)).exists()}


# ── domain extractors: each returns a list of finding dicts ──────────────────
def finding(**fields):
    """A finding's fields, the ones as_json() lists. `golden` and `site` say where it applies."""
    return {"golden": "", "site": "", **fields}


def rule_findings(agg, engine, key_prefix, raw_glob):
    """One finding per failing accessibility rule, the most nodes first.
    agg: rule -> {title, why, pages: set, nodes: {selector: snippet}}"""
    out = []
    for rule in sorted(agg, key=lambda r: (-len(agg[r]["nodes"]), r)):
        e = agg[rule]
        what, why = A11Y_KNOW.get(
            rule, (e["title"] or rule, e["why"] or "Failing axe-core accessibility check.")
        )
        nodes = sorted(e["nodes"].items())
        ev = []
        for sel, snip in nodes[:3]:
            ev.append(f"`{trunc(sel, 100)}`")
            if snip:
                ev.append(f"  ↳ {trunc(snip, 120)}")
        if len(nodes) > 3:
            ev.append(f"(+{len(nodes) - 3} more node(s) — see {raw_glob})")
        out.append(
            finding(
                title=f"{rule} — {len(nodes)} node(s)",
                what=what,
                why=why,
                source=f"{engine} · `{rule}`",
                target="0 failing a11y audits (BASELINE §D)",
                measured=f"{len(nodes)} node(s), {len(e['pages'])} run(s)",
                golden=", ".join(sorted(e["pages"])),
                evidence=ev,
                key=f"{key_prefix}/{rule}",
            )
        )
    return out


def lighthouse_a11y_findings(psi):
    agg = {}
    for (label, strat), lh in psi.items():
        for ref in lh.get("categories", {}).get("accessibility", {}).get("auditRefs", []):
            a = lh.get("audits", {}).get(ref["id"], {})
            if not a11y_audit_failed(a):
                continue
            e = agg.setdefault(
                ref["id"], {"title": a.get("title", ""), "why": "", "pages": set(), "nodes": {}}
            )
            e["pages"].add(f"{label} — {strat}")
            for it in a.get("details", {}).get("items", []):
                nd = it.get("node", {}) or {}
                if sel := nd.get("selector"):
                    e["nodes"][sel] = (nd.get("snippet") or "").strip()
    return rule_findings(agg, "PSI Lighthouse · accessibility", "a11y/lighthouse", "raw/*.psi.json")


def crawl_a11y_findings(crawl):
    """Sitewide a11y from the crawl. One finding per SiteOne analysis, carrying the offending
    element, its occurrence count, and the affected URLs from the HTML report. Lighthouse's rules
    stay authoritative for the golden path. This is the scale AND the specifics beyond it."""
    tables = crawl.get("tables", {})
    n = len(table_rows(tables, "seo"))
    texts = rollup_texts(crawl)
    by_analysis = {}
    for r in detail_rows(crawl, domain="accessibility"):
        by_analysis.setdefault(r["analysis"], []).append(r)
    out = []
    for analysis, rows in sorted(
        by_analysis.items(), key=lambda kv: -sum(r["occurs"] for r in kv[1])
    ):
        name, why, needle = CRAWL_A11Y_KNOW.get(
            analysis,
            (analysis.replace("-", " ").capitalize(),
             "Accessibility issue SiteOne flagged across the site.", ""),
        )
        page_count = count_for(texts, needle) if needle else 0
        out.append(
            finding(
                title=f"{name} (sitewide)",
                what=f"{name} — flagged across the crawl.",
                why=why,
                source="SiteOne crawl · accessibility detail",
                target="0 issues (BASELINE §F)",
                measured=detail_measured(rows),
                site=f"{page_count} page(s)" if page_count else f"{n} pages crawled",
                evidence=detail_evidence(rows),
                key=f"a11y/siteone/{analysis}",
            )
        )
    if out:
        return out
    # no report detail (it couldn't be parsed): the blunt per-analysis counts from the JSON table.
    acc = sorted(
        (r for r in table_rows(tables, "accessibility") if flagged(r) > 0), key=lambda r: -flagged(r)
    )
    if acc:
        out.append(
            finding(
                title="Sitewide a11y prevalence",
                what="How widespread the a11y gaps are across the whole site — element-level counts.",
                why="SiteOne's per-analysis totals over every crawled page. The PSI rules above are authoritative for the golden path; this shows the scale beyond it.",
                source="SiteOne crawl · accessibility table",
                target="0 issues (BASELINE §F)",
                measured=f"{sum(flagged(r) for r in acc)} flagged element(s) across {n} pages",
                site=f"{n} pages crawled",
                evidence=[f"{r.get('analysisName')}: {count_text(r)}" for r in acc],
                key="a11y/siteone/prevalence",
            )
        )
    return out


def _axe_target(node):
    # A target entry is a list of selectors when the node is inside a shadow root or an iframe.
    return " ".join(
        t if isinstance(t, str) else " >>> ".join(t) for t in node.get("target", [])
    )


def axe_findings(axe, psi):
    """Rules the full axe-core pass failed that Lighthouse's accessibility category doesn't run.
    Lighthouse's rules stay in lighthouse_a11y_findings, so each rule is reported once."""
    lh_rules = {
        ref["id"]
        for lh in psi.values()
        for ref in lh.get("categories", {}).get("accessibility", {}).get("auditRefs", [])
    }
    agg = {}
    for (label, strat), res in axe.items():
        for v in res.get("violations", []):
            if v["id"] in lh_rules:
                continue
            e = agg.setdefault(
                v["id"],
                {"title": v.get("help", ""), "why": v.get("description", ""), "pages": set(), "nodes": {}},
            )
            e["pages"].add(f"{label} — {strat}")
            for n in v.get("nodes", []):
                e["nodes"][_axe_target(n)] = (n.get("html") or "").strip()
    return rule_findings(agg, "axe-core", "a11y/axe", "raw/*.axe.json")


def seo_findings(seo_html, crawl):
    tables = crawl.get("tables", {})
    texts = rollup_texts(crawl)
    seo_rows = table_rows(tables, "seo")
    n = len(seo_rows)
    parsed = {lbl: parse_page(html or "") for lbl, html in seo_html.items()}
    out = []

    # 1 — missing meta descriptions
    miss_desc = sorted(
        (r.get("urlPathAndQuery") or "/")
        for r in seo_rows
        if not (r.get("description") or "").strip()
    )
    g_desc = [
        lbl for lbl, p in parsed.items() if not p.metas.get("description", "").strip()
    ]
    if miss_desc or g_desc:
        out.append(
            finding(
                title="Missing meta descriptions",
                what="Pages with no <meta name=description>.",
                why="Google then invents the SERP snippet from page text — usually worse copy, lower click-through. Listing/policy/system pages often have none unless the template or CMS sets one.",
                source="SiteOne crawl · seo table  ·  seo.py · golden path",
                target="Every page (BASELINE §E + §F)",
                measured=f"{len(miss_desc)} of {n} sitewide; golden: {', '.join(g_desc) or 'none'}",
                golden=", ".join(g_desc),
                site=f"{len(miss_desc)} / {n}",
                evidence=miss_desc or ["(none sitewide)"],
                key="seo/description-missing",
            )
        )

    # 2 — heading structure (single-h1 + order)
    multi_h1 = count_for(texts, "multiple <h1>")
    skipped = count_for(texts, "skipped heading")
    head_rows = sorted(
        (
            r
            for r in table_rows(tables, "seo-headings")
            if int(r.get("headingsErrorsCount") or 0) > 0
        ),
        key=lambda r: (
            -int(r.get("headingsErrorsCount") or 0),
            r.get("urlPathAndQuery") or "",
        ),
    )
    ev, g_head = [], []
    for lbl, p in parsed.items():
        if p.h1 != 1 or not head_ok(p.headings):
            g_head.append(lbl)
            ev.append(
                f"golden {lbl}: {p.h1} h1, order {'ok' if head_ok(p.headings) else 'BROKEN'} — {heading_tree(p.headings)}"
            )
    for r in head_rows[:8]:
        levels = re.findall(r"<h([1-6])", r.get("headings") or "")
        ev.append(
            f"{r.get('urlPathAndQuery')}: {r.get('headingsErrorsCount')} error(s) — {heading_tree(levels)}"
        )
    if len(head_rows) > 8:
        ev.append(f"(+{len(head_rows) - 8} more page(s) with heading errors)")
    if ev:
        out.append(
            finding(
                title="Heading structure (single H1 + order)",
                what="Pages with no/multiple H1 or a skipped heading level.",
                why="Headings are the outline assistive tech and search engines read. A skipped level (h1→h3) or a second h1 breaks that outline. A common cause: section/card heading levels (h2/h3/h5) drift when sections are reordered or a banner ships an h1.",
                source="SiteOne crawl · seo-headings  ·  seo.py · golden path",
                target="Single H1 + ordered headings, all pages (BASELINE §E/§F)",
                measured=f"{multi_h1} multi-H1, {skipped} skipped-level of {n}",
                golden=", ".join(g_head),
                site=f"{len(head_rows)} / {n} pages with heading errors",
                evidence=ev,
                key="seo/heading-structure",
            )
        )

    # 3 — image alt coverage (golden specifics; node detail is in A11Y)
    ev, g_alt = [], []
    for lbl, p in parsed.items():
        missing = [src for src, alt in p.images if not (alt or "").strip()]
        if missing:
            g_alt.append(lbl)
            ev.append(
                f"golden {lbl}: {len(missing)} of {len(p.images)} img(s) missing alt"
            )
            for src in missing[:3]:
                ev.append(f"  ↳ {short_url(src)}")
            if len(missing) > 3:
                ev.append(f"  (+{len(missing) - 3} more on this page)")
    if ev:
        out.append(
            finding(
                title="Image alt coverage",
                what="Images on the page with no alt attribute (coverage, not quality).",
                why="Same gap as the A11Y image-alt rule, seen from the SEO side. Coverage only — whether the alt that exists is meaningful is the manual pass. Content/card images get alt from the CMS/admin image field or the template <img>.",
                source="seo.py · golden path",
                target="All images have alt (BASELINE §E)",
                measured=f"golden pages failing: {', '.join(g_alt)}",
                golden=", ".join(g_alt),
                evidence=ev,
                key="seo/image-alt",
            )
        )

    # 4 — Open Graph / Twitter
    og_rows = table_rows(tables, "open-graph")
    og_miss = sorted(
        (r.get("urlPathAndQuery") or "/")
        for r in og_rows
        if not (r.get("ogTitle") or "").strip() or not (r.get("ogImage") or "").strip()
    )
    ev, g_og = [], []
    for lbl, p in parsed.items():
        gone = [r.replace("og:", "") for r in OG_REQUIRED if not p.metas.get(r)]
        if gone:
            g_og.append(lbl)
            ev.append(f"golden {lbl}: missing {', '.join(gone)}")
    if ev or og_miss:
        ev.append(f"sitewide: {len(og_miss)} of {n} page(s) missing og:title or og:image")
        out.append(
            finding(
                title="Open Graph / Twitter tags",
                what="Pages missing og:title/og:image (and the rest of the OG/Twitter set).",
                why="These control the link preview when the page is shared (social, iMessage, etc.). Missing them = an ugly or blank share card. Set in the document <head>; many templates ship them but custom pages can drop them.",
                source="seo.py · golden path  ·  SiteOne crawl · open-graph",
                target="OG/Twitter present, all pages",
                measured=f"{len(og_miss)} of {n} sitewide",
                golden=", ".join(g_og),
                site=f"{len(og_miss)} / {n}",
                evidence=ev,
                key="seo/open-graph",
            )
        )

    # 5 — duplicate titles
    dups = [
        r
        for r in table_rows(tables, "non-unique-titles")
        if (r.get("title") or "").strip()
    ]
    if dups:
        out.append(
            finding(
                title="Duplicate page titles",
                what="Two or more pages share an identical <title>.",
                why="Search engines can't tell the pages apart and may pick the wrong one to rank. Usually two collections/pages built from the same title source.",
                source="SiteOne crawl · non-unique-titles",
                target="0 duplicate titles (BASELINE §F)",
                measured=f"{len(dups)} duplicated title(s)",
                evidence=[f'"{trunc(r.get("title"), 70)}" ×{r.get("count")}' for r in dups],
                key="seo/title-duplicate",
            )
        )

    # 6 — duplicate meta descriptions (distinct from missing; empties overlap #1)
    dup_desc = sorted(
        (
            r
            for r in table_rows(tables, "non-unique-descriptions")
            if (r.get("description") or "").strip() and int(r.get("count") or 0) > 1
        ),
        key=lambda r: -int(r.get("count") or 0),
    )
    if dup_desc:
        out.append(
            finding(
                title="Duplicate meta descriptions",
                what="Two or more pages share an identical meta description.",
                why="Duplicate descriptions blur how pages differ in search and weaken each snippet; templated descriptions repeated across products/collections are the usual cause. (Empty descriptions are counted in the missing-description finding above, not here.)",
                source="SiteOne crawl · non-unique-descriptions",
                target="0 duplicate descriptions (BASELINE §F)",
                measured=f"{len(dup_desc)} duplicated description(s)",
                evidence=[
                    f'"{trunc(r.get("description"), 70)}" ×{r.get("count")}'
                    for r in dup_desc
                ],
                key="seo/description-duplicate",
            )
        )

    # 7 — broken links
    broken = table_rows(tables, "404")
    if broken:
        out.append(
            finding(
                title="Broken links (4xx/5xx)",
                what="A linked URL returns an error status.",
                why="Dead end for users and crawlers; wastes crawl budget and leaks link equity. Fix the link or restore/redirect the target.",
                source="SiteOne crawl · 404 table",
                target="0 broken links (BASELINE §F)",
                measured=f"{len(broken)} broken",
                evidence=[f"{r.get('url')} ({r.get('statusCode')})" for r in broken],
                key="seo/broken-links",
            )
        )
    return out


# The bare timing metrics. These ARE the numbers in scorecard §A/§B, not
# resource-level opportunities, so they ride the overview finding, not their own
# block. Everything else in the performance category is enumerated (no allowlist).
# A hand-keyed list of audit ids silently drops audits the moment Lighthouse
# renames one (it renamed most to the `*-insight` family), which is exactly the
# rot this rewrite removes.
PERF_METRIC_AUDITS = {
    "first-contentful-paint",
    "largest-contentful-paint",
    "speed-index",
    "total-blocking-time",
    "interactive",
    "max-potential-fid",
    "cumulative-layout-shift",
    "first-meaningful-paint",
}


def lh_text(audit):
    """Lighthouse's own title + description, cleaned of markdown links. Using the
    tool's own copy means a new/renamed audit can never land here blank or be
    dropped. There is no id we have to recognise first."""
    title = (audit.get("title") or "").strip()
    desc = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", (audit.get("description") or ""))
    desc = re.sub(r"\s+", " ", desc).strip()
    return title, desc


def _item_url(it):
    source = it.get("source")
    return it.get("url") or (source.get("url") if isinstance(source, dict) else source)


def _item_label(it):
    """A printable identity for any Lighthouse details item, however shaped:
    a URL, else a DOM node (label/selector/snippet), else a reason/cause string.
    Returns None when nothing usable is present. The item is then skipped and the
    audit falls back to its Lighthouse displayValue — never dropped."""
    if not isinstance(it, dict):
        return trunc(str(it), 90)
    u = _item_url(it)
    if isinstance(u, str) and u.startswith("http"):
        return short_url(u)
    node = it.get("node")
    if isinstance(node, dict):
        lbl = node.get("nodeLabel") or node.get("selector") or node.get("snippet")
        if lbl:
            return trunc(lbl, 90)
    if isinstance(u, str) and u.strip():
        return trunc(u, 90)
    for k in ("reason", "cause", "groupLabel", "label"):
        if it.get(k):
            return trunc(str(it[k]), 90)
    return None


def _item_bytes(it):
    return it.get("wastedBytes") or it.get("totalBytes") or it.get("transferSize") or 0


def _item_ms(it):
    return (
        it.get("wastedMs")
        or it.get("duration")
        or it.get("blockingTime")
        or it.get("reflowTime")
        or it.get("total")
        or 0
    )


def _flatten_items(items):
    """Yield leaf detail items. The `*-insight` audits wrap a sub-table or
    checklist one level down (details.items → [{type:table/checklist, items:…}]).
    Flatten those so the real rows (a source URL, a failing check, a culprit node)
    surface instead of an opaque wrapper."""
    if isinstance(items, dict):  # checklist {key:{label,value}}
        for v in items.values():
            if isinstance(v, dict) and "value" in v and v.get("label"):
                if v.get("value") is False:
                    yield {"label": v["label"]}
            elif isinstance(v, dict):
                yield from _flatten_items(v)
        return
    if isinstance(items, list):
        for it in items:
            if (
                isinstance(it, dict)
                and isinstance(it.get("items"), (list, dict))
                and not (it.get("url") or it.get("node"))
            ):
                yield from _flatten_items(it["items"])
            else:
                yield it


def _metric_text(lh, aid, div, digits):
    v = audit(lh, aid, lambda v: round(v / div, digits))
    return "—" if v is None else v


def lab_score_finding(psi):
    """Lab perf and the metrics behind it, per page × device. The score range is computed from
    the runs, not hand-typed, so it can't drift."""
    ev, scores = [], []
    for label, _ in pages():
        for strat in STRATS:
            lh = psi.get((label, strat))
            if not lh:
                continue
            perf = score(lh, "performance")
            if perf is not None:
                scores.append(perf)
            warns = lh.get("runWarnings") or []
            cut = (
                " ✗cut" if any("loaded too slowly" in w.lower() for w in warns) else ""
            )
            ev.append(
                f"{label} — {strat}: perf {perf if perf is not None else '—'}{cut} · "
                f"LCP {_metric_text(lh, 'largest-contentful-paint', 1000, 2)}s · "
                f"TBT {_metric_text(lh, 'total-blocking-time', 1, 0)}ms · "
                f"SI {_metric_text(lh, 'speed-index', 1000, 2)}s · "
                f"CLS {_metric_text(lh, 'cumulative-layout-shift', 1, 3)}"
            )
    rng = f"{min(scores)}–{max(scores)}" if scores else "—"
    return finding(
        title="Lab performance below target",
        what="Lighthouse Performance score and the lab metrics behind it, per page × device.",
        why="PSI's mobile run is a fixed heavy throttle (Moto G4 / slow-4G / 4× CPU), so mobile scores run far below desktop and a heavy page can be cut before network-idle (LCP marked ✗cut — treat that LCP as unknown, not as the failure). Cross-check the real-user verdict in 01-baseline.md §C: CrUX may already pass even where lab fails. The pass bar is still lab ≥ 90.",
        source="PSI Lighthouse · performance",
        target="Performance ≥ 90, mobile + desktop (BASELINE Targets)",
        measured=f"score range {rng} across runs (see §A)",
        golden="all golden pages × device",
        evidence=ev,
        key="perf/lab-score",
    )


def perf_audit_findings(psi):
    """Every other failing perf audit, enumerated — NO allowlist. Each audit's items are merged
    across the mobile runs (where perf fails). When an audit carries no clean resource list, its
    Lighthouse displayValue stands in as evidence, so a finding is emitted either way and nothing
    is silently lost."""
    agg = {}  # aid -> {runs:set, title, desc, merged:{label:(bytes,ms)}, disp:set}
    for label, _ in pages():
        lh = psi.get((label, "mobile"))
        if not lh:
            continue
        cat = lh.get("categories", {}).get("performance", {})
        au = lh.get("audits", {})
        for ref in cat.get("auditRefs", []):
            aid = ref["id"]
            if aid in PERF_METRIC_AUDITS:
                continue
            a = au.get(aid, {})
            if a.get("score") is None or a.get("score") >= 1:
                continue
            title, desc = lh_text(a)
            e = agg.setdefault(
                aid,
                {
                    "runs": set(),
                    "title": title,
                    "desc": desc,
                    "merged": {},
                    "disp": set(),
                },
            )
            e["runs"].add(label)
            dv = (a.get("displayValue") or "").strip()
            if dv:
                e["disp"].add(dv)
            for it in _flatten_items((a.get("details") or {}).get("items")):
                lbl = _item_label(it)
                if not lbl:
                    continue
                b, m = _item_bytes(it), _item_ms(it)
                pb, pm = e["merged"].get(lbl, (0, 0))
                e["merged"][lbl] = (max(pb, b), max(pm, m))
    out = []
    for aid in sorted(
        agg, key=lambda a: (-len(agg[a]["merged"]), -len(agg[a]["runs"]), a)
    ):
        e = agg[aid]
        rows = sorted(
            e["merged"].items(), key=lambda kv: (-(kv[1][0]), -(kv[1][1]), kv[0])
        )
        ev = []
        for k, (b, m) in rows[:8]:
            parts = [k]
            if b:
                parts.append(kb(b))
            if m:
                parts.append(ms(m))
            ev.append(" · ".join(parts))
        if len(rows) > 8:
            ev.append(f"(+{len(rows) - 8} more — see raw/*.psi.json)")
        if not ev:
            ev = sorted(e["disp"]) or ["(see raw/*.psi.json)"]
        tot_b = sum(b for _, (b, _) in rows)
        tot_m = sum(m for _, (_, m) in rows)
        if tot_b:
            measured = f"{kb(tot_b)} across {len(rows)} resource(s)"
        elif tot_m:
            measured = f"{ms(tot_m)} across {len(rows)} resource(s)"
        else:
            measured = " · ".join(sorted(e["disp"])) or f"flagged on {len(e['runs'])} page(s)"
        out.append(
            finding(
                title=e["title"] or aid,
                what=e["desc"] or f"Lighthouse performance opportunity ({aid}).",
                why="",
                source=f"PSI Lighthouse · performance · `{aid}` (mobile runs)",
                target="Performance ≥ 90 (BASELINE Targets)",
                measured=measured,
                golden="golden pages, mobile",
                evidence=ev,
                key=f"perf/lighthouse/{aid}",
            )
        )
    return out


def slowest_url_findings(crawl):
    """The slowest URLs by server response, sitewide (the crawl's own timing)."""
    out = []
    rows = sorted(
        table_rows(crawl.get("tables", {}), "slowest-urls"),
        key=lambda r: -float(r.get("requestTime") or 0),
    )
    if rows:
        ev = [
            f"{short_url(r.get('url'))} · {float(r.get('requestTime') or 0):.2f}s ({r.get('statusCode')})"
            for r in rows[:12]
        ]
        if len(rows) > 12:
            ev.append(f"(+{len(rows) - 12} more — see raw/crawl.json)")
        out.append(
            finding(
                title="Slowest URLs (server response, sitewide)",
                what="The slowest pages to respond across the whole crawl — server response / TTFB-class timing.",
                why="SiteOne's per-URL request timing, a broad complement to the golden-path lab metrics. Slow server response delays everything downstream; a consistently slow template or collection is worth a look even when the golden path looks fine.",
                source="SiteOne crawl · slowest-urls",
                target="Fast server response, all pages (BASELINE Targets)",
                measured=f"slowest {float(rows[0].get('requestTime') or 0):.2f}s; top {len(rows)} listed",
                site=f"{len(rows)} slowest of crawl",
                evidence=ev,
                key="perf/slowest-urls",
            )
        )
    return out


def sec_findings(crawl):
    tables = crawl.get("tables", {})
    texts = rollup_texts(crawl)
    out = []
    want = [
        ("Strict-Transport-Security", "HSTS"),
        ("Content-Security-Policy", "CSP"),
        ("Referrer-Policy", "Referrer-Policy"),
        ("Permissions-Policy", "Permissions-Policy"),
    ]
    recs = {r.get("header"): r for r in table_rows(tables, "security")}
    sec_detail = detail_rows(crawl, domain="security")
    ev = []
    for hdr, short in want:
        if not header_set(tables, hdr):
            r = recs.get(hdr, {})
            occ = sum(d["occurs"] for d in sec_detail if d.get("detail", "").startswith(hdr))
            scale = f" ({occ} responses)" if occ else ""
            ev.append(f"{short}: not set{scale} — {trunc(r.get('recommendation', ''), 110)}")
    if ev:
        out.append(
            finding(
                title="Missing security response headers",
                what="Standard hardening headers absent from responses.",
                why="These reduce XSS, clickjacking, and referrer-leak exposure. On a hosted platform the host often sets some headers and limits what the app/template can add — CSP/HSTS especially may be platform-controlled. Confirm what's actually settable before treating each as fully fixable.",
                source="SiteOne crawl · security table",
                target="All present (BASELINE §F)",
                measured=f"{len(ev)} of {len(want)} missing",
                site="all responses",
                evidence=ev,
                key="sec/headers",
            )
        )
    # CORS wildcard, if flagged
    cors = recs.get("Access-Control-Allow-Origin")
    if cors and flagged(cors) > 0:
        out.append(
            finding(
                title="Access-Control-Allow-Origin: *",
                what="A response allows any origin to read it.",
                why="Usually fine for public CDN assets, a risk if it's on anything credentialed. Check which responses carry it.",
                source="SiteOne crawl · security table",
                target="No over-permissive CORS",
                measured="flagged",
                site="flagged responses",
                evidence=[trunc(cors.get("recommendation", ""), 140)],
                key="sec/cors-wildcard",
            )
        )
    # Brotli
    no_brotli = count_for(texts, "brotli")
    if no_brotli:
        n = len(table_rows(tables, "seo"))
        out.append(
            finding(
                title="No Brotli compression",
                what="Responses aren't served with Brotli.",
                why="Brotli beats gzip on text (HTML/CSS/JS), trimming transfer bytes. On a hosted platform this is often platform-controlled — likely not app-fixable; record as a platform note unless proven otherwise.",
                source="SiteOne crawl · summary rollup",
                target="Brotli on (BASELINE §F)",
                measured=f"{no_brotli} of {n} pages",
                site=f"{no_brotli} / {n}",
                evidence=[f"{no_brotli} page(s) served without Brotli"],
                key="sec/brotli",
            )
        )
    return out


def lighthouse_bp_findings(psi):
    agg = {}
    for (label, strat), lh in psi.items():
        cat = lh.get("categories", {}).get("best-practices", {})
        au = lh.get("audits", {})
        for ref in cat.get("auditRefs", []):
            a = au.get(ref["id"], {})
            if (
                a.get("score") is not None
                and a.get("score") < 1
                and a.get("scoreDisplayMode") in ("binary", "numeric", "metricSavings")
            ):
                e = agg.setdefault(
                    ref["id"],
                    {"pages": set(), "title": a.get("title", ""), "items": {}},
                )
                e["pages"].add(f"{label} — {strat}")
                for it in a.get("details", {}).get("items", []):
                    desc = (
                        it.get("description") or it.get("reason") or _item_url(it)
                        or it.get("groupLabel") or it.get("group")
                    )
                    if desc:
                        e["items"][trunc(desc, 120)] = True
    out = []
    for aid in sorted(agg, key=lambda a: (-len(agg[a]["pages"]), a)):
        e = agg[aid]
        what, why = BP_KNOW.get(
            aid, (e["title"] or aid, "Lighthouse best-practice failure.")
        )
        ev = list(e["items"])[:4]
        if len(e["items"]) > 4:
            ev.append(f"(+{len(e['items']) - 4} more)")
        out.append(
            finding(
                title=aid,
                what=what,
                why=why,
                source=f"PSI Lighthouse · best-practices · `{aid}`",
                target="Best Practices ≥ 95 (BASELINE Targets)",
                measured=f"on {len(e['pages'])} run(s)",
                golden=", ".join(sorted(e["pages"])),
                evidence=ev or ["(see raw/*.psi.json)"],
                key=f"bp/lighthouse/{aid}",
            )
        )
    return out


def crawl_bp_findings(crawl):
    """Every flagged row of SiteOne's best-practices table, so a new SiteOne check can't fall
    through a hardcoded needle list. Curated context where we have it."""
    tables = crawl.get("tables", {})
    n = len(table_rows(tables, "seo"))
    flagged_rows = [
        r
        for r in table_rows(tables, "best-practices")
        if r.get("analysisName") not in BP_CRAWL_SKIP and flagged(r) > 0
    ]
    out = []
    for r in sorted(flagged_rows, key=lambda r: -flagged(r)):
        name = r.get("analysisName") or "best-practice issue"
        analysis = name.lower().replace(" ", "-")
        drows = detail_rows(crawl, analysis=analysis)
        if drows:
            # the report detail is the truth for severity AND evidence — the JSON
            # count table can disagree, so report both from the same source.
            measured = detail_measured(drows)
            ev = detail_evidence(drows)
        else:
            measured = count_text(r)
            ev = [f"{measured} — see raw/crawl-report.html"]
        out.append(
            finding(
                title=name,
                what=f"{name} — flagged sitewide by the crawl.",
                why=BP_CRAWL_WHY.get(
                    name, "Structural/best-practice issue SiteOne flagged across the site."
                ),
                source="SiteOne crawl · best-practices detail",
                target="0 issues (BASELINE §F)",
                measured=measured,
                site=f"of {n} pages",
                evidence=ev,
                key=f"bp/siteone/{analysis}",
            )
        )
    return out


# ── render ───────────────────────────────────────────────────────────────────
def render_finding(fid, f):
    L = [
        f"### {fid} · {f['title']}",
        f"- **What / why:** {' '.join(x for x in (f['what'], f['why']) if x)}",
        f"- **Source:** {f['source']}",
        f"- **Target → measured:** {f['target']} → {f['measured']}",
    ]
    scope = []
    if f["golden"]:
        scope.append(f"golden path: {f['golden']}")
    if f["site"]:
        scope.append(f"sitewide: {f['site']}")
    if scope:
        L.append(f"- **Scope:** {' · '.join(scope)}")
    L.append("- **Evidence:**")
    L += [f"  - {line}" for line in f["evidence"]]
    return L


DOMAINS = [
    ("A11Y", "Accessibility"),
    ("SEO", "SEO & discoverability"),
    ("PERF", "Performance"),
    ("SEC", "Security"),
    ("BP", "Best practices / structure"),
]


def render(sections, name):
    """Hazel's 02-evaluation.md, unchanged."""
    total = sum(len(v) for v in sections.values())
    L = [
        f"# Findings — {name}",
        "",
        f"Site: {config.site_root()} · Generated {config.stamp()} by `hobbes/tools/evaluation.py` from `raw/`.",
        "",
        f"The problem catalog — dense, deterministic, agent-facing. {total} findings. "
        "Every failing check is enumerated straight from `raw/` — no shortlist, no mission "
        "weighting, no hand-picking; same raw always yields the same findings. Where a list "
        "is long it is capped with an explicit `+N more`, never silently trimmed. "
        "Numbers and scorecard in `01-baseline.md`; the fix, effort, and impact are the **plan's** job, not this file's. "
        "See `hobbes/templates/02-evaluation-template.md`.",
    ]
    for domain, heading in DOMAINS:
        items = sections[domain]
        L += ["", f"## {domain} — {heading}"]
        if not items:
            L += ["", "— all checks pass."]
            continue
        for i, f in enumerate(items, 1):
            L += ["", *render_finding(f"{domain}-{i}", f)]
    return "\n".join(L) + "\n"


def catalog(raw):
    """Every finding in raw/, by domain, in Hazel's order. The caller checks for crawl.json."""
    psi, crawl = load_psi(raw), json.loads((raw / "crawl.json").read_text())
    return {
        "A11Y": lighthouse_a11y_findings(psi) + crawl_a11y_findings(crawl) + axe_findings(load_axe(raw), psi),
        "SEO": seo_findings(load_seo(raw), crawl),
        "PERF": [lab_score_finding(psi)] + perf_audit_findings(psi) + slowest_url_findings(crawl),
        "SEC": sec_findings(crawl),
        "BP": lighthouse_bp_findings(psi) + crawl_bp_findings(crawl),
    }


def as_json(sections):
    return {
        "systems": SYSTEMS,
        "findings": [
            {"key": f["key"], "displayId": f"{d}-{i}", "domain": d,
             "system": system_for(f["key"], d),
             **{k: f[k] for k in ("title", "what", "why", "source", "target",
                                  "measured", "golden", "site", "evidence")}}
            for d, _ in DOMAINS for i, f in enumerate(sections[d], 1)
        ],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    raw = args.run_dir / "raw"
    if not (raw / "crawl.json").exists():
        sys.exit(f"✗ no crawl.json in {raw}")
    out = args.out or args.run_dir / "02-evaluation.md"
    sections = catalog(raw)
    report = render(sections, args.run_dir.name)
    out.write_text(report)
    print(report)
    print(f"→ {sum(len(v) for v in sections.values())} findings written to {out}", file=sys.stderr)


if __name__ == "__main__":
    main()
