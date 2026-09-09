"""Regression checks for ordinance MVP spatial input preparation."""

from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

import geopandas as gpd


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "prepare_ordinance_mvp_data.py"
STORE_PATH = ROOT / "data_processed" / "ordinance_store_points.parquet"
DISTRICT_PATH = ROOT / "data_processed" / "ordinance_districts.parquet"
REPORT_PATH = ROOT / "data_processed" / "ordinance_data_report.json"
EXPECTED = {"중구", "동구", "서구", "남구", "북구", "수성구", "달서구", "달성군", "군위군"}


class OrdinanceDataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stores = gpd.read_parquet(STORE_PATH)
        cls.districts = gpd.read_parquet(DISTRICT_PATH)
        cls.report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))

    def test_outputs_exist_and_read(self):
        self.assertTrue(STORE_PATH.is_file())
        self.assertTrue(DISTRICT_PATH.is_file())
        self.assertTrue(REPORT_PATH.is_file())
        self.assertEqual(self.report["schema_version"], "1.0.0")

    def test_store_raw_row_accounting(self):
        stores = self.report["stores"]
        self.assertEqual(stores["raw_rows"], 118_357)
        self.assertEqual(len(self.stores), stores["output_rows"])
        self.assertEqual(stores["raw_rows"], stores["output_rows"])
        self.assertTrue(all(stores["row_accounting"].values()))

    def test_store_crs_geometry_and_status_accounting(self):
        stores = self.report["stores"]
        self.assertEqual(self.stores.crs.to_epsg(), 5179)
        valid = self.stores["spatial_match_status"] != "invalid_coordinate"
        self.assertTrue((self.stores.loc[valid, "geometry"].geom_type == "Point").all())
        self.assertEqual(int((self.stores["spatial_match_status"] == "unique_match").sum()), stores["unique_match"])
        statuses = ["unique_match", "boundary_match", "unmatched", "invalid_coordinate"]
        self.assertEqual(sum(int((self.stores["spatial_match_status"] == s).sum()) for s in statuses), len(self.stores))

    def test_store_id_duplicate_report(self):
        duplicate_rows = int((self.stores["store_id"].notna() & self.stores["store_id"].duplicated(keep=False)).sum())
        duplicate_groups = int(self.stores.loc[self.stores["store_id"].notna()].groupby("store_id").size().gt(1).sum())
        self.assertEqual(duplicate_rows, self.report["stores"]["duplicate_store_id_rows"])
        self.assertEqual(duplicate_groups, self.report["stores"]["duplicate_store_id_groups"])

    def test_no_franchise_or_keyword_exclusion(self):
        stores = self.report["stores"]
        self.assertFalse(stores["franchise_filter_applied"])
        self.assertFalse(stores["industry_exclusion_applied"])
        self.assertFalse(stores["legacy_sangga_exclude_keywords_called"])
        self.assertFalse(stores["same_name_or_address_deduplication_applied"])

    def test_source_spatial_mismatch_is_retained(self):
        comparison = self.report["stores"]["source_spatial_comparison"]
        self.assertEqual(
            comparison["code_match_rows"] + comparison["code_mismatch_rows"],
            comparison["comparable_unique_match_rows"],
        )
        mismatch = self.stores[
            (self.stores["spatial_match_status"] == "unique_match")
            & self.stores["source_sigungu_code"].notna()
            & ~self.stores["source_sigungu_code"].eq(self.stores["spatial_sigungu_code"])
        ]
        self.assertEqual(len(mismatch), comparison["code_mismatch_rows"])

    def test_districts(self):
        self.assertEqual(self.districts.crs.to_epsg(), 5179)
        self.assertEqual(len(self.districts), 9)
        self.assertEqual(set(self.districts["sigungu_name"]), EXPECTED)
        self.assertTrue(self.districts["sigungu_code"].is_unique)
        self.assertFalse(self.districts.geometry.isna().any())
        self.assertFalse(self.districts.geometry.is_empty.any())
        self.assertTrue(self.districts.geometry.is_valid.all())

    def test_deterministic_core_identifiers(self):
        before = self.stores[["source_row_number", "store_id", "spatial_match_status", "spatial_sigungu_code"]].copy()
        completed = subprocess.run([sys.executable, str(SCRIPT)], cwd=ROOT, text=True, capture_output=True)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        after = gpd.read_parquet(STORE_PATH)[before.columns]
        self.assertTrue(before.equals(after))


if __name__ == "__main__":
    unittest.main()
