import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "hobbes" / "tools"))
import challenge
from challenge import Challenged, check


def fixture(name):
    return (HERE / "fixtures" / name).read_text()


class ChallengeCheck(unittest.TestCase):
    def test_cloudflare_just_a_moment_page_raises(self):
        with self.assertRaises(Challenged):
            check("https://example.test/", 403, "Just a moment...", fixture("challenge-cloudflare.html"))

    def test_title_alone_raises_even_on_200(self):
        with self.assertRaises(Challenged):
            check("https://example.test/", 200, "Verify your connection", "<html></html>")

    def test_blocking_status_with_challenge_markup_raises(self):
        with self.assertRaises(Challenged):
            check("https://example.test/", 403, "", '<script src="https://challenges.cloudflare.com/x"></script>')

    def test_hcaptcha_form_on_a_200_page_is_not_a_challenge(self):
        html = '<form><script src="https://hcaptcha.com/1/api.js"></script></form>'
        check("https://example.test/contact", 200, "Contact us", html)

    def test_plain_page_passes(self):
        check("https://example.test/", 200, "Example Domain", fixture("plain.html"))

    def test_missing_status_and_title_pass(self):
        check("https://example.test/", None, None, None)


if __name__ == "__main__":
    unittest.main()
