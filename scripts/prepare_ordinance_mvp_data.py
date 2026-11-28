"""Prepare reproducible spatial inputs for the ordinance MVP.

Reads the source ZIP in place and never applies the legacy DaeguPay keyword
filter.  Outputs retain every source store row; rows without a usable WGS84
coordinate have a null geometry and ``invalid_coordinate`` status so the raw
row accounting remains auditable.
"""

from __future__ import annotations

import json
import sys
import zipfile
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path

import geopandas as gpd
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = ROOT / "data_processed"

SANGGA_ZIP = DATA / "소상공인시장진흥공단_상가(상권)정보_20260630.zip"
SANGGA_ENTRY = "소상공인시장진흥공단_상가(상권)정보_대구_202606.csv"
SIGUNGU_SHP = next(DATA.rglob("bnd_sigungu_00_2025_2Q.shp"))
SIDO_SHP = next(DATA.rglob("bnd_sido_00_2025_2Q.shp"))

STORE_OUT = OUT / "ordinance_store_points.parquet"
DISTRICT_OUT = OUT / "ordinance_districts.parquet"
REPORT_OUT = OUT / "ordinance_data_report.json"

RAW_CRS = "EPSG:4326"
OUTPUT_CRS = "EPSG:5179"
SOURCE_REFERENCE_DATE = "2026-06-30"
EXPECTED_JURISDICTIONS = {
    "중구", "동구", "서구", "남구", "북구", "수성구", "달서구", "달성군", "군위군",
}

STORE_COLUMNS = {
    "상가업소번호": "store_id",
    "상호명": "store_name",
    "지점명": "branch_name",
    "상권업종대분류코드": "major_category_code",
    "상권업종대분류명": "major_category_name",
    "상권업종중분류코드": "middle_category_code",
    "상권업종중분류명": "middle_category_name",
    "상권업종소분류코드": "minor_category_code",
    "상권업종소분류명": "minor_category_name",
    "표준산업분류코드": "standard_industry_code",
    "표준산업분류명": "standard_industry_name",
    "시군구코드": "source_sigungu_code",
    "시군구명": "source_sigungu_name",
    "행정동코드": "source_admin_dong_code",
    "행정동명": "source_admin_dong_name",
    "지번주소": "lot_address",
    "도로명주소": "road_address",
    "경도": "longitude",
    "위도": "latitude",
}


def _json_default(value):
    if isinstance(value, Path):
        return str(value)
    if hasattr(value, "item"):
        return value.item()
    raise TypeError(f"JSON 직렬화 불가: {type(value).__name__}")


def _zip_entry_name(archive: zipfile.ZipFile) -> str:
    """Find the Daegu entry without extracting the archive."""
    for info in archive.infolist():
        try:
            recovered = info.filename.encode("cp437").decode("cp949")
        except (UnicodeDecodeError, UnicodeEncodeError):
            recovered = info.filename
        if recovered == SANGGA_ENTRY or info.filename == SANGGA_ENTRY:
            return info.filename
    raise FileNotFoundError(f"ZIP 내부에 {SANGGA_ENTRY} 없음: {SANGGA_ZIP}")


