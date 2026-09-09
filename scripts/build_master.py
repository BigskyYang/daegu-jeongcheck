"""
대구로페이 상권 우선순위 배분 시스템 — 격자 단위 마스터 테이블 빌더
===================================================================

기반 단위: SGIS 500m 격자. 마스터 1행 = grids.geojson 격자 1셀.

두 단계로 분리한다.
  (a) build_sgis_wide()  : 격자통계500M 2018~2024 LONG(4블록) → 격자 단위 WIDE
  (b) build_master()     : grids.geojson 격자 목록(왼쪽 기준) 에
                           (a) 결과와 [점 데이터(존재하는 경우)] 를 왼쪽 조인

점 데이터(상가정보 · 일반음식점 인허가) 파일이 아직 data/ 에 없다.
그래서 (b)는 POINT_SOURCES 에 등록된 소스만 조인하며, 파일이 없으면
해당 조인을 건너뛰고 경고만 남기고 계속 진행한다.
→ 점 데이터 파일이 도착하면 POINT_SOURCES 에 한 줄 추가하고 재실행하면
  master 에 컬럼이 붙는다 (전체 재작성 불필요).

절대 원칙
  - SGIS 결측(WIDE 피벗 시 항목 행 부재)은 NaN 으로 유지한다. 0으로 채우지 않는다.
  - 파생 지표(비율·밀도·증감률) 를 만들지 않는다. 원자료만 담는다.
  - analysis_target · 유형화 · 임계값 · 스코어 컬럼을 만들지 않는다.
  - master.parquet 은 항상 grids.geojson 격자 목록을 왼쪽 기준으로 재생성한다.
  - 하드코딩된 최종 컬럼 목록을 두지 않는다. 존재하는 소스에 따라 동적으로 붙인다.

실행:  python scripts/build_master.py
산출:  data_processed/master.parquet
       data_processed/build_master_report.json   (검증 수치)
"""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import Point

# --------------------------------------------------------------------------- #
# 설정
# --------------------------------------------------------------------------- #
ROOT = Path(__file__).resolve().parents[1]

GRIDS_GEOJSON = ROOT / "web" / "public" / "data" / "grids.geojson"
STAT_DIR = ROOT / "data" / "격자통계500M(18-24)_인구_사업체_종사자"
BOUNDARY_SHP = {
    "라마": ROOT / "data" / "격자경계(25)_라마" / "grid_라마_500M.shp",
    "라바": ROOT / "data" / "격자경계(25)_라바" / "grid_라바_500M.shp",
    "마마": ROOT / "data" / "격자경계(25)_마마" / "grid_마마_500M.shp",
    "마바": ROOT / "data" / "격자경계(25)_마바" / "grid_마바_500M.shp",
}
OUT_DIR = ROOT / "data_processed"
OUT_PARQUET = OUT_DIR / "master.parquet"
OUT_REPORT = OUT_DIR / "build_master_report.json"

GRID_CRS = "EPSG:5179"          # 격자·격자통계 공식 좌표계
BLOCKS = ["라마", "라바", "마마", "마바"]
YEARS = [2018, 2019, 2020, 2021, 2022, 2023, 2024]   # 9023년_* 8개는 제외 (C-1 확정)
CATEGORIES = ["인구", "사업체", "종사자"]

# 500m CSV item_identifier → 마스터 컬럼 접두어. 총계 항목만 사용한다.
ITEM_MAP = {
    "to_in_001": "pop",   # 총인구
    "to_fa_010": "biz",   # 총사업체수
    "to_em_020": "emp",   # 총종사자수
}

# --------------------------------------------------------------------------- #
# 점 데이터 소스 — 원본 경로 · 기준일 · 가맹제외 필터
# --------------------------------------------------------------------------- #
SANGGA_ZIP = ROOT / "data" / "소상공인시장진흥공단_상가(상권)정보_20260630.zip"
SANGGA_ENTRY = "소상공인시장진흥공단_상가(상권)정보_대구_202606.csv"
PERMIT_CSV = ROOT / "data" / "식품_일반음식점_대구광역시.csv"

# 데이터 기준일 (docs/AXIS2_SOURCE.md §1 참조)
SANGGA_REF_DATE = pd.Timestamp("2026-06-30")   # zip 파일명 / 엔트리 파일명 202606
PERMIT_REF_DATE = pd.Timestamp("2026-09-07")   # 인허가 CSV `데이터갱신시점` 최대값

