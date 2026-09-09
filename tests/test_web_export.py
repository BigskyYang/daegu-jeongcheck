"""Contract tests for the deterministic React static-data export."""

from __future__ import annotations

import hashlib
import json
import math
import subprocess
import sys
import unittest
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "public" / "data"
OUTPUTS = ["typology.json", "metrics.json", "allocation.json", "meta.json"]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def assert_finite_json(test: unittest.TestCase, value: object) -> None:
    if isinstance(value, float):
        test.assertTrue(math.isfinite(value))
    elif isinstance(value, dict):
        for child in value.values():
            assert_finite_json(test, child)
    elif isinstance(value, list):
        for child in value:
            assert_finite_json(test, child)


class WebExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.grids_hash_before = digest(DATA / "grids.geojson")
        subprocess.run([sys.executable, str(ROOT / "scripts" / "export_web_data.py")], check=True, cwd=ROOT)
        cls.first_hashes = {name: digest(DATA / name) for name in OUTPUTS}
        subprocess.run([sys.executable, str(ROOT / "scripts" / "export_web_data.py")], check=True, cwd=ROOT)
        cls.second_hashes = {name: digest(DATA / name) for name in OUTPUTS}
        cls.payloads = {name: json.loads((DATA / name).read_text(encoding="utf-8")) for name in OUTPUTS}
        cls.grids = json.loads((DATA / "grids.geojson").read_text(encoding="utf-8"))
        cls.typology_report = json.loads((ROOT / "data_processed" / "typology_report.json").read_text(encoding="utf-8"))
        cls.allocation_report = json.loads((ROOT / "data_processed" / "allocation_report.json").read_text(encoding="utf-8"))
        cls.manifest = json.loads((ROOT / "ledger" / "data" / "policy-c-manifest.json").read_text(encoding="utf-8"))

    def test_strict_json_and_repeatability(self) -> None:
        self.assertEqual(self.first_hashes, self.second_hashes)
        self.assertEqual(self.grids_hash_before, digest(DATA / "grids.geojson"))
        for name, payload in self.payloads.items():
            serialized = (DATA / name).read_text(encoding="utf-8")
            self.assertNotIn("NaN", serialized)
            self.assertNotIn("Infinity", serialized)
            self.assertNotIn("-Infinity", serialized)
            self.assertNotIn("\ufffd", serialized)
            assert_finite_json(self, payload)

    def test_grid_sets_and_counts(self) -> None:
        geo_codes = {feature["properties"]["grid_cd"] for feature in self.grids["features"]}
        self.assertEqual(len(geo_codes), 8692)
        for name in ("typology.json", "metrics.json", "allocation.json"):
            rows = self.payloads[name]["records"]
            codes = [row["grid_cd"] for row in rows]
            self.assertEqual(len(rows), 8692)
            self.assertEqual(codes, sorted(codes))
            self.assertEqual(len(codes), len(set(codes)))
            self.assertEqual(set(codes), geo_codes)

    def test_typology_contract(self) -> None:
        rows = self.payloads["typology.json"]["records"]
        target = [row for row in rows if row["analysis_target"]]
        self.assertEqual(sum(row["in_daegu"] for row in rows), 5974)
        self.assertEqual(len(target), 833)
        typed = [row for row in target if row["type_id"] is not None]
        self.assertEqual(len(typed), 828)
        self.assertEqual(Counter(str(row["type_id"]) for row in typed), Counter(self.typology_report["type_counts"]))
        counts = self.payloads["meta.json"]["counts"]
        self.assertEqual(counts["axis2_missing_analysis_target"], 84)
        self.assertEqual(counts["axis2_missing_classified_target"], 82)
        self.assertEqual(counts["axis2_missing_unclassified_target"], 2)
        self.assertEqual(
            counts["axis2_missing_analysis_target"],
            counts["axis2_missing_classified_target"] + counts["axis2_missing_unclassified_target"],
        )
        for row in rows:
            if row["axis2_value"] is None:
                self.assertIsNotNone(row["axis2_undefined_reason"])
            if row["analysis_target"] and row["type_id"] is None:
                self.assertIsNone(row["type_label"])

    def test_allocation_contract(self) -> None:
        rows = self.payloads["allocation.json"]["records"]
        target = [row for row in rows if row["analysis_target"]]
        self.assertEqual(Counter(row["rate_c"] for row in target), Counter({0.0: 126, 0.03: 651, 0.05: 56}))
        self.assertTrue(all(row["rate_b"] == 0.03 for row in target))
        self.assertTrue(all(row["rate_a"] == 0.0 for row in rows if row["in_daegu"]))
        expected_cost = self.allocation_report["c_allocation"]["cost_krw"]
        self.assertAlmostEqual(sum(row["budget_c_krw"] or 0 for row in rows), expected_cost, places=3)
        self.assertEqual(self.payloads["meta.json"]["policy"]["metrics"], self.allocation_report["policy_metrics"])
        for row in rows:
            if not row["in_daegu"]:
                for field in ("rate_a", "rate_b", "rate_c", "budget_a_krw", "budget_b_krw", "budget_c_krw"):
                    self.assertIsNone(row[field])

    def test_manifest_summary(self) -> None:
        ledger = self.payloads["meta.json"]["ledger_manifest"]
        for key in ("policy_version_id", "merkle_root", "manifest_hash", "leaf_count", "rate_distribution_bps", "total_budget_won", "unallocated_reserve_won"):
            self.assertEqual(ledger[key], self.manifest[key])


if __name__ == "__main__":
    unittest.main()