def read_stores() -> tuple[pd.DataFrame, dict]:
    """Read all source rows and retain raw coordinate text values."""
    with zipfile.ZipFile(SANGGA_ZIP) as archive:
        entry = _zip_entry_name(archive)
        with archive.open(entry) as source:
            raw = pd.read_csv(
                source,
                encoding="utf-8-sig",
                dtype="string",
                keep_default_na=False,
                na_values=[""],
            )

    missing = sorted(set(STORE_COLUMNS) - set(raw.columns))
    if missing:
        raise ValueError(f"상가정보 필수 컬럼 없음: {missing}")

    df = raw[list(STORE_COLUMNS)].rename(columns=STORE_COLUMNS).copy()
    df.insert(0, "source_row_number", pd.Series(range(1, len(df) + 1), dtype="Int64"))
    df["source_reference_date"] = pd.Series(SOURCE_REFERENCE_DATE, index=df.index, dtype="string")

    lon = pd.to_numeric(df["longitude"], errors="coerce")
    lat = pd.to_numeric(df["latitude"], errors="coerce")
    numeric = lon.notna() & lat.notna()
    in_wgs84_range = numeric & lon.between(-180, 180) & lat.between(-90, 90)
    df["coordinate_parse_status"] = pd.Series("valid", index=df.index, dtype="string")
    df.loc[~numeric, "coordinate_parse_status"] = "not_numeric"
    df.loc[numeric & ~in_wgs84_range, "coordinate_parse_status"] = "out_of_wgs84_range"

    geometry = gpd.points_from_xy(lon.where(in_wgs84_range), lat.where(in_wgs84_range))
    stores = gpd.GeoDataFrame(df, geometry=geometry, crs=RAW_CRS).to_crs(OUTPUT_CRS)
    stores.loc[~in_wgs84_range, "geometry"] = None
    stores["spatial_match_status"] = pd.Series(pd.NA, index=stores.index, dtype="string")
    stores.loc[in_wgs84_range, "spatial_match_status"] = "pending"
    stores.loc[~in_wgs84_range, "spatial_match_status"] = "invalid_coordinate"
    stores["spatial_match_count"] = pd.Series(pd.NA, index=stores.index, dtype="Int64")
    stores["spatial_sigungu_code"] = pd.Series(pd.NA, index=stores.index, dtype="string")
    stores["spatial_sigungu_name"] = pd.Series(pd.NA, index=stores.index, dtype="string")

    meta = {
        "raw_rows": int(len(raw)),
        "zip_entry": SANGGA_ENTRY,
        "numeric_coordinate_rows": int(numeric.sum()),
        "out_of_wgs84_range_rows": int((numeric & ~in_wgs84_range).sum()),
        "valid_coordinate_rows": int(in_wgs84_range.sum()),
        "invalid_coordinate_rows": int((~in_wgs84_range).sum()),
    }
    return stores, meta


