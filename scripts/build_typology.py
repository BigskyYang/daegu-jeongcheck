"""
대구로페이 상권 우선순위 배분 시스템 — 격자 유형화 (1단계 분류 + 2단계 정렬)
===========================================================================

기반: `data_processed/master.parquet` (읽기 전용) + 개별공시지가 SHP + 상가정보 zip.
산출: `data_processed/typology.parquet` · `data_processed/typology_report.json`

구조 (docs/TYPOLOGY.md)
  analysis_target = in_daegu & store_cnt >= 10        → 833격자
  1단계 분류: Axis 1 · 3 · 4 를 각각 2분할 → 8유형
  2단계 정렬: Axis 2 (최근 3년 개폐업 동태) → 유형 내 순위. 분류에 쓰지 않는다.

축 정의
  Axis 1 (수요 구조)   = emp_2024 / pop_2024
  Axis 3 (경쟁 압력)   = store_cnt / (pop_2024 + emp_2024)
  Axis 4 (고정비 부담) = 격자 내 개별공시지가 필지의 **중앙값** (원/㎡, 2026-01-01 기준)
  Axis 2 (정렬)        = (permit_open_3y − permit_closed_3y) / store_cnt_food

절대 원칙
  - master.parquet 을 수정하지 않는다. 원본 data/ 는 읽기 전용.
  - 결측을 0으로 대체하지 않는다. 분모가 NaN·0 이면 결과는 NaN (inf 금지).
  - 스코어·가중합·캐시백 배분을 만들지 않는다.
  - analysis_target=False 격자를 삭제하지 않는다 (경계·스필오버 분석용).

실행: PYTHONIOENCODING=utf-8 python scripts/build_typology.py
"""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_master import (  # noqa: E402
    GRIDS_GEOJSON, GRID_CRS, SANGGA_ZIP, load_sangga,
)

# --------------------------------------------------------------------------- #
# 임계값 — 팀원이 여기만 바꿔도 파이프라인 전체가 그대로 돈다.
# --------------------------------------------------------------------------- #
# 채택: (a) 중앙값 분할. analysis_target 중 **세 축 모두 유효한 828격자** 기준.
# 근거 전문은 docs/TYPOLOGY.md §4. 요약:
#   - 8유형이 모두 30격자 이상 확보되는 유일한 후보 (최소셀 57).
#     자연 단절점(Otsu)·정책 기준은 전부 30 미만 유형을 만든다.
#   - 세 축 어디에도 유효한 자연 단절점(히스토그램의 골)이 없다.
#   - 상대 순위 분할이라 SGIS 가산 노이즈(±7/±4)에 절대 임계보다 덜 민감하다.
# THRESHOLD_MODE 를 "median" 이외로 두면 THRESHOLDS 의 고정값을 그대로 쓴다.
THRESHOLD_MODE = "median"          # "median" = 아래 값을 실행 시 재계산하여 덮어씀
THRESHOLDS: dict[str, float] = {
    "axis1": 0.361344,             # emp/pop        — 종사자가 거주인구의 36.1%
    "axis3": 0.0329291,            # store/(pop+emp) — 활동인구 30.4명당 점포 1개
    "axis4": 1_055_500.0,          # 원/㎡          — 격자 대표 공시지가
}

# 축 방향: True = 값이 클수록 "高". 세 축 모두 값이 클수록 高.
AXIS_HIGH_IS_LARGE = {"axis1": True, "axis3": True, "axis4": True}

