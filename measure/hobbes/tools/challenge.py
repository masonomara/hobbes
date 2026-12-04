class Challenged(Exception):
    """A bot challenge stood in for the page. The run fails. It's never scored."""


# Titles of interstitials that replace the whole page.
TITLES = ("just a moment", "attention required", "verify your connection", "access denied")
# Markup that a challenge interstitial carries. Real pages embed Turnstile or hCaptcha on forms,
# so markup alone counts only on a blocking status.
MARKERS = ("challenges.cloudflare.com", "cf-chl-", "hcaptcha.com", "verify your connection")
BLOCKING = {403, 429, 503}


def check(url, status, title, html):
    t = (title or "").strip().lower()
    if t.startswith(TITLES):
        raise Challenged(f"{url}: challenge page ({title.strip()})")
    h = (html or "").lower()
    if status in BLOCKING and any(m in h for m in MARKERS):
        raise Challenged(f"{url}: challenge page (HTTP {status})")