def read_districts() -> tuple[gpd.GeoDataFrame, dict]:
    """Filter the national SIGUNGU layer to the nine Daegu jurisdictions."""
    national = gpd.read_file(SIGUNGU_SHP)
    if national.crs is None or national.crs.to_epsg() != 5179:
        raise ValueError(f"시군구 경계 CRS가 EPSG:5179가 아님: {national.crs}")
    required = {"BASE_DATE", "SIGUNGU_CD", "SIGUNGU_NM", "geometry"}
    missing = sorted(required - set(national.columns))
    if missing:
        raise ValueError(f"시군구 경계 필수 컬럼 없음: {missing}")

    national = national.copy()
    national["SIGUNGU_CD"] = national["SIGUNGU_CD"].astype("string")
    national["SIGUNGU_NM"] = national["SIGUNGU_NM"].astype("string")
    # This SGIS release uses the SIDO code 22 as the SIGUNGU code prefix for
    # Daegu (for example, 22010). The expected-name check below remains the
    # authoritative guard against an unintended filter result.
    selected = national[national["SIGUNGU_CD"].str.startswith("22", na=False)].copy()
    actual_names = set(selected["SIGUNGU_NM"].dropna())
    if actual_names != EXPECTED_JURISDICTIONS:
        raise ValueError(
            "대구 9개 관할 집합 불일치: "
            f"missing={sorted(EXPECTED_JURISDICTIONS - actual_names)}, "
            f"unexpected={sorted(actual_names - EXPECTED_JURISDICTIONS)}"
        )

    duplicate_codes = selected["SIGUNGU_CD"].duplicated(keep=False)
    if duplicate_codes.any():
        raise ValueError(
            "대구 시군구 코드 중복 feature 발견; dissolve하지 않고 중단: "
            f"{selected.loc[duplicate_codes, 'SIGUNGU_CD'].tolist()}"
        )
    if selected["geometry"].is_empty.any() or selected["geometry"].isna().any():
        raise ValueError("대구 시군구 경계에 빈 geometry 발견; 자동 수리하지 않고 중단")
    if (~selected["geometry"].is_valid).any():
        raise ValueError("대구 시군구 경계에 invalid geometry 발견; 자동 수리하지 않고 중단")

    districts = selected.rename(columns={
        "SIGUNGU_CD": "sigungu_code",
        "SIGUNGU_NM": "sigungu_name",
        "BASE_DATE": "source_base_date",
    })[["sigungu_code", "sigungu_name", "source_base_date", "geometry"]].copy()
    districts["sigungu_code"] = districts["sigungu_code"].astype("string")
    districts["sigungu_name"] = districts["sigungu_name"].astype("string")
    districts["source_base_date"] = districts["source_base_date"].astype("string")
    districts = districts.sort_values(["sigungu_code", "sigungu_name"], kind="stable").reset_index(drop=True)

    sido = gpd.read_file(SIDO_SHP)
    if sido.crs is None or sido.crs.to_epsg() != 5179:
        raise ValueError(f"시도 경계 CRS가 EPSG:5179가 아님: {sido.crs}")
    daegu_sido = sido[sido["SIDO_CD"].astype("string") == "22"].copy()
    if len(daegu_sido) != 1 or daegu_sido["SIDO_NM"].iloc[0] != "대구광역시":
        raise ValueError("대구 시도 경계가 하나의 '대구광역시' feature가 아님")

    district_union = districts.geometry.union_all()
    sido_geometry = daegu_sido.geometry.iloc[0]
    district_union_area = float(district_union.area)
    sido_area = float(sido_geometry.area)
    diff = district_union_area - sido_area
    geom_types = districts.geom_type.value_counts().sort_index().to_dict()
    meta = {
        "national_source_features": int(len(national)),
        "daegu_filter_features": int(len(districts)),
        "unique_jurisdictions": int(districts["sigungu_name"].nunique(dropna=True)),
        "expected_jurisdictions": sorted(EXPECTED_JURISDICTIONS),
        "actual_jurisdictions": sorted(districts["sigungu_name"].dropna().tolist()),
        "crs": OUTPUT_CRS,
        "geometry_types": geom_types,
        "empty_geometry_count": int(districts.geometry.is_empty.sum()),
        "invalid_geometry_count": int((~districts.geometry.is_valid).sum()),
        "duplicate_sigungu_code_count": int(districts["sigungu_code"].duplicated().sum()),
        "area_m2_by_jurisdiction": {
            row.sigungu_name: float(row.geometry.area) for row in districts.itertuples(index=False)
        },
        "district_union_area_m2": district_union_area,
        "daegu_sido_area_m2": sido_area,
        "union_minus_sido_area_m2": diff,
        "union_minus_sido_area_ratio": (diff / sido_area) if sido_area else None,
        "source_base_dates": sorted(districts["source_base_date"].dropna().unique().tolist()),
        "limitation": (
            "SGIS 2025년 2분기 경계는 MVP의 공간 분기용 자료이며 "
            "행정 신청의 최종 관할·경계 증빙으로 사용하면 안 됨"
        ),
    }
    return districts, meta


def _matches_by_row(joined: gpd.GeoDataFrame) -> dict[int, list[tuple[str, str]]]:
    if joined.empty:
        return {}
    kept = joined.dropna(subset=["sigungu_code"])
    result: dict[int, list[tuple[str, str]]] = {}
    for row_number, group in kept.groupby("source_row_number", sort=False):
        pairs = sorted({(str(r.sigungu_code), str(r.sigungu_name)) for r in group.itertuples()})
        result[int(row_number)] = pairs
    return result