# 대구로페이 가맹 제외 업종 **근사** 필터.
# 상가정보 `상권업종소분류명` 에 아래 키워드가 포함되면 제외한다.
# 공식 가맹 제외 목록이 data/ 에 없어 키워드 근사이며, 근거·건수는
# docs/MASTER_TABLE.md §3 에 전부 기록한다. 원본(store_cnt_raw)도 함께 남긴다.
SANGGA_EXCLUDE_KEYWORDS = ["유흥", "무도", "복권", "카지노", "마사지", "안마"]


def load_sangga(path: Path) -> gpd.GeoDataFrame:
    """소상공인 상가(상권)정보 대구 CSV(zip 내부) → 점 GeoDataFrame (EPSG:4326)."""
    with zipfile.ZipFile(path) as z:
        entry = None
        for info in z.infolist():
            try:
                name = info.filename.encode("cp437").decode("cp949")
            except Exception:
                name = info.filename
            if name == SANGGA_ENTRY:
                entry = info.filename
        if entry is None:
            raise FileNotFoundError(f"{path} 안에 {SANGGA_ENTRY} 없음")
        with z.open(entry) as f:
            df = pd.read_csv(f, encoding="utf-8-sig", dtype=str,
                             keep_default_na=False, na_values=[""])

    lon = pd.to_numeric(df["경도"], errors="coerce")
    lat = pd.to_numeric(df["위도"], errors="coerce")
    keep = lon.notna() & lat.notna()
    if int((~keep).sum()):
        print(f"[point] sangga: 좌표 결측 {int((~keep).sum()):,}건 제외 "
              f"(전체 {len(df):,})", file=sys.stderr)
    df = df.loc[keep].copy()

    sub = df["상권업종소분류명"].fillna("")
    df["excluded"] = sub.apply(
        lambda s: any(k in s for k in SANGGA_EXCLUDE_KEYWORDS)
    )
    return gpd.GeoDataFrame(
        df[["상가업소번호", "상권업종대분류명", "상권업종소분류명", "excluded"]],
        geometry=gpd.points_from_xy(lon[keep], lat[keep]),
        crs="EPSG:4326",
    )


def agg_sangga(joined: gpd.GeoDataFrame) -> pd.DataFrame:
    """격자별 점포 수. store_cnt = 가맹제외 필터 적용 / store_cnt_raw = 미적용."""
    g = joined.groupby("grid_cd")
    return pd.DataFrame({
        "store_cnt": g.apply(lambda d: int((~d["excluded"]).sum()), include_groups=False),
        "store_cnt_raw": g.size(),
    })


def load_permit(path: Path) -> gpd.GeoDataFrame:
    """식품 일반음식점 인허가 CSV → 점 GeoDataFrame (EPSG:5174, C-7 계열)."""
    df = pd.read_csv(path, encoding="cp949", dtype=str,
                     keep_default_na=False, na_values=[""])
    x = pd.to_numeric(df["좌표정보(X)"].str.strip(), errors="coerce")
    y = pd.to_numeric(df["좌표정보(Y)"].str.strip(), errors="coerce")
    keep = x.notna() & y.notna()
    if int((~keep).sum()):
        print(f"[point] permit: 좌표 결측 {int((~keep).sum()):,}건 제외 "
              f"(전체 {len(df):,})", file=sys.stderr)
    df = df.loc[keep].copy()

    df["lic_date"] = pd.to_datetime(df["인허가일자"], errors="coerce", format="%Y-%m-%d")
    df["cls_date"] = pd.to_datetime(df["폐업일자"], errors="coerce", format="%Y-%m-%d")
    df["is_open"] = df["영업상태명"].eq("영업/정상")
    df["is_closed"] = df["영업상태명"].eq("폐업")
    return gpd.GeoDataFrame(
        df[["관리번호", "영업상태명", "lic_date", "cls_date", "is_open", "is_closed"]],
        geometry=gpd.points_from_xy(x[keep], y[keep]),
        crs="EPSG:5174",
    )


