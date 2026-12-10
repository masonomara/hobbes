import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
os.environ["HOBBES_TOML"] = str(HERE / "fixtures" / "hobbes.toml")
sys.path.insert(0, str(HERE.parent / "hobbes" / "tools"))
import job
import psi
import seo

URL = "https://example.test/"
AXE = json.dumps({"axe": {"violations": []}, "_page": {"status": 200, "title": "Home", "html": "<html></html>"}})


class RunDir(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.run_dir = Path(self.tmp.name)
        (self.run_dir / "raw").mkdir()


class Lab(RunDir):
    def lab(self, runs, axe=None):
        def capture(raw, urls, fresh, strategies, on_run):
            for i in range(runs):
                psi.run_cache_path(raw, URL, "mobile", i).write_text(json.dumps({"lighthouseResult": {}}))

        axe = axe or subprocess.CompletedProcess([], 0, AXE, "")
        with mock.patch.object(psi, "capture", side_effect=capture), \
             mock.patch.object(psi, "run_lab", return_value=axe):
            job.lab(self.run_dir, "mobile")

    def test_a_page_with_too_few_runs_fails_the_job(self):
        with self.assertRaises(job.Failed):
            self.lab(job.MIN_RUNS - 1)

    def test_a_page_with_enough_runs_passes(self):
        self.lab(job.MIN_RUNS)
        self.assertTrue((self.run_dir / "raw" / "ranges-mobile.json").exists())

    def test_an_error_status_in_the_axe_pass_fails_the_job(self):
        page = json.loads(AXE)
        page["_page"]["status"] = 404
        with self.assertRaises(job.Failed):
            self.lab(job.MIN_RUNS, subprocess.CompletedProcess([], 0, json.dumps(page), ""))
        self.assertEqual(list((self.run_dir / "raw").glob("*.axe.json")), [])

    def test_an_axe_pass_that_fails_to_load_fails_the_job(self):
        failed = subprocess.CompletedProcess([], 1, "", "net::ERR_NAME_NOT_RESOLVED")
        with self.assertRaisesRegex(job.Failed, "ERR_NAME_NOT_RESOLVED"):
            self.lab(job.MIN_RUNS, failed)


# One steady check, one that depends on timing, and one accessibility check, all failing.
LIGHTHOUSE = {"lighthouseResult": {
    "categories": {
        "performance": {"score": 0.5, "auditRefs": [{"id": "unused-javascript"}, {"id": "server-response-time"}]},
        "accessibility": {"score": 0.5, "auditRefs": [{"id": "button-name"}]},
    },
    "audits": {
        "unused-javascript": {"score": 0, "title": "Reduce unused JavaScript"},
        "server-response-time": {"score": 0, "title": "Reduce server response time"},
        "button-name": {"score": 0, "scoreDisplayMode": "binary", "title": "Buttons need a name"},
    },
}}


class Early(RunDir):
    def test_the_first_run_sends_its_timing_free_findings_once(self):
        pages = [("Home", URL), ("Product", "https://example.test/products/a")]
        out = io.StringIO()
        with mock.patch.object(psi, "fetch", return_value=LIGHTHOUSE), \
             mock.patch.object(job.config, "golden_path", return_value=pages), \
             mock.patch.object(psi, "run_lab", return_value=subprocess.CompletedProcess([], 0, AXE, "")), \
             contextlib.redirect_stdout(out):
            job.lab(self.run_dir, "mobile")
        events = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual([i for i, e in enumerate(events) if "early" in e], [1])   # right after the first file
        early = {f["key"]: f["system"] for f in events[1]["early"]}
        self.assertEqual(sorted(early), ["a11y/lighthouse/button-name", "perf/lighthouse/unused-javascript"])

        (self.run_dir / "raw" / "crawl.json").write_text("{}")
        job.findings(self.run_dir)
        catalog = json.loads((self.run_dir / "findings.json").read_text())["findings"]
        self.assertLessEqual(early.items(), {f["key"]: f["system"] for f in catalog}.items())


class Site(RunDir):
    def test_a_page_with_no_seo_fetch_fails_the_job(self):
        with mock.patch.object(seo, "fetch", return_value=None), \
             mock.patch.object(seo, "site_file", return_value="✓"), \
             mock.patch.object(job.crawl, "capture") as crawl:
            with self.assertRaises(job.Failed):
                job.site(self.run_dir)
        crawl.assert_not_called()


class Findings(RunDir):
    def test_without_crawl_json_the_job_fails(self):
        with self.assertRaises(job.Failed):
            job.findings(self.run_dir)

    def test_it_writes_the_catalog_and_the_markdown(self):
        (self.run_dir / "raw" / "crawl.json").write_text(json.dumps({"tables": {}}))
        job.findings(self.run_dir)
        out = json.loads((self.run_dir / "findings.json").read_text())
        self.assertEqual(sorted(out), ["findings", "markdown", "systems"])
        self.assertIsInstance(out["markdown"], str)


if __name__ == "__main__":
    unittest.main()
