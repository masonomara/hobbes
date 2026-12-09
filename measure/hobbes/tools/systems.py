"""Which system each finding belongs to. A system is the set of checks one body of work usually
clears, never a priority or a fix. A lookup with no other input, so the same key always lands in
the same system. Keys never depend on this map."""

SYSTEMS = [  # display order
    "Images", "Names and labels", "Headings", "Titles and descriptions", "JavaScript", "CSS",
    "Loading", "Layout shifts", "Response headers",
    "Accessibility", "SEO", "Performance", "Security", "Best practices",
]
CATCH_ALL = {"A11Y": "Accessibility", "SEO": "SEO", "PERF": "Performance",
             "SEC": "Security", "BP": "Best practices"}


def _group(system, *keys):
    return {k: system for k in keys}


BY_KEY = {
    **_group("Images",
             "a11y/lighthouse/image-alt", "a11y/siteone/missing-image-alt-attributes",
             "a11y/axe/image-alt", "seo/image-alt", "perf/lighthouse/image-delivery-insight",
             "bp/lighthouse/image-aspect-ratio", "bp/siteone/webp-support", "bp/siteone/avif-support"),
    **_group("Names and labels",
             "a11y/lighthouse/button-name", "a11y/lighthouse/link-name",
             "a11y/lighthouse/frame-title", "a11y/lighthouse/label-content-name-mismatch",
             "a11y/siteone/missing-aria-labels", "a11y/siteone/missing-labels",
             "a11y/siteone/missing-roles", "a11y/siteone/missing-html-lang-attribute"),
    **_group("Headings", "a11y/lighthouse/heading-order", "seo/heading-structure"),
    **_group("Titles and descriptions",
             "seo/description-missing", "seo/description-duplicate",
             "seo/title-duplicate", "seo/open-graph"),
    **_group("JavaScript",
             *(f"perf/lighthouse/{a}" for a in (
                 "unused-javascript", "unminified-javascript", "legacy-javascript-insight",
                 "duplicated-javascript-insight", "bootup-time", "mainthread-work-breakdown",
                 "forced-reflow-insight"))),
    **_group("CSS", "perf/lighthouse/unused-css-rules", "perf/lighthouse/unminified-css"),
    **_group("Loading", "perf/lab-score", "perf/slowest-urls",
             *(f"perf/lighthouse/{a}" for a in (
                 "render-blocking-insight", "network-dependency-tree-insight",
                 "lcp-discovery-insight", "lcp-breakdown-insight", "cache-insight",
                 "total-byte-weight"))),
    **_group("Layout shifts", "perf/lighthouse/layout-shifts", "perf/lighthouse/cls-culprits-insight"),
    **_group("Response headers", "sec/headers", "sec/cors-wildcard", "sec/brotli"),
}


def system_for(key, domain):
    return BY_KEY.get(key, CATCH_ALL[domain])