def agg_permit(joined: gpd.GeoDataFrame) -> pd.DataFrame:
    """
    격자별 인허가 원자료 집계 (조합·비율 없음).
      permit_open_cnt / permit_closed_cnt      : 전체 기간
      permit_open_1y / 3y                      : 인허가일자 기준 최근 1·3년 개업
      permit_closed_1y / 3y                    : 폐업일자 기준 최근 1·3년 폐업
      permit_age_median / p25 / p75            : 영업중 업소의 업력(년)
    개업 수는 현재 상태와 무관하게 인허가일자만으로 센다(그 해 개업한 사실은
    이후 폐업 여부와 별개). 업력은 영업중 & 인허가일자 유효 건만 사용.
    """
    ref = PERMIT_REF_DATE
    d = joined.copy()
    d["open_1y"] = d["lic_date"].gt(ref - pd.DateOffset(years=1)) & d["lic_date"].le(ref)
    d["open_3y"] = d["lic_date"].gt(ref - pd.DateOffset(years=3)) & d["lic_date"].le(ref)
    d["closed_1y"] = d["cls_date"].gt(ref - pd.DateOffset(years=1)) & d["cls_date"].le(ref)
    d["closed_3y"] = d["cls_date"].gt(ref - pd.DateOffset(years=3)) & d["cls_date"].le(ref)

    counts = d.groupby("grid_cd")[
        ["is_open", "is_closed", "open_1y", "open_3y", "closed_1y", "closed_3y"]
    ].sum()
    counts.columns = ["permit_open_cnt", "permit_closed_cnt", "permit_open_1y",
                      "permit_open_3y", "permit_closed_1y", "permit_closed_3y"]

    age = d.loc[d["is_open"] & d["lic_date"].notna()].copy()
    age["age_years"] = (ref - age["lic_date"]).dt.days / 365.25
    q = age.groupby("grid_cd")["age_years"].quantile([0.25, 0.5, 0.75]).unstack()
    q.columns = ["permit_age_p25", "permit_age_median", "permit_age_p75"]

    return counts.join(q, how="outer")[
        ["permit_open_cnt", "permit_closed_cnt", "permit_open_1y", "permit_closed_1y",
         "permit_open_3y", "permit_closed_3y",
         "permit_age_median", "permit_age_p25", "permit_age_p75"]
    ]


# 점 데이터 소스 레지스트리. 파일이 도착하면 여기에 dict 한 개를 추가한다.
#   name        : 마스터 컬럼 접두어로 쓰이지 않고, 아래 columns 를 그대로 씀
#   path        : CSV/SHP 경로 (Path)
#   loader      : (path) -> GeoDataFrame(점, any CRS 선언) 반환 함수
#   agg         : (grid_cd 로 sjoin 된 GeoDataFrame) -> DataFrame(index=grid_cd, 집계 컬럼들)
#   zero_fill   : 조인 결과 없는 격자에 0 을 채울 컬럼 목록.
#                 여기 없는 컬럼은 NaN 으로 남긴다(카운트가 아닌 분위수 등).
# build_master() 는 등록된 각 소스에 대해 좌표계 포함률 검증 → sjoin → agg → 왼쪽 조인.
POINT_SOURCES: list[dict] = [
    {
        "name": "sangga",
        "path": SANGGA_ZIP,
        "declared_crs": "EPSG:4326",
        "loader": load_sangga,
        "agg": agg_sangga,
        "zero_fill": ["store_cnt", "store_cnt_raw"],
    },
    {
        "name": "permit",
        "path": PERMIT_CSV,
        "declared_crs": "EPSG:5174",
        "loader": load_permit,
        "agg": agg_permit,
        "zero_fill": ["permit_open_cnt", "permit_closed_cnt",
                      "permit_open_1y", "permit_closed_1y",
                      "permit_open_3y", "permit_closed_3y"],
    },
]


# --------------------------------------------------------------------------- #
# (a) SGIS 7개년 LONG → WIDE
# --------------------------------------------------------------------------- #
def _read_stat_csv(path: Path) -> pd.DataFrame:
    """격자통계500M CSV 1개를 읽는다. 헤더 없음, cp949, 4필드."""
    df = pd.read_csv(
        path,
        header=None,
        names=["base_year", "grid_cd", "item", "value"],
        dtype={"base_year": "int64", "grid_cd": "string", "item": "string"},
        encoding="cp949",
    )
    # value 는 음이 아닌 정수 (문서·실측). nullable 정수로 유지.
    df["value"] = pd.array(df["value"], dtype="Int64")
    return df


