import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
os.environ["HOBBES_TOML"] = str(HERE / "fixtures" / "hobbes.toml")
sys.path.insert(0, str(HERE.parent / "hobbes" / "tools"))
import psi
import seo
import config
from address import NotPublic
from challenge import Challenged

URLS = [("Home", "https://example.test/")]


def doc(perf, lcp_ms=None, a11y=1.0):
    audits = {}
    if lcp_ms is not None:
        audits["largest-contentful-paint"] = {"numericValue": lcp_ms}
    return {"lighthouseResult": {
        "categories": {"performance": {"score": perf}, "accessibility": {"score": a11y}},
        "audits": audits,
    }}


class TmpRaw(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.raw = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)


class Capture(TmpRaw):
    def test_one_strategy_writes_five_runs_and_a_median_and_nothing_for_the_other(self):
        scores = iter([0.9, 0.5, 0.7, 0.8, 0.6])
        landed = []
        with mock.patch.object(psi, "fetch", side_effect=lambda u, s: doc(next(scores))):
            psi.capture(self.raw, URLS, True, strategies=("mobile",), on_run=landed.append)
        runs = sorted(p.name for p in self.raw.glob("*-mobile-r*.psi.json"))
        self.assertEqual(len(runs), 5)
        self.assertEqual(list(self.raw.glob("*desktop*")), [])
        self.assertEqual([p.name for p in landed], [psi.run_cache_path(self.raw, URLS[0][1], "mobile", i).name for i in range(5)])
        median = json.loads(psi.cache_path(self.raw, URLS[0][1], "mobile").read_text())
        self.assertEqual(median["lighthouseResult"]["categories"]["performance"]["score"], 0.7)

    def test_a_challenge_stops_the_job_before_later_runs_or_a_median(self):
        calls = []

        def fetch(url, strategy):
            calls.append(1)
            if len(calls) == 3:
                raise Challenged("challenge page")
            return doc(0.9)

        with mock.patch.object(psi, "fetch", side_effect=fetch):
            with self.assertRaises(Challenged):
                psi.capture(self.raw, URLS, True, strategies=("mobile",))
        self.assertEqual(len(calls), 3)
        self.assertFalse(psi.cache_path(self.raw, URLS[0][1], "mobile").exists())


class ReadLab(unittest.TestCase):
    def output(self, private):
        return json.dumps({"axe": {}, "_page": {"status": 200, "title": "Home", "html": "<html></html>", "private": private}})

    def test_a_page_that_loaded_from_a_private_address_is_refused(self):
        with self.assertRaisesRegex(NotPublic, "http://10.0.0.1/x.js"):
            psi.read_lab(URLS[0][1], self.output("http://10.0.0.1/x.js"))
        self.assertEqual(psi.read_lab(URLS[0][1], self.output(None))[0], {"axe": {}})


class Ranges(TmpRaw):
    def write_runs(self, docs):
        for i, d in enumerate(docs):
            psi.run_cache_path(self.raw, URLS[0][1], "mobile", i).write_text(json.dumps(d))

    def test_median_low_high_and_runs_per_metric(self):
        self.write_runs([doc(s, lcp) for s, lcp in
                         [(0.81, 3000), (0.90, 2000), (0.87, 2500), (0.85, 2400), (0.88, 2600)]])
        r = psi.ranges(self.raw, URLS, "mobile")["Home — mobile"]
        self.assertEqual(r["perf"], {"median": 87, "low": 81, "high": 90, "runs": 5})
        self.assertEqual(r["lcp_s"], {"median": 2.5, "low": 2.0, "high": 3.0, "runs": 5})

    def test_two_pages_same_label_keep_two_rows(self):
        urls = [("/products", "https://example.test/products/a"),
                ("/products", "https://example.test/products/b")]
        psi.run_cache_path(self.raw, urls[0][1], "mobile", 0).write_text(
            json.dumps(doc(0.5)))
        psi.run_cache_path(self.raw, urls[1][1], "mobile", 0).write_text(
            json.dumps(doc(0.9)))
        r = psi.ranges(self.raw, urls, "mobile")
        self.assertEqual(list(r.keys()),
                         ["/products (https://example.test/products/a) — mobile",
                          "/products (https://example.test/products/b) — mobile"])
        self.assertEqual(r["/products (https://example.test/products/a) — mobile"]["perf"]["median"], 50)
        self.assertEqual(r["/products (https://example.test/products/b) — mobile"]["perf"]["median"], 90)

    def test_a_missing_metric_is_skipped_and_runs_drops(self):
        self.write_runs([doc(0.8, 2000), doc(0.8, None), doc(0.8, 3000), doc(0.8, 4000), doc(0.8, 5000)])
        lcp = psi.ranges(self.raw, URLS, "mobile")["Home — mobile"]["lcp_s"]
        self.assertEqual(lcp["runs"], 4)
        self.assertEqual((lcp["low"], lcp["high"]), (2.0, 5.0))

    def assert_ranges_median_is_median_run_score(self, scores):
        docs = [doc(s) for s in scores]
        self.write_runs(docs)
        r = psi.ranges(self.raw, URLS, "mobile")["Home — mobile"]["perf"]["median"]
        mr = psi.score(psi.median_run(docs)["lighthouseResult"], "performance")
        self.assertEqual(r, mr)

    def test_ranges_median_equals_median_run_score_when_a_run_is_lost(self):
        self.assert_ranges_median_is_median_run_score((0.5, 0.6, 0.8, 0.9))

    def test_ranges_median_equals_median_run_score_when_a_run_has_no_score(self):
        self.assert_ranges_median_is_median_run_score((None, 0.5, 0.6, 0.8, 0.9))