# 유형 라벨 — (axis1_high, axis3_high, axis4_high) → (type_id, 라벨, 한 문장 정의)
TYPE_LABELS: dict[tuple[bool, bool, bool], tuple[int, str, str]] = {
    (False, False, False): (1, "주거 배후 저비용 안정형",
        "거주인구가 수요 기반이고, 활동인구 대비 점포가 적으며, 지가 부담이 낮은 격자"),
    (False, False, True): (2, "주거 배후 고지가 여유형",
        "거주인구가 수요 기반이고 활동인구 대비 점포는 적으나 지가가 높은 격자 — 아파트 대단지 배후"),
    (False, True, False): (3, "생활 골목 과밀형",
        "거주인구 기반에 점포가 과밀하지만 지가 부담은 낮은 격자 — 전형적 동네 골목상권"),
    (False, True, True): (4, "주거 상업 과밀 고비용형",
        "거주인구 기반인데 점포도 과밀하고 지가도 높아, 경쟁과 고정비가 동시에 압박하는 격자"),
    (True, False, False): (5, "산업 배후 저비용형",
        "종사자가 수요 기반이고 점포가 적으며 지가도 낮은 격자 — 공단·물류 배후"),
    (True, False, True): (6, "업무지구 저밀형",
        "종사자 기반이고 지가는 높으나 점포가 아직 적은 격자 — 업무 기능 우위"),
    (True, True, False): (7, "외곽 소규모 결절형",
        "거주·종사자 모두 적은 외곽 격자인데 그 소수 활동인구 대비로는 점포가 몰려 있고 "
        "지가는 낮은 격자 — 읍·면 중심지나 산업단지 입구의 소규모 결절"),
    (True, True, True): (8, "도심 핵심 상권형",
        "종사자 기반·점포 과밀·고지가가 모두 겹치는 격자 — 도심 중심 상권"),
}

LAND_SHP = ROOT / "data" / "대구_개별공시지가공간정보" / "AL_D150_27_20260526.shp"
LAND_CRS = "EPSG:5186"
LAND_PRICE_COL = "A9"        # 개별공시지가 원/㎡ (A7=기준연도 2026, A8=기준월 01)
LAND_BASE_YEAR = "2026-01-01"
DONG_SHP = (ROOT / "data" / "국가데이터처_SGIS 행정구역 통계 및 경계_1KM_20250630"
            / "국가데이터처_SGIS 행정구역 통계 및 경계" / "2. 경계"
            / "3. 2025년 2분기 기준 행정동 경계" / "bnd_dong_00_2025_2Q.shp")

MASTER = ROOT / "data_processed" / "master.parquet"
OUT_PARQUET = ROOT / "data_processed" / "typology.parquet"
OUT_REPORT = ROOT / "data_processed" / "typology_report.json"

STORE_MIN = 10               # analysis_target 하한 (확정 설계)


# --------------------------------------------------------------------------- #
# Axis 4 재료 — 개별공시지가 필지 → 격자 대표값
# --------------------------------------------------------------------------- #
def build_land_by_grid(grids: gpd.GeoDataFrame, batch: int = 100_000,
                       verbose: bool = True) -> tuple[pd.DataFrame, dict]:
    """
    필지 폴리곤의 **대표점**으로 격자를 배정한다 (필지 « 500m 격자이므로 분할 없음).
    가격(A9) 결측 필지는 대표값 계산에서 **제외**한다 — 0으로 채우지 않는다.
    반환: index=grid_cd, [land_parcel_cnt, land_priced_cnt, land_median, land_mean, land_wmean]
    """
    n_total = pyogrio.read_info(LAND_SHP)["features"]
    frame = grids[["grid_cd", "geometry"]]
    parts, n_read, n_nogeom = [], 0, 0
    for off in range(0, n_total, batch):
        gdf = pyogrio.read_dataframe(LAND_SHP, columns=[LAND_PRICE_COL],
                                     skip_features=off, max_features=batch)
        gdf = gpd.GeoDataFrame(gdf, geometry="geometry", crs=LAND_CRS)
        n_read += len(gdf)
        ok = gdf.geometry.notna() & ~gdf.geometry.is_empty
        n_nogeom += int((~ok).sum())
        gdf = gdf.loc[ok]
        pts = gpd.GeoDataFrame(
            {"price": pd.to_numeric(gdf[LAND_PRICE_COL], errors="coerce").to_numpy(),
             # 면적은 원 CRS(5186, 미터)에서 계산 — 재투영 왜곡 회피
             "area_m2": gdf.geometry.area.to_numpy()},
            geometry=gdf.geometry.representative_point().to_crs(GRID_CRS), crs=GRID_CRS)
        j = gpd.sjoin(pts, frame, how="inner", predicate="within")
        parts.append(pd.DataFrame({"grid_cd": j["grid_cd"].to_numpy(),
                                   "price": j["price"].to_numpy(),
                                   "area_m2": j["area_m2"].to_numpy()}))
        if verbose:
            print(f"  land batch {off:>7,}: read {len(gdf):,} joined {len(j):,}", flush=True)

    par = pd.concat(parts, ignore_index=True)
    pr = par[par["price"].notna()]
    g = pr.groupby("grid_cd")
    land = pd.DataFrame({
        "land_parcel_cnt": par.groupby("grid_cd").size(),
        "land_priced_cnt": g.size(),
        "land_median": g["price"].median(),
        "land_mean": g["price"].mean(),
        "_area_sum": g["area_m2"].sum(),
    })
    land["land_wmean"] = (pr.assign(pa=pr["price"] * pr["area_m2"])
                          .groupby("grid_cd")["pa"].sum() / land["_area_sum"])
    land = land.drop(columns=["_area_sum"]).reindex(grids["grid_cd"]).rename_axis("grid_cd")
    land["land_parcel_cnt"] = land["land_parcel_cnt"].fillna(0).astype("int64")
    land["land_priced_cnt"] = land["land_priced_cnt"].fillna(0).astype("int64")

    meta = {
        "shp_features": int(n_total), "read": int(n_read), "geometry_missing": int(n_nogeom),
        "joined_to_frame": int(len(par)),
        "outside_frame": int(n_read - n_nogeom - len(par)),
        "price_missing_in_joined": int(par["price"].isna().sum()),
        "price_missing_rate": round(float(par["price"].isna().mean()), 6),
        "grids_with_zero_parcel": int((land["land_parcel_cnt"] == 0).sum()),
        "grids_with_zero_priced": int((land["land_priced_cnt"] == 0).sum()),
        "base_date": LAND_BASE_YEAR,
        "representative_value": "land_median (docs/TYPOLOGY.md §5)",
    }
    return land, meta