def assign_spatial_jurisdiction(stores: gpd.GeoDataFrame, districts: gpd.GeoDataFrame) -> dict:
    """Classify every source row without forcing boundary/multi matches to one district."""
    valid_mask = stores["coordinate_parse_status"].eq("valid")
    points = stores.loc[valid_mask, ["source_row_number", "geometry"]].copy()
    district_cols = districts[["sigungu_code", "sigungu_name", "geometry"]]

    interior = gpd.sjoin(points, district_cols, how="left", predicate="within")
    interior_matches = _matches_by_row(interior)
    no_interior_rows = points.loc[~points["source_row_number"].isin(interior_matches)]
    touching = gpd.sjoin(no_interior_rows, district_cols, how="left", predicate="intersects")
    touching_matches = _matches_by_row(touching)

    multiple_details = []
    boundary_single_count = 0
    for index, row in stores.loc[valid_mask].iterrows():
        source_row = int(row["source_row_number"])
        matches = interior_matches.get(source_row)
        if matches is not None and len(matches) == 1:
            code, name = matches[0]
            stores.at[index, "spatial_match_status"] = "unique_match"
            stores.at[index, "spatial_match_count"] = 1
            stores.at[index, "spatial_sigungu_code"] = code
            stores.at[index, "spatial_sigungu_name"] = name
            continue

        if matches is not None:
            stores.at[index, "spatial_match_status"] = "boundary_match"
            stores.at[index, "spatial_match_count"] = len(matches)
            multiple_details.append({
                "source_row_number": source_row,
                "store_id": row["store_id"],
                "match_kind": "multiple_within_polygons",
                "matches": [{"sigungu_code": c, "sigungu_name": n} for c, n in matches],
            })
            continue

        matches = touching_matches.get(source_row)
        if matches:
            stores.at[index, "spatial_match_status"] = "boundary_match"
            stores.at[index, "spatial_match_count"] = len(matches)
            if len(matches) == 1:
                boundary_single_count += 1
            else:
                multiple_details.append({
                    "source_row_number": source_row,
                    "store_id": row["store_id"],
                    "match_kind": "touches_multiple_boundaries",
                    "matches": [{"sigungu_code": c, "sigungu_name": n} for c, n in matches],
                })
            continue

        stores.at[index, "spatial_match_status"] = "unmatched"
        stores.at[index, "spatial_match_count"] = 0

    unique = stores["spatial_match_status"].eq("unique_match")
    comparable = unique & stores["source_sigungu_code"].notna()
    code_agree = comparable & stores["source_sigungu_code"].eq(stores["spatial_sigungu_code"])
    code_mismatch = comparable & ~code_agree
    name_comparable = unique & stores["source_sigungu_name"].notna()
    name_mismatch = name_comparable & ~stores["source_sigungu_name"].eq(stores["spatial_sigungu_name"])
    examples = stores.loc[code_mismatch, [
        "source_row_number", "store_id", "source_sigungu_code", "source_sigungu_name",
        "spatial_sigungu_code", "spatial_sigungu_name",
    ]].head(50)

    return {
        "status_counts": {
            status: int((stores["spatial_match_status"] == status).sum())
            for status in ("unique_match", "boundary_match", "unmatched", "invalid_coordinate")
        },
        "spatial_unique_match_counts_by_sigungu": {
            name: int(count) for name, count in stores.loc[unique, "spatial_sigungu_name"].value_counts().sort_index().items()
        },
        "source_spatial_comparison": {
            "comparable_unique_match_rows": int(comparable.sum()),
            "code_match_rows": int(code_agree.sum()),
            "code_mismatch_rows": int(code_mismatch.sum()),
            "source_code_missing_in_unique_match_rows": int((unique & stores["source_sigungu_code"].isna()).sum()),
            "name_comparable_rows": int(name_comparable.sum()),
            "name_mismatch_rows": int(name_mismatch.sum()),
            "non_unique_or_nonspatial_rows": int((~unique).sum()),
            "mismatch_examples_max_50": examples.to_dict(orient="records"),
        },
        "boundary_single_match_rows": boundary_single_count,
        "multiple_match_records": multiple_details,
    }