class SeoFetch(TmpRaw):
    def setUp(self):
        super().setUp()
        self.challenge = (HERE / "fixtures" / "challenge-cloudflare.html").read_bytes()

    def test_a_200_challenge_page_raises_and_is_not_cached(self):
        resp = mock.MagicMock()
        resp.__enter__.return_value = resp
        resp.read.return_value = self.challenge
        resp.headers.get_content_charset.return_value = "utf-8"
        resp.headers.get.return_value = ""
        resp.status = 200
        resp.geturl.return_value = "https://example.test/"
        with mock.patch.object(seo.urllib.request, "urlopen", return_value=resp):
            with self.assertRaises(Challenged):
                seo.fetch("https://example.test/", True, self.raw)
        self.assertEqual(list(self.raw.glob("*.seo.json")), [])

    def test_a_403_challenge_page_raises(self):
        err = urllib.error.HTTPError("https://example.test/", 403, "Forbidden", {}, io.BytesIO(self.challenge))
        with mock.patch.object(seo.urllib.request, "urlopen", side_effect=err):
            with self.assertRaises(Challenged):
                seo.fetch("https://example.test/", True, self.raw)

    def test_a_plain_404_is_still_just_a_page_issue(self):
        err = urllib.error.HTTPError("https://example.test/x", 404, "Not Found", {}, io.BytesIO(b"<title>Not found</title>"))
        with mock.patch.object(seo.urllib.request, "urlopen", side_effect=err):
            self.assertIsNone(seo.fetch("https://example.test/x", True, self.raw))


class PathCollision(unittest.TestCase):
    def setUp(self):
        self.raw = Path("raw")

    def test_urls_sharing_80_chars_get_different_paths(self):
        long = "https://example.test/products/" + "a" * 80
        a = long + "-red"
        b = long + "-blue"
        self.assertNotEqual(psi.cache_path(self.raw, a, "mobile"),
                            psi.cache_path(self.raw, b, "mobile"))
        self.assertNotEqual(psi.run_cache_path(self.raw, a, "mobile", 0),
                            psi.run_cache_path(self.raw, b, "mobile", 0))
        self.assertNotEqual(seo.cache_path(self.raw, a),
                            seo.cache_path(self.raw, b))

    def test_a_measured_page_that_collides_with_none_keeps_hazels_name(self):
        # Hazel's evaluation.py rebuilds the SEO filename itself.
        for url in ("https://example.test/", "https://example.test/products/" + "a" * 80):
            hazel = "".join(c if c.isalnum() else "_" for c in url)[:80]
            with mock.patch.object(psi, "golden_path", return_value=[("Page", url)]):
                self.assertEqual(seo.cache_path(self.raw, url).name, f"{hazel}.seo.json")


class Timeout(unittest.TestCase):
    def test_a_timeout_lets_the_runner_clean_up(self):
        with tempfile.TemporaryDirectory() as tmp:
            runner = Path(tmp) / "runner.mjs"
            runner.write_text(
                'import { writeFileSync } from "node:fs";\n'
                'process.on("SIGTERM", () => { writeFileSync(process.argv[3], "cleaned"); process.exit(); });\n'
                "setInterval(() => {}, 1000);\n")
            marker = Path(tmp) / "marker"
            with mock.patch.object(psi, "LAB", runner):
                self.assertIsNone(psi.fetch(str(marker), "mobile", tries=1, timeout=3))
            self.assertTrue(marker.exists())


class ConfigPath(unittest.TestCase):
    def test_hobbes_toml_env_var_is_read(self):
        self.assertEqual(config.golden_path(), URLS)
        self.assertEqual(config.sample_path(), "/products/")


if __name__ == "__main__":
    unittest.main()