def build_sgis_wide(verbose: bool = True) -> tuple[pd.DataFrame, dict]:
    """
    2018~2024 × {인구, 사업체, 종사자} × 4블록 CSV 를 격자 단위 WIDE 로 병합.

    반환:
      wide   : index=grid_cd, 컬럼 = {pop,biz,emp}_{YYYY} (Int64, 결측=NA)
      meta   : 검증 수치 dict
    """
    # (item, year) -> Series(index=grid_cd, value)
    panels: dict[str, pd.Series] = {}
    # 연도별 등장 격자 집합 (범주별)
    year_grids: dict[str, dict[int, int]] = {c: {} for c in CATEGORIES}
    raw_rows: dict[tuple[int, str], int] = {}

    for year in YEARS:
        for cat in CATEGORIES:
            frames = []
            for blk in BLOCKS:
                path = STAT_DIR / f"{year}년_{cat}_{blk}_500M.csv"
                if not path.exists():
                    raise FileNotFoundError(f"필수 통계 CSV 없음: {path}")
                frames.append(_read_stat_csv(path))
            cat_df = pd.concat(frames, ignore_index=True)
            raw_rows[(year, cat)] = len(cat_df)

            # 이 범주 파일에서 취할 item_identifier 만 남긴다
            want = [k for k, v in ITEM_MAP.items()
                    if (v == "pop" and cat == "인구")
                    or (v == "biz" and cat == "사업체")
                    or (v == "emp" and cat == "종사자")]
            sub = cat_df[cat_df["item"].isin(want)].copy()

            # 연도별 등장 격자 수 (해당 범주의 대표 항목 기준)
            year_grids[cat][year] = sub["grid_cd"].nunique()

            for item_id in want:
                col = f"{ITEM_MAP[item_id]}_{year}"
                s = sub.loc[sub["item"] == item_id, ["grid_cd", "value"]]
                dup = s["grid_cd"].duplicated().sum()
                if dup:
                    raise ValueError(
                        f"{col}: 동일 격자 중복 행 {dup}건 — long 포맷 가정 위반"
                    )
                panels[col] = s.set_index("grid_cd")["value"]
            if verbose:
                print(f"  {year} {cat}: rows={len(cat_df):>7,}  "
                      f"grids={year_grids[cat][year]:>6,}")

    # 모든 패널을 grid_cd 기준 outer 조인 → 없는 (격자,항목) 조합은 NaN
    wide = pd.DataFrame(index=pd.Index(sorted(
        set().union(*[p.index for p in panels.values()])
    ), name="grid_cd"))
    for col, s in panels.items():
        wide[col] = s.reindex(wide.index)
    wide = wide.astype("Int64")

    # 컬럼 순서: pop_2018..pop_2024, biz_..., emp_...
    ordered = [f"{pfx}_{y}" for pfx in ("pop", "biz", "emp") for y in YEARS]
    wide = wide[[c for c in ordered if c in wide.columns]]

    meta = {
        "raw_rows_per_year_category": {f"{y}_{c}": raw_rows[(y, c)]
                                       for (y, c) in raw_rows},
        "year_grid_counts": {c: year_grids[c] for c in CATEGORIES},
        "wide_grid_total": int(len(wide)),
        "wide_columns": list(wide.columns),
        "wide_missing_rate": {c: round(float(wide[c].isna().mean()), 6)
                              for c in wide.columns},
    }
    return wide, meta


# --------------------------------------------------------------------------- #
# 격자 중심점 좌표 (EPSG:5179)
# --------------------------------------------------------------------------- #
def build_grid_centroids(grid_ids: pd.Index, verbose: bool = True) -> pd.DataFrame:
    """
    500m 경계 SHP(4블록, EPSG:5179) 에서 격자 폴리곤 중심점 좌표를 구한다.
    반환: index=grid_cd, 컬럼 center_x_5179 / center_y_5179 (float, meter)
    """
    parts = []
    for blk in BLOCKS:
        gdf = gpd.read_file(BOUNDARY_SHP[blk])
        if gdf.crs is None or gdf.crs.to_epsg() != 5179:
            raise ValueError(f"{blk} 경계 SHP CRS 이상: {gdf.crs}")
        parts.append(gdf[["GRID_CD", "geometry"]])
    bnd = pd.concat(parts, ignore_index=True)
    bnd = gpd.GeoDataFrame(bnd, geometry="geometry", crs=GRID_CRS)
    bnd = bnd.rename(columns={"GRID_CD": "grid_cd"}).set_index("grid_cd")

    missing = set(grid_ids) - set(bnd.index)
    if missing:
        raise ValueError(
            f"grids.geojson 격자 {len(missing)}개가 500m 경계 SHP 에 없음 "
            f"(예: {sorted(missing)[:5]})"
        )

    cent = bnd.geometry.centroid
    out = pd.DataFrame(
        {"center_x_5179": cent.x, "center_y_5179": cent.y},
        index=bnd.index,
    )
    if verbose:
        print(f"  centroids: {len(out):,} cells (EPSG:5179)")
    return out, bnd  # bnd 는 폴리곤 내부 검증에 재사용