def build_store_food(grids: gpd.GeoDataFrame) -> pd.Series:
    """Axis 2 분모 — 상가정보 '음식' 대분류 점포 수 (가맹제외 필터 적용본)."""
    sg = load_sangga(SANGGA_ZIP).to_crs(GRID_CRS)
    j = gpd.sjoin(sg, grids[["grid_cd", "geometry"]], how="inner", predicate="within")
    s = (j[(~j["excluded"]) & (j["상권업종대분류명"] == "음식")]
         .groupby("grid_cd").size().rename("store_cnt_food"))
    return s.reindex(grids["grid_cd"]).fillna(0).astype("int64")


def attach_dong(df: pd.DataFrame) -> pd.Series:
    """격자 중심점 → 행정동명. SHP 부재 시 전부 NA (호출부에서 '행정동 미확인' 처리)."""
    if not DONG_SHP.exists():
        print(f"[dong] WARNING: {DONG_SHP} 없음 — 행정동 미확인 처리", file=sys.stderr)
        return pd.Series(pd.NA, index=df.index, dtype="string")
    dong = gpd.read_file(DONG_SHP).to_crs(GRID_CRS)
    pts = gpd.GeoDataFrame(
        {"grid_cd": df["grid_cd"].to_numpy()},
        geometry=gpd.points_from_xy(df["center_x_5179"], df["center_y_5179"]),
        crs=GRID_CRS)
    j = gpd.sjoin(pts, dong[["ADM_NM", "geometry"]], how="left", predicate="within")
    j = j.drop_duplicates(subset="grid_cd")
    return (j.set_index("grid_cd")["ADM_NM"].reindex(df["grid_cd"])
            .astype("string").to_numpy())


# --------------------------------------------------------------------------- #
# 축 변수
# --------------------------------------------------------------------------- #
def build_axis_values(d: pd.DataFrame) -> pd.DataFrame:
    """
    분모 규칙 (전부 NaN 유지, 0 대체·inf 금지):
      axis1 : pop_2024 가 NaN 또는 0  → NaN
      axis3 : pop_2024 · emp_2024 중 **하나라도** NaN 이면 합도 NaN → NaN. 합 0 → NaN
      axis4 : 격자 내 가격 보유 필지 0개 → NaN
      axis2 : 최근 3년 개·폐업 합이 0 이거나 store_cnt_food = 0 → NaN ("동태 미관측")
    """
    pop = pd.to_numeric(d["pop_2024"], errors="coerce")
    emp = pd.to_numeric(d["emp_2024"], errors="coerce")
    stc = pd.to_numeric(d["store_cnt"], errors="coerce")
    o3 = pd.to_numeric(d["permit_open_3y"], errors="coerce")
    c3 = pd.to_numeric(d["permit_closed_3y"], errors="coerce")
    food = pd.to_numeric(d["store_cnt_food"], errors="coerce")

    d = d.copy()
    d["axis1_value"] = emp / pop.where(pop > 0)
    den3 = pop + emp                      # 한쪽 NaN → 합 NaN (fillna 하지 않는다)
    d["axis3_value"] = stc / den3.where(den3 > 0)
    d["axis4_value"] = pd.to_numeric(d["land_median"], errors="coerce")

    churn = o3 + c3
    d["axis2_value"] = ((o3 - c3) / food.where(food > 0)).where(churn > 0)
    d["axis2_undefined_reason"] = pd.Series(pd.NA, index=d.index, dtype="string")
    d.loc[churn == 0, "axis2_undefined_reason"] = "최근3년 개폐업 0건"
    d.loc[(churn > 0) & (food == 0), "axis2_undefined_reason"] = "음식 점포 0"
    return d