def store_report(stores: gpd.GeoDataFrame, read_meta: dict, spatial_meta: dict) -> dict:
    duplicate_mask = stores["store_id"].notna() & stores["store_id"].duplicated(keep=False)
    duplicate_groups = (
        stores.loc[stores["store_id"].notna()].groupby("store_id", dropna=True).size().gt(1).sum()
    )
    source_counts = stores["source_sigungu_name"].fillna("<null>").value_counts().sort_index()
    category_missing = {
        column: int(stores[column].isna().sum())
        for column in (
            "major_category_code", "major_category_name", "middle_category_code", "middle_category_name",
            "minor_category_code", "minor_category_name",
        )
    }
    status = spatial_meta["status_counts"]
    valid_total = status["unique_match"] + status["boundary_match"] + status["unmatched"]
    return {
        **read_meta,
        "output_rows": int(len(stores)),
        "output_crs": OUTPUT_CRS,
        "geometry_null_rows": int(stores.geometry.isna().sum()),
        "unique_store_ids": int(stores["store_id"].nunique(dropna=True)),
        "store_id_missing_rows": int(stores["store_id"].isna().sum()),
        "duplicate_store_id_rows": int(duplicate_mask.sum()),
        "duplicate_store_id_groups": int(duplicate_groups),
        "duplicate_store_id_definition": "null이 아닌 store_id 중 중복 그룹에 속하는 모든 행 수",
        "source_sigungu_counts": {name: int(count) for name, count in source_counts.items()},
        "spatial_unique_match_counts_by_sigungu": spatial_meta["spatial_unique_match_counts_by_sigungu"],
        **status,
        "source_spatial_comparison": spatial_meta["source_spatial_comparison"],
        "boundary_single_match_rows": spatial_meta["boundary_single_match_rows"],
        "multiple_match_records": spatial_meta["multiple_match_records"],
        "category_missing_counts": category_missing,
        "franchise_filter_applied": False,
        "industry_exclusion_applied": False,
        "legacy_sangga_exclude_keywords_called": False,
        "same_name_or_address_deduplication_applied": False,
        "candidate_discovery_eligible_status": "unique_match_only",
        "row_accounting": {
            "raw_equals_output": int(read_meta["raw_rows"]) == int(len(stores)),
            "valid_plus_invalid_equals_raw": valid_total + status["invalid_coordinate"] == int(read_meta["raw_rows"]),
            "spatial_statuses_sum": sum(status.values()),
            "spatial_statuses_equal_raw": sum(status.values()) == int(read_meta["raw_rows"]),
        },
    }


def build_report(store_meta: dict, district_meta: dict) -> dict:
    return {
        "schema_version": "1.0.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source_files": {
            "sangga_zip": str(SANGGA_ZIP.relative_to(ROOT)),
            "sangga_zip_entry": SANGGA_ENTRY,
            "sigungu_boundary": str(SIGUNGU_SHP.relative_to(ROOT)),
            "sido_boundary_validation": str(SIDO_SHP.relative_to(ROOT)),
        },
        "source_reference_dates": {
            "store_points": SOURCE_REFERENCE_DATE,
            "sigungu_boundary": district_meta["source_base_dates"],
        },
        "output_crs": OUTPUT_CRS,
        "library_versions": {
            "python": sys.version.split()[0],
            "pandas": version("pandas"),
            "geopandas": version("geopandas"),
            "shapely": version("shapely"),
            "pyogrio": version("pyogrio"),
            "pyarrow": version("pyarrow"),
        },
        "stores": store_meta,
        "districts": district_meta,
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    stores, store_read_meta = read_stores()
    districts, district_meta = read_districts()
    spatial_meta = assign_spatial_jurisdiction(stores, districts)
    stores = stores.sort_values(["store_id", "source_row_number"], na_position="last", kind="stable").reset_index(drop=True)

    store_meta = store_report(stores, store_read_meta, spatial_meta)
    report = build_report(store_meta, district_meta)

    if not all(report["stores"]["row_accounting"].values()):
        raise AssertionError(f"점포 행 회계 불일치: {report['stores']['row_accounting']}")

    stores.to_parquet(STORE_OUT, index=False)
    districts.to_parquet(DISTRICT_OUT, index=False)
    REPORT_OUT.write_text(
        json.dumps(report, ensure_ascii=False, indent=2, default=_json_default), encoding="utf-8"
    )

    print(f"[done] {STORE_OUT} ({len(stores):,} rows, {stores.crs})")
    print(f"[done] {DISTRICT_OUT} ({len(districts):,} rows, {districts.crs})")
    print(f"[done] {REPORT_OUT}")
    print(f"[check] status={report['stores']['row_accounting']}")


if __name__ == "__main__":
    main()