# --------------------------------------------------------------------------- #
# (b) 마스터 테이블
# --------------------------------------------------------------------------- #
def build_master(verbose: bool = True) -> tuple[pd.DataFrame, dict]:
    report: dict = {}

    # 1) 왼쪽 기준 = grids.geojson 격자 목록
    grids = gpd.read_file(GRIDS_GEOJSON)
    # 점 데이터 좌표계 검증용 영역 = 프레임(대구 + 2km 버퍼) 그 자체
    frame_geom = grids.to_crs(GRID_CRS).geometry.union_all()
    grids = grids[["grid_cd", "in_daegu"]].copy()
    grids["grid_cd"] = grids["grid_cd"].astype("string")
    grids["in_daegu"] = grids["in_daegu"].astype("boolean")
    n_left = len(grids)
    n_daegu = int((grids["in_daegu"] == True).sum())  # noqa: E712
    if verbose:
        print(f"[frame] grids.geojson: {n_left:,} 셀  (in_daegu=True {n_daegu:,})")
    report["frame_grid_total"] = n_left
    report["frame_in_daegu_true"] = n_daegu

    master = grids.set_index("grid_cd").sort_index()

    # 2) 격자 중심점 좌표 (EPSG:5179)
    if verbose:
        print("[centroids]")
    cent, bnd = build_grid_centroids(master.index, verbose=verbose)
    master = master.join(cent, how="left")

    # 3) SGIS 7개년 WIDE (왼쪽 조인)
    if verbose:
        print("[sgis wide]")
    wide, wide_meta = build_sgis_wide(verbose=verbose)
    report["sgis_wide"] = wide_meta
    sgis_cols = list(wide.columns)
    master = master.join(wide, how="left")

    # SGIS 조인 커버리지 (프레임 격자 중 각 연도 값이 있는 비율)
    report["sgis_join_coverage"] = {
        c: round(float(master[c].notna().mean()), 6) for c in sgis_cols
    }

    # 4) 점 데이터 소스 (등록된 것만)
    point_cols: list[str] = []
    if not POINT_SOURCES:
        msg = ("점 데이터 소스 미등록 — 상가정보·일반음식점 인허가 파일이 아직 "
               "data/ 에 없다. 점 데이터 컬럼 없이 마스터를 생성한다. "
               "파일 도착 시 POINT_SOURCES 에 등록 후 재실행하면 컬럼이 붙는다.")
        print(f"[point] WARNING: {msg}", file=sys.stderr)
        report["point_sources"] = {"registered": 0, "warning": msg}
    else:
        report["point_sources"] = {"registered": len(POINT_SOURCES), "joined": []}
        for src in POINT_SOURCES:
            name, path = src["name"], Path(src["path"])
            if not path.exists():
                w = f"{name}: 파일 없음 ({path}) — 이 소스 조인 건너뜀"
                print(f"[point] WARNING: {w}", file=sys.stderr)
                report["point_sources"].setdefault("skipped", []).append(w)
                continue
            gdf = src["loader"](path)                      # 점 GeoDataFrame
            n_pts = len(gdf)
            gdf = _verify_and_reproject(gdf, src, frame_geom, report, name)
            joined = gpd.sjoin(
                gdf.to_crs(GRID_CRS),
                bnd.reset_index()[["grid_cd", "geometry"]],
                how="inner", predicate="within",
            )
            n_in_frame = int(joined["grid_cd"].isin(master.index).sum())
            agg = src["agg"](joined)                       # index=grid_cd
            agg = agg.reindex(master.index)                # 프레임에 없는 격자 제거
            # 점 데이터의 0 은 '진짜 0' — 조인 결과 없는 격자는 0으로 채운다.
            # 단 카운트가 아닌 컬럼(업력 분위수 등)은 NaN 으로 남긴다.
            for c in src.get("zero_fill", list(agg.columns)):
                agg[c] = agg[c].fillna(0)
            for c in src.get("zero_fill", list(agg.columns)):
                agg[c] = agg[c].astype("Int64")
            master = master.join(agg, how="left")
            point_cols.extend(list(agg.columns))
            report["point_sources"]["joined"].append(
                {"name": name, "columns": list(agg.columns),
                 "points_loaded": int(n_pts),
                 "points_in_boundary_shp": int(len(joined)),
                 "points_in_master_frame": n_in_frame,
                 "points_outside_master_frame": int(n_pts - n_in_frame)}
            )

    # 5) 컬럼 순서 정리 (동적): 식별자 → 좌표 → SGIS → 점 데이터
    lead = ["in_daegu", "center_x_5179", "center_y_5179"]
    final_cols = lead + sgis_cols + point_cols
    master = master.reset_index()[["grid_cd"] + final_cols]

    report["master_columns"] = list(master.columns)
    report["master_rows"] = int(len(master))
    report["master_missing_rate"] = {
        c: round(float(master[c].isna().mean()), 6) for c in master.columns
    }

    return master, report