def resolve_thresholds(d: pd.DataFrame, target: pd.Series) -> dict:
    """THRESHOLD_MODE='median' 이면 세 축 모두 유효한 타깃 격자의 중앙값으로 재계산."""
    if THRESHOLD_MODE != "median":
        return dict(THRESHOLDS)
    tri = target & d[["axis1_value", "axis3_value", "axis4_value"]].notna().all(axis=1)
    return {k: float(pd.to_numeric(d.loc[tri, f"{k}_value"], errors="coerce").median())
            for k in ("axis1", "axis3", "axis4")}


def classify(d: pd.DataFrame, thr: dict, target: pd.Series) -> pd.DataFrame:
    """
    분류는 **analysis_target 격자에만** 부여한다 — 임계값이 타깃 집합의 중앙값이고,
    유형은 타깃 집합 내 상대 위치이기 때문이다. 비타깃 격자는 축 값만 남기고
    class/type 은 NA (경계·스필오버 분석은 축 값으로 한다).
    """
    d = d.copy()
    tri = (target & d[["axis1_value", "axis3_value", "axis4_value"]].notna().all(axis=1)
           ).fillna(False).to_numpy(dtype=bool)
    highs = {}
    for k in ("axis1", "axis3", "axis4"):
        v = pd.to_numeric(d[f"{k}_value"], errors="coerce")
        hi = (v >= thr[k]) if AXIS_HIGH_IS_LARGE[k] else (v <= thr[k])
        hi = hi.fillna(False).to_numpy(dtype=bool)
        highs[k] = hi
        d[f"{k}_class"] = pd.array(
            np.where(tri, np.where(hi, "高", "低"), None), dtype="string")

    tid = np.full(len(d), -1, dtype="int64")
    lab = np.empty(len(d), dtype=object)
    for key, (t, l, _) in TYPE_LABELS.items():
        msk = (tri & (highs["axis1"] == key[0]) & (highs["axis3"] == key[1])
               & (highs["axis4"] == key[2]))
        tid[msk] = t
        lab[msk] = l
    d["type_id"] = pd.array(np.where(tid > 0, tid, np.nan), dtype="Int64")
    d["type_label"] = pd.array(lab, dtype="string")
    return d


def rank_within_type(d: pd.DataFrame) -> pd.Series:
    """
    유형 내 Axis 2 순위. 값이 클수록(순증률 높을수록) 1위. 동점은 최소순위(min).
    axis2_value 가 NaN 인 격자(동태 미관측)는 **순위 NA** — 0 으로 두지 않는다.
    """
    r = (d.groupby("type_id", dropna=True)["axis2_value"]
         .rank(ascending=False, method="min", na_option="keep"))
    return pd.array(np.where(r.notna(), r.fillna(0), np.nan), dtype="Int64")


