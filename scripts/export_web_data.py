"""Export deterministic, geometry-free JSON payloads for the React map.

This is a serialization boundary only: it never recalculates typology or
allocation policy.  Source parquet and GeoJSON files are read-only inputs.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "data_processed"
OUTPUT = ROOT / "web" / "public" / "data"
SCHEMA_VERSION = "1.0.0"
GRID_PATH = ROOT / "web" / "public" / "data" / "grids.geojson"

TYPOLOGY_FIELDS = [
    "grid_cd", "in_daegu", "analysis_target", "axis1_value", "axis1_class",
    "axis2_value", "axis2_rank_in_type", "axis2_undefined_reason", "axis3_value",
    "axis3_class", "axis4_value", "axis4_class", "type_id", "type_label", "adm_dong",
]
METRIC_FIELDS = [
    "grid_cd", "in_daegu", "center_x_5179", "center_y_5179",
    *[f"pop_{year}" for year in range(2018, 2025)],
    *[f"biz_{year}" for year in range(2018, 2025)],
    *[f"emp_{year}" for year in range(2018, 2025)],
    "store_cnt", "store_cnt_raw", "permit_open_cnt", "permit_closed_cnt",
    "permit_open_1y", "permit_closed_1y", "permit_open_3y", "permit_closed_3y",
    "permit_age_median", "permit_age_p25", "permit_age_p75",
]
ALLOCATION_FIELDS = [
    "grid_cd", "in_daegu", "analysis_target", "type_id", "tier", "axis2_pct_in_type",
    "pay_weight", "pay_share_daegu", "pay_amount_krw", "rate_a", "rate_b", "rate_c",
    "budget_a_krw", "budget_b_krw", "budget_c_krw", "alloc_stage_c",
    "rate_c_budget_x07", "rate_c_budget_x13", "rate_c_q20", "rate_c_q30",
    "crit_A_top10", "crit_B_top10", "crit_C_top10", "crit_D_top10",
    "threshold_band_flag", "n_large", "n_ssm",
]
INTEGER_FIELDS = {
    "type_id", "axis2_rank_in_type", "tier", "n_large", "n_ssm",
    *[f"{prefix}_{year}" for prefix in ("pop", "biz", "emp") for year in range(2018, 2025)],
    "store_cnt", "store_cnt_raw", "permit_open_cnt", "permit_closed_cnt",
    "permit_open_1y", "permit_closed_1y", "permit_open_3y", "permit_closed_3y",
}


def read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def json_scalar(value: Any, field: str) -> Any:
    """Convert pandas/numpy values while preserving null and numeric meaning."""
    if value is None or pd.isna(value):
        return None
    if isinstance(value, bool):
        return value
    if field in INTEGER_FIELDS:
        return int(value)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"non-finite value in {field}")
        return value
    # numpy scalar types are safely normalized through their Python scalar.
    if hasattr(value, "item"):
        return json_scalar(value.item(), field)
    return value


def records(frame: pd.DataFrame, fields: list[str]) -> list[dict[str, Any]]:
    missing = [field for field in fields if field not in frame.columns]
    if missing:
        raise ValueError(f"missing source fields: {missing}")
    subset = frame.loc[:, fields].sort_values("grid_cd", kind="mergesort")
    if subset["grid_cd"].duplicated().any():
        raise ValueError("duplicate grid_cd in source")
    return [
        {field: json_scalar(row[field], field) for field in fields}
        for _, row in subset.iterrows()
    ]


def write_json(name: str, payload: dict[str, Any]) -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    (OUTPUT / name).write_text(text, encoding="utf-8", newline="\n")


def assert_grid_contract(*frames: pd.DataFrame) -> set[str]:
    grid = read_json(GRID_PATH)
    geo_codes = {feature["properties"]["grid_cd"] for feature in grid["features"]}
    if len(geo_codes) != 8692:
        raise ValueError(f"unexpected grid GeoJSON count: {len(geo_codes)}")
    for frame in frames:
        codes = set(frame["grid_cd"])
        if len(frame) != 8692 or codes != geo_codes:
            raise ValueError("parquet grid_cd set does not match grids.geojson")
    return geo_codes


def main() -> None:
    master = pd.read_parquet(INPUT / "master.parquet")
    typology = pd.read_parquet(INPUT / "typology.parquet")
    allocation = pd.read_parquet(INPUT / "allocation.parquet")
    typology_report = read_json(INPUT / "typology_report.json")
    allocation_report = read_json(INPUT / "allocation_report.json")
    manifest = read_json(ROOT / "ledger" / "data" / "policy-c-manifest.json")
    assert_grid_contract(master, typology, allocation)

    type_catalog = {
        str(int(type_id)): {"type_id": int(type_id), "label": group.iloc[0]["type_label"]}
        for type_id, group in typology.loc[typology["type_id"].notna()].groupby("type_id", sort=True)
    }
    frame = allocation_report["frame"]
    axis2_missing_target = typology["analysis_target"] & typology["axis2_value"].isna()
    axis2_missing_classified = axis2_missing_target & typology["type_id"].notna()
    axis2_missing_unclassified = axis2_missing_target & typology["type_id"].isna()
    counts = {
        "rows": frame["rows"],
        "in_daegu": frame["in_daegu"],
        "analysis_target": frame["analysis_target"],
        "classified_target": typology_report["axis_missing_in_target"]["all_three_valid"],
        "type_counts": typology_report["type_counts"],
        "axis2_missing_analysis_target": int(axis2_missing_target.sum()),
        "axis2_missing_classified_target": int(axis2_missing_classified.sum()),
        "axis2_missing_unclassified_target": int(axis2_missing_unclassified.sum()),
    }
    if int(typology["in_daegu"].sum()) != counts["in_daegu"]:
        raise ValueError("in_daegu count differs from allocation report")
    if int(typology["analysis_target"].sum()) != counts["analysis_target"]:
        raise ValueError("analysis_target count differs from allocation report")
    if counts["axis2_missing_analysis_target"] != (
        counts["axis2_missing_classified_target"] + counts["axis2_missing_unclassified_target"]
    ):
        raise ValueError("Axis 2 missing-count scopes do not reconcile")

    write_json("typology.json", {
        "schema_version": SCHEMA_VERSION,
        "key": "grid_cd",
        "metadata": {
            "geometry_path": "grids.geojson",
            "axis2_missing_value": None,
            "axis2_missing_note": "미관측은 0으로 대체하지 않고 null과 axis2_undefined_reason으로 전달한다.",
        },
        "records": records(typology, TYPOLOGY_FIELDS),
    })
    write_json("metrics.json", {
        "schema_version": SCHEMA_VERSION,
        "key": "grid_cd",
        "metadata": {
            "crs": "EPSG:5179",
            "center_coordinates": "격자 중심점 좌표; geometry는 grids.geojson에만 있다.",
            "geometry_path": "grids.geojson",
            "units": {"population": "명", "businesses": "개", "employees": "명", "stores": "개", "permit_age": "년"},
        },
        "records": records(master, METRIC_FIELDS),
    })
    write_json("allocation.json", {
        "schema_version": SCHEMA_VERSION,
        "key": "grid_cd",
        "metadata": {
            "rates": "rate_a/rate_b/rate_c는 기본 충전 10% 할인을 포함한 총율이 아니라 추가 캐시백 비율(decimal fraction)이다.",
            "pay_amount": "pay_amount_krw는 결제 실적이 아닌 정책 시나리오용 대리지표다.",
            "budgets": "budget_*_krw는 원(₩) 단위다.",
            "outside_daegu": "대구 외 격자의 정책 필드는 원본과 같이 null이다.",
            "policies": allocation_report["policies"],
        },
        "records": records(allocation, ALLOCATION_FIELDS),
    })
    write_json("meta.json", {
        "schema_version": SCHEMA_VERSION,
        "title": "대구로페이 상권 유형화·정책 시나리오 정적 데이터",
        "paths": {
            "grids": "grids.geojson", "typology": "typology.json", "metrics": "metrics.json", "allocation": "allocation.json",
        },
        "counts": counts,
        "axis_definitions": {
            "axis1": "emp_2024 / pop_2024",
            "axis2": "(permit_open_3y - permit_closed_3y) / store_cnt_food",
            "axis3": "store_cnt / (pop_2024 + emp_2024)",
            "axis4": "격자 내 개별공시지가 필지 중앙값(원/㎡)",
            "thresholds": typology_report["thresholds"],
        },
        "axis2_missing_handling": allocation_report["c_axis2_unobserved_handling"],
        "types": type_catalog,
        "tier_definition": allocation_report["tier_rule"],
        "policy": {
            "budget": allocation_report["budget"],
            "rates": allocation_report["rates_pp"],
            "descriptions": allocation_report["policies"],
            "metrics": allocation_report["policy_metrics"],
            "c_allocation": allocation_report["c_allocation"],
            "c_allocation_stages": allocation_report["c_allocation_stages"],
        },
        "vulnerable": allocation_report["vulnerable_definition"],
        "overlap": allocation_report["overlap"],
        "sensitivity": allocation_report["sensitivity"],
        "data_as_of": {
            "sgis": "2018-2024",
            "commercial_store_information": "2026-06-30",
            "restaurant_permits": "2026-09-07",
            "official_land_price": "2026-01-01",
        },
        "limitations": [
            "pay_weight와 pay_amount_krw는 실제 결제액이 아니라 대리지표이며, 상가정보의 키워드 기반 가맹 제외 근사가 포함된다.",
            "발행액을 결제액으로 놓은 90억원 시나리오는 실제 대구시 예산 또는 집행액이 아니다.",
            "캐시백의 사후 효과는 이 정적 데이터에 포함되지 않는다.",
            "Axis 2 미관측은 analysis_target 전체 833격자에서는 84개이며, type_id가 있는 유형 확정 target 828격자에서는 82개다. 나머지 2개는 유형 미확정 target이다.",
            "임계값 민감도는 sensitivity에 있는 시나리오만 의미하며, 기준값의 정답성을 보장하지 않는다.",
            "군위군 인구감소지역 지정 여부는 별도 확인이 필요하다.",
            "원장은 매니페스트 루트·증명만 검증하며, 원천 데이터의 사실성 자체를 보증하지 않는다.",
        ],
        "ledger_manifest": {
            "policy_version_id": manifest["policy_version_id"],
            "merkle_root": manifest["merkle_root"],
            "manifest_hash": manifest["manifest_hash"],
            "leaf_count": manifest["leaf_count"],
            "rate_distribution_bps": manifest["rate_distribution_bps"],
            "total_budget_won": manifest["total_budget_won"],
            "unallocated_reserve_won": manifest["unallocated_reserve_won"],
        },
        "fastapi": {"base_url": "클라이언트 환경설정으로 주입; 정적 JSON은 API 주소에 의존하지 않는다."},
    })


if __name__ == "__main__":
    main()