def _verify_and_reproject(gdf, src, frame_geom, report, name):
    """
    선언 좌표계를 그대로 믿지 않고 대구+2km 버퍼(= grids.geojson 프레임) 포함률로
    검증한다 (>=95%). 미달이면 중단하고 후보 CRS별 포함률을 함께 보고한다.
    """
    declared = src.get("declared_crs")
    if gdf.crs is None and declared:
        gdf = gdf.set_crs(declared)
    inside = gdf.to_crs(GRID_CRS).geometry.within(frame_geom).mean()
    report.setdefault("point_crs_check", {})[name] = round(float(inside), 4)
    if inside < 0.95:
        alts = {}
        for cand in ("EPSG:5174", "EPSG:5179", "EPSG:5186", "EPSG:5187", "EPSG:4326"):
            try:
                g = gdf.set_crs(cand, allow_override=True).to_crs(GRID_CRS)
                alts[cand] = round(float(g.geometry.within(frame_geom).mean()), 4)
            except Exception as exc:                       # noqa: BLE001
                alts[cand] = f"실패: {type(exc).__name__}"
        report["point_crs_check"][f"{name}_candidates"] = alts
        raise ValueError(
            f"{name}: 선언 CRS({declared}) 대구+2km 포함률 {inside:.1%} < 95% — "
            f"후보별 포함률 {alts} · 자동 수정하지 않고 중단한다"
        )
    return gdf


# --------------------------------------------------------------------------- #
# 검증
# --------------------------------------------------------------------------- #
def validate(master: pd.DataFrame, report: dict) -> dict:
    v: dict = {}

    # (1) in_daegu=True 격자 5,974개가 master 에 모두 존재
    n_daegu = int((master["in_daegu"] == True).sum())  # noqa: E712
    v["in_daegu_true_in_master"] = n_daegu
    v["in_daegu_true_expected"] = 5974
    v["in_daegu_true_ok"] = (n_daegu == 5974)

    # (2) 연도별 격자 수 변화 여부 (SGIS 인구, WIDE 기준 = 프레임 무관 전체)
    yc = report["sgis_wide"]["year_grid_counts"]
    v["year_grid_counts"] = yc
    v["year_grid_count_changes_2018_2024"] = {
        cat: {"2018": yc[cat][2018], "2024": yc[cat][2024],
              "delta": yc[cat][2024] - yc[cat][2018],
              "changes": len(set(yc[cat].values())) > 1}
        for cat in yc
    }

    # (3) 중심점 좌표 표본 100개가 격자 폴리곤 내부인지 (EPSG:5179)
    parts = []
    for blk in BLOCKS:
        g = gpd.read_file(BOUNDARY_SHP[blk])[["GRID_CD", "geometry"]]
        parts.append(g)
    bnd = pd.concat(parts, ignore_index=True).rename(columns={"GRID_CD": "grid_cd"})
    bnd = gpd.GeoDataFrame(bnd, geometry="geometry", crs=GRID_CRS).set_index("grid_cd")

    samp = master.dropna(subset=["center_x_5179", "center_y_5179"]).sample(
        100, random_state=42
    )
    hits = 0
    for _, row in samp.iterrows():
        poly = bnd.loc[row["grid_cd"], "geometry"]
        if Point(row["center_x_5179"], row["center_y_5179"]).within(poly):
            hits += 1
    v["centroid_within_polygon_sample"] = {"n": 100, "inside": hits}
    v["centroid_within_polygon_ok"] = (hits == 100)

    return v