# --------------------------------------------------------------------------- #
def main() -> None:
    report: dict = {}
    print("[frame] grids.geojson")
    grids = gpd.read_file(GRIDS_GEOJSON).to_crs(GRID_CRS)
    grids["grid_cd"] = grids["grid_cd"].astype(str)

    print("[master] master.parquet (읽기 전용)")
    m = pd.read_parquet(MASTER)
    m["grid_cd"] = m["grid_cd"].astype(str)

    print("[axis4] 개별공시지가 → 격자 대표값")
    land, land_meta = build_land_by_grid(grids)
    report["land"] = land_meta

    print("[axis2] 상가정보 음식 대분류 점포 수")
    food = build_store_food(grids)

    d = (m.merge(land.reset_index(), on="grid_cd", how="left")
           .merge(food.rename("store_cnt_food").reset_index(), on="grid_cd", how="left"))
    d["store_cnt_food"] = d["store_cnt_food"].fillna(0).astype("int64")

    d["analysis_target"] = (d["in_daegu"] == True) & (d["store_cnt"] >= STORE_MIN)  # noqa: E712
    target = d["analysis_target"]
    report["analysis_target"] = {
        "rule": f"in_daegu == True & store_cnt >= {STORE_MIN}",
        "n_true": int(target.sum()), "n_false": int((~target).sum()),
        "n_rows": int(len(d)),
    }

    d = build_axis_values(d)
    thr = resolve_thresholds(d, target)
    report["thresholds"] = {"mode": THRESHOLD_MODE, "values": thr}
    print(f"[thresholds] {thr}")

    d = classify(d, thr, target)
    d["axis2_rank_in_type"] = rank_within_type(d)
    d["adm_dong"] = attach_dong(d)

    # ---- 검증 수치 -------------------------------------------------------- #
    at = d[target]
    tri = at[["axis1_value", "axis3_value", "axis4_value"]].notna().all(axis=1)
    report["axis_missing_in_target"] = {
        c: int(at[c].isna().sum())
        for c in ["axis1_value", "axis3_value", "axis4_value", "axis2_value"]
    }
    report["axis_missing_in_target"]["all_three_valid"] = int(tri.sum())
    report["type_counts"] = {
        str(k): int(v) for k, v in at["type_id"].value_counts().sort_index().items()
    }
    report["types_under_30"] = [
        int(k) for k, v in at["type_id"].value_counts().items() if v < 30
    ]

    def spear(a, b):
        a = pd.to_numeric(a, errors="coerce"); b = pd.to_numeric(b, errors="coerce")
        msk = a.notna() & b.notna()
        return round(float(np.corrcoef(a[msk].rank(), b[msk].rank())[0, 1]), 4)
    report["spearman"] = {
        "axis1_axis3": spear(at["axis1_value"], at["axis3_value"]),
        "axis1_axis4": spear(at["axis1_value"], at["axis4_value"]),
        "axis3_axis4": spear(at["axis3_value"], at["axis4_value"]),
    }
    flags = None
    for k in ("axis1", "axis3", "axis4"):
        v = pd.to_numeric(at[f"{k}_value"], errors="coerce")
        f = (v > thr[k] * 0.9) & (v <= thr[k] * 1.1)
        report.setdefault("stability_pm10", {})[k] = round(float(f[tri].mean()), 4)
        flags = f if flags is None else (flags | f)
    report["stability_pm10"]["any_axis"] = round(float(flags[tri].mean()), 4)
    report["axis2_undefined_by_type"] = {
        str(int(t)): int(g["axis2_value"].isna().sum())
        for t, g in at.dropna(subset=["type_id"]).groupby("type_id")
    }

    # ---- 저장 ------------------------------------------------------------- #
    cols = ["grid_cd", "in_daegu", "analysis_target",
            "axis1_value", "axis1_class", "axis3_value", "axis3_class",
            "axis4_value", "axis4_class", "type_id", "type_label",
            "axis2_value", "axis2_rank_in_type", "axis2_undefined_reason",
            # 재현·검증용 원자료 (파생 스코어 아님)
            "pop_2024", "emp_2024", "store_cnt", "store_cnt_food",
            "permit_open_3y", "permit_closed_3y",
            "land_parcel_cnt", "land_priced_cnt", "land_mean", "land_wmean",
            "adm_dong", "center_x_5179", "center_y_5179"]
    out = d[cols].copy()
    out.to_parquet(OUT_PARQUET, index=False)
    OUT_REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\n[done] {OUT_PARQUET}  ({len(out):,} 행 × {out.shape[1]} 열)")
    print(f"[done] {OUT_REPORT}")
    print(f"[check] analysis_target = {report['analysis_target']['n_true']:,}")
    print(f"[check] 유형별 격자 수 = {report['type_counts']}")
    print(f"[check] 30 미만 유형 = {report['types_under_30']}")
    print(f"[check] Spearman = {report['spearman']}")


if __name__ == "__main__":
    main()