# --------------------------------------------------------------------------- #
# §5 후보 기준표 (상가정보 열 제외)
# --------------------------------------------------------------------------- #
def candidate_thresholds(master: pd.DataFrame) -> dict:
    """
    analysis_target **후보** 기준표. 기준을 정하지 않는다 — 비교용 수치만 만든다.
    대상: in_daegu=True 격자.

    하한 3종 × 각 하한값별로
      - 잔존 격자 수, in_daegu 대비 비율
      - 잔존 격자의 store_cnt 합계 / permit_open_cnt 합계가 대구 전체의 몇 %인지
      - 잔존 격자의 인구값(·사업체값) 고유값 개수 (동점 정도)
    """
    dg = master[master["in_daegu"] == True].copy()  # noqa: E712
    base = len(dg)
    has_store = "store_cnt" in dg.columns
    has_permit = "permit_open_cnt" in dg.columns
    tot_store = float(dg["store_cnt"].sum()) if has_store else None
    tot_permit = float(dg["permit_open_cnt"].sum()) if has_permit else None

    def row(keep: pd.DataFrame) -> dict:
        d = {
            "grids": int(len(keep)),
            "share_of_in_daegu": round(len(keep) / base, 4),
            "pop_2024_nunique": int(keep["pop_2024"].nunique(dropna=True)),
            "biz_2024_nunique": int(keep["biz_2024"].nunique(dropna=True)),
        }
        if has_store:
            s = float(keep["store_cnt"].sum())
            d["store_cnt_sum"] = int(s)
            d["store_cnt_coverage"] = round(s / tot_store, 4) if tot_store else None
        if has_permit:
            p = float(keep["permit_open_cnt"].sum())
            d["permit_open_cnt_sum"] = int(p)
            d["permit_open_coverage"] = round(p / tot_permit, 4) if tot_permit else None
        return d

    out = {
        "in_daegu_base": base,
        "pop_2024_notna_in_in_daegu": int(dg["pop_2024"].notna().sum()),
        "biz_2024_notna_in_in_daegu": int(dg["biz_2024"].notna().sum()),
        "store_cnt_total_in_daegu": int(tot_store) if has_store else None,
        "permit_open_cnt_total_in_daegu": int(tot_permit) if has_permit else None,
        "population_2024": {},
        "business_2024": {},
        "store_cnt": {},
    }

    for thr in (20, 30, 50, 100, 200):
        r = row(dg[dg["pop_2024"] >= thr])
        r["pop_2024_na"] = 0     # >= 필터는 <NA> 를 자동 제외한다
        out["population_2024"][str(thr)] = r
    for thr in (3, 5, 10, 20):
        out["business_2024"][str(thr)] = row(dg[dg["biz_2024"] >= thr])
    if has_store:
        for thr in (5, 10, 20, 30):
            out["store_cnt"][str(thr)] = row(dg[dg["store_cnt"] >= thr])
    return out


# --------------------------------------------------------------------------- #
def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    master, report = build_master(verbose=True)
    report["validation"] = validate(master, report)
    report["candidate_thresholds"] = candidate_thresholds(master)

    master.to_parquet(OUT_PARQUET, index=False)
    OUT_REPORT.write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"\n[done] {OUT_PARQUET}  ({len(master):,} 행 × {master.shape[1]} 열)")
    print(f"[done] {OUT_REPORT}")
    val = report["validation"]
    print(f"[check] in_daegu=True in master: {val['in_daegu_true_in_master']} "
          f"(expected 5974) -> {'OK' if val['in_daegu_true_ok'] else 'FAIL'}")
    print(f"[check] centroid within polygon: "
          f"{val['centroid_within_polygon_sample']['inside']}/100 -> "
          f"{'OK' if val['centroid_within_polygon_ok'] else 'FAIL'}")


if __name__ == "__main__":
    main()
