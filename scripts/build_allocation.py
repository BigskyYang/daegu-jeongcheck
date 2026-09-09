"""
대구로페이 상권 우선순위 배분 시스템 — 예산 → 격자별 캐시백률 배분
===================================================================

기반: `data_processed/typology.parquet` (읽기 전용) · `data_processed/master.parquet` (읽기 전용).
산출: `data_processed/allocation.parquet` · `data_processed/allocation_report.json`

구조 (docs/ALLOCATION.md)
  1. 격자별 결제액 추정 — 실 결제 데이터 없음 → **대리지표**. 가맹 가능 점포 수 비례 (§1).
  2. 정책 3안   (a) 현행 일괄 0%p  (b) 균등 3%p  (c) 우선순위 차등 0/3/5%p
  3. (c) 배정 = **5%p 를 먼저 고정**하고 남은 예산으로 3%p 범위를 조정 (§2.3)
  4. 대안 배분 기준 4종의 상위 10% 집합 중복도 (자카드)
  5. 민감도 — 예산 ±30% · q ±5%p · 유형 임계값 ±10% · 결제 대리지표 교체

실효 인센티브 (제도에서 온 값. 새로 만든 율이 아니다)
  대구 전체는 **비수도권 기준 13%** 적용 대상이다 (현행 충전 할인 10% + 결제 캐시백 3%p).
  본 제안은 그 안에서 취약 격자에 **인구감소지역 수준인 15%** 를 적용한다 (10% + 5%p).
  국가가 시·군 단위로 적용하는 차등 논리를 대구 내 500m 격자 단위로 재현하는 것이며,
  새로운 율을 만드는 것이 아니다.
  근거: 2025-08 「지역사랑상품권 이용 활성화에 관한 법률」 개정(국비지원 의무화, 2026년 예산부터 적용),
        국비 1조 1,500억 원. 출처는 docs/ALLOCATION.md §0.

절대 원칙
  - master.parquet · typology.parquet 을 수정하지 않는다. 원본 data/ 는 읽기 전용.
  - 결측을 0으로 대체하지 않는다. Axis 2 미관측 82격자는 NaN 유지 (§3.4 처리 규칙).
  - 캐시백의 소비 이동 효과를 추정하지 않는다. **배분만 계산한다.**
  - 연속 율·8단계 율을 만들지 않는다. 격자별 추가 캐시백은 0 / 3 / 5 %p 세 값뿐이다.

실행: PYTHONIOENCODING=utf-8 python scripts/build_allocation.py
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_master import GRIDS_GEOJSON, GRID_CRS, SANGGA_ZIP  # noqa: E402
TYPOLOGY = ROOT / "data_processed" / "typology.parquet"
MASTER = ROOT / "data_processed" / "master.parquet"
OUT_PARQUET = ROOT / "data_processed" / "allocation.parquet"
OUT_REPORT = ROOT / "data_processed" / "allocation_report.json"

# --------------------------------------------------------------------------- #
# 1. 예산 — 팀원이 여기만 바꿔도 파이프라인 전체가 그대로 돈다.
# --------------------------------------------------------------------------- #
# 발행액은 대구로페이 2026년 발행 목표. 추가 캐시백 재원은 **발행액의 3%p** 로 두었다.
# 근거: 비수도권 기준(13%)을 발행액 전체에 적용할 때 현행 10% 대비 추가 소요액이 정확히 3%p 다.
#       즉 예산 상한 = "법 개정이 보장하는 비수도권 기준을 일괄 적용했을 때의 소요액".
# 가정: 발행액이 전액 결제된다 (충전 할인 기준액 = 결제 캐시백 기준액). docs/ALLOCATION.md §0.3.
BUDGET = {
    "issuance_krw": 300_000_000_000,   # 대구로페이 2026년 발행 3,000억 원
    "base_charge_discount": 0.10,      # 현행 충전 할인 10% — 3안 모두 그대로 유지한다
    "budget_rate_of_issuance": 0.03,   # 추가 캐시백 재원 = 발행액의 3%p → 90억 원
}
BUDGET_KRW = BUDGET["issuance_krw"] * BUDGET["budget_rate_of_issuance"]

# 격자별 추가 캐시백 — 세 값뿐. 연속 율 금지.
RATES = {"none": 0.00, "mid": 0.03, "high": 0.05}

# 정책 3안
POLICIES = {
    "a_flat":     "현행 일괄 — 전 격자 추가 캐시백 0%p (충전 10% 할인만)",
    "b_uniform":  "균등 배분 — analysis_target 전 격자 +3%p",
    "c_priority": "우선순위 차등 — 압박 등급 + 유형 내 Axis 2 순위 기반 0/3/5%p",
}

# --------------------------------------------------------------------------- #
# 2. (c) 배정 규칙 — 압박 등급(tier)
# --------------------------------------------------------------------------- #
# tier = 취약 압박 요인의 개수. 요인은 축 정의에서 직접 온다.
#   Axis 3 高 = 활동인구 대비 점포 과밀 → 점포당 수요가 나뉜다 (경쟁 압력)
#   Axis 4 高 = 격자 공시지가 상위 → 임대료·고정비 부담이 크다
# Axis 1(수요 구조)은 **쓰지 않는다.** 거주 기반이 직장 기반보다 취약하다고 볼 근거가 없다.
#   Axis 1 은 압박의 크기가 아니라 상권의 성격을 가른다. docs/ALLOCATION.md §2.2.
# Axis 2 는 분류가 아니라 **유형 내 정렬**에만 쓴다 (TYPOLOGY.md 2단계 설계 그대로).
TIER_RULE = {
    "factors": ["axis3_class == 高 (경쟁 과밀)", "axis4_class == 高 (고정비 부담)"],
    "axis1_excluded_because": "수요 구조는 압박의 크기가 아니라 상권의 성격이다",
    2: {"types": [4, 8], "label": "압박 2요인 — 과밀 & 고정비"},
    1: {"types": [2, 3, 6, 7], "label": "압박 1요인"},
    0: {"types": [1, 5], "label": "압박 없음"},
}

# 5%p 대상 비율 — **예산과 무관하게 고정한다.**
# 근거 (docs/ALLOCATION.md §2.3):
#   1) 5%p 는 "인구감소지역 수준"의 예외적 상향이다. 유형 내 **하위 4분위**라는 좁은 정의가
#      예외의 성격에 맞다. 중앙값(하위 절반)을 예외로 두면 예외가 아니게 된다.
#   2) 이 저장소가 이미 쓰는 분위 기준과 일치한다 — 취약 상권 정의 V1·V2 가 상·하위 25% 다.
#   3) 분포의 상대 위치일 뿐이라 예산·발행액·대리지표 어느 것에도 의존하지 않는다.
Q5 = {"fixed": 0.25, "step": 0.05}

# --------------------------------------------------------------------------- #
# 3. 결제액 대리지표 (§1) — 실 결제 데이터 없음
# --------------------------------------------------------------------------- #
# 대구로페이 가맹 대상은 소상공인이며 대규모점포·기업형슈퍼(SSM)는 제외된다.
# 따라서 결제액은 점포 수가 아니라 **가맹 가능 점포 수**에 비례해야 한다.
# 채택: B_franchisable. 근거·한계·기각한 후보는 docs/ALLOCATION.md §1.
PAY_PROXY = "B_franchisable"
PAY_PROXIES = {
    "A_store_filtered": "store_cnt — 유흥·사행 키워드 제외 필터만 적용한 점포 수 (기존 대리지표)",
    "B_franchisable":   "A' − 대규모점포 입점 점포 − SSM 브랜드 점포 = 가맹 가능 점포 수",
    "C_inverse_a025":   "A' ^ (1−0.25) — 점포당 결제액이 상권 규모에 반비례한다는 가정 (기각, §1.4)",
    "C_inverse_a050":   "A' ^ (1−0.50) — 위와 같은 가정, 강도만 다름 (기각, §1.4)",
}

# B' 하향 보정의 식별 규칙 — 전부 근사다 (공식 가맹 제외 목록 부재, C-19).
# 대규모점포 원장: data/생활_대규모점포_대구광역시.csv (LOCALDATA, 232건)
#   업태구분명 중 가맹 제외 성격은 {백화점·대형마트·복합쇼핑몰·쇼핑센터} 뿐이다.
#   ⚠️ '시장'·'그 밖의 대규모점포'는 전통시장·지하상가라 **오히려 가맹 대상**이다. 빼면 안 된다.
LARGE_STORE_CSV = ROOT / "data" / "생활_대규모점포_대구광역시.csv"
LARGE_STORE_TYPES = {"백화점", "대형마트", "복합쇼핑몰", "쇼핑센터"}
# 상가정보 `건물명` 부분일치 → 그 대규모점포 건물에 입점한 점포로 본다.
LARGE_BUILDING_KEYWORDS = [
    "이마트", "홈플러스", "롯데마트", "백화점", "신세계", "현대시티", "코스트코", "트레이더스",
    "대백프라자", "하나로마트", "아울렛", "프리몰", "쇼핑몰", "더현대", "동아쇼핑", "광장코아",
]
# 상가정보 `상호명`(공백제거·대문자) 부분일치 → 기업형 슈퍼마켓(SSM) 본점 브랜드.
# 전부 위 대규모점포 원장에 실제로 등재된 브랜드만 넣었다.
SSM_BRAND_KEYWORDS = [
    "홈플러스익스프레스", "GSTHEFRESH", "GS더프레시", "지에스더프레시",
    "이마트에브리데이", "롯데슈퍼", "롯데프레시", "노브랜드", "킴스클럽",
]

# 월별 소진 시뮬레이션 가정 (§3.5)
BURN = {
    "months": 12,
    "monthly_profile": "균등 (월 1/12). 월별 결제 분포 데이터가 없어 균등 외의 가정을 만들지 않았다",
    "payment_multipliers": [0.8, 1.0, 1.2, 1.3],  # 결제액 추정 오차 시나리오
}

# 취약 상권 정의 (§3.1) — (c) 배정 규칙과 독립적으로 잡는다 (동어반복 회피)
VULNERABLE = {
    "V1": "Axis 2 값이 analysis_target 전체 하위 25% (순감률 심함)",
    "V2": "폐업률 permit_closed_3y / store_cnt_food 가 전체 상위 25%",
    "quantile": 0.25,
}

TOP_SHARE = 0.10        # §4 대안 기준별 상위 10% 집합
BUDGET_SENSITIVITY = [0.7, 1.0, 1.3]
THRESHOLD_SENSITIVITY = [0.9, 1.1]


# --------------------------------------------------------------------------- #
# 유틸
# --------------------------------------------------------------------------- #
def gini(x: np.ndarray) -> float:
    """지니 계수. 전부 0이면 정의 불가(NaN) — 0 으로 채우지 않는다."""
    x = np.sort(np.asarray(x, dtype=float))
    n = len(x)
    if n == 0 or not np.isfinite(x).all() or x.sum() <= 0:
        return float("nan")
    return float((2 * np.arange(1, n + 1) - n - 1).dot(x) / (n * x.sum()))


def jaccard(a: set, b: set) -> float:
    u = len(a | b)
    return float(len(a & b) / u) if u else float("nan")


def num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce").astype("float64")


# --------------------------------------------------------------------------- #
# 결제액 대리지표
# --------------------------------------------------------------------------- #
def load_sangga_full() -> pd.DataFrame:
    """
    상가정보 대구 CSV 원본 (좌표 보유분). `build_master.load_sangga` 는 컬럼을 4개만 남기므로
    `건물명`·`상호명` 이 필요한 여기서는 직접 읽는다. **원본 zip 은 읽기 전용으로만 연다.**
    """
    import zipfile
    from build_master import SANGGA_ENTRY, SANGGA_EXCLUDE_KEYWORDS
    with zipfile.ZipFile(SANGGA_ZIP) as z:
        entry = None
        for info in z.infolist():
            try:
                name = info.filename.encode("cp437").decode("cp949")
            except Exception:
                name = info.filename
            if name == SANGGA_ENTRY or SANGGA_ENTRY in (name, info.filename):
                entry = info.filename
        if entry is None:
            raise FileNotFoundError(f"{SANGGA_ZIP} 안에 {SANGGA_ENTRY} 없음")
        with z.open(entry) as f:
            df = pd.read_csv(f, encoding="utf-8-sig", dtype=str,
                             keep_default_na=False, na_values=[""])
    df["excluded"] = df["상권업종소분류명"].fillna("").apply(
        lambda s: any(k in s for k in SANGGA_EXCLUDE_KEYWORDS))
    lon = pd.to_numeric(df["경도"], errors="coerce")
    lat = pd.to_numeric(df["위도"], errors="coerce")
    keep = lon.notna() & lat.notna()
    return df.loc[keep].assign(_lon=lon[keep], _lat=lat[keep])


def build_franchisable_adjustment(grids: "gpd.GeoDataFrame") -> tuple[pd.DataFrame, dict]:
    """
    격자별 **가맹 불가 추정 점포 수**. `store_cnt` 에서 뺄 값이다.
      n_large : 대규모점포(백화점·대형마트·복합쇼핑몰·쇼핑센터) 건물에 입점한 점포
      n_ssm   : 기업형 슈퍼마켓(SSM) 브랜드 점포 (n_large 와 중복 제외)
    유흥·사행 키워드 제외분(`excluded`)은 이미 store_cnt 에서 빠졌으므로 여기서 다시 세지 않는다.
    """
    import geopandas as gpd
    sg = load_sangga_full()
    bld = sg["건물명"].fillna("")
    in_large = bld.str.contains("|".join(map(re.escape, LARGE_BUILDING_KEYWORDS)))
    nm = sg["상호명"].fillna("").str.upper().str.replace(" ", "", regex=False)
    is_ssm = nm.str.contains("|".join(re.escape(s.upper().replace(" ", ""))
                                      for s in SSM_BRAND_KEYWORDS))
    pts = gpd.GeoDataFrame(
        {"excluded": sg["excluded"].to_numpy(),
         "in_large": in_large.to_numpy(), "is_ssm": is_ssm.to_numpy()},
        geometry=gpd.points_from_xy(sg["_lon"], sg["_lat"]), crs="EPSG:4326"
    ).to_crs(GRID_CRS)
    j = gpd.sjoin(pts, grids[["grid_cd", "geometry"]], how="inner", predicate="within")
    ok = ~j["excluded"]
    adj = pd.DataFrame({
        "n_large": j[ok & j["in_large"]].groupby("grid_cd").size(),
        "n_ssm": j[ok & j["is_ssm"] & ~j["in_large"]].groupby("grid_cd").size(),
    }).reindex(grids["grid_cd"]).fillna(0).astype("int64").rename_axis("grid_cd")

    # 대규모점포 원장 — 무엇을 빼고 무엇을 남겼는지 회계로 남긴다
    ls = pd.read_csv(LARGE_STORE_CSV, encoding="cp949", dtype=str)
    op = ls[ls["영업상태명"] == "영업/정상"]
    meta = {
        "large_store_ledger": str(LARGE_STORE_CSV.name),
        "ledger_rows": int(len(ls)), "ledger_open": int(len(op)),
        "ledger_open_by_type": {str(k): int(v)
                                for k, v in op["업태구분명"].value_counts().items()},
        "excluded_types": sorted(LARGE_STORE_TYPES),
        "excluded_type_count": int(op["업태구분명"].isin(LARGE_STORE_TYPES).sum()),
        "kept_as_franchisable": ("'시장'·'그 밖의 대규모점포'·'구분없음'·'전문점'은 전통시장·"
                                 "지하상가·상가건물이라 가맹 대상으로 보고 빼지 않았다"),
        "ledger_open_missing_coord": int(
            pd.to_numeric(op["좌표정보(X)"], errors="coerce").isna().sum()),
        "sangga_rows_with_coord": int(len(sg)),
        "matched_in_large": int((in_large & ~sg["excluded"]).sum()),
        "matched_ssm": int((is_ssm & ~in_large & ~sg["excluded"]).sum()),
        "joined_n_large": int(adj["n_large"].sum()),
        "joined_n_ssm": int(adj["n_ssm"].sum()),
        "method": ("대규모점포 원장은 좌표 결측이 많아(영업/정상 158 중 46) 좌표 조인 대신 "
                   "상가정보 `건물명` 부분일치로 입점 점포를 식별했다. 키워드 근사다."),
    }
    return adj, meta


def pay_weight(d: pd.DataFrame, proxy: str) -> pd.Series:
    """
    격자별 결제액 대리 가중치. **절대 금액이 아니라 상대 비중으로만 쓴다.**
    분모는 in_daegu=True 격자 전체 — 비타깃 격자에서도 결제는 발생하므로 회계에서 지우지 않는다.
    결측은 NaN 유지 (0 대체 금지).
    """
    stc = num(d["store_cnt"])
    if proxy == "A_store_filtered":
        return stc
    if proxy == "B_franchisable":
        # 하향 보정. 음수가 되지 않게 0 에서 자른다 (경계 격자에서 sjoin 프레임 차이로 발생 가능)
        return (stc - num(d["n_large"]) - num(d["n_ssm"])).clip(lower=0)
    if proxy.startswith("C_inverse_a"):
        alpha = int(proxy.rsplit("a", 1)[1]) / 100.0
        return stc ** (1.0 - alpha)
    raise ValueError(f"unknown proxy: {proxy}")


def attach_payment(d: pd.DataFrame, proxy: str) -> pd.DataFrame:
    d = d.copy()
    w = pay_weight(d, proxy)
    in_dg = d["in_daegu"].fillna(False).to_numpy(dtype=bool)
    w = w.where(pd.Series(in_dg, index=d.index))      # 대구 밖은 정책 적용 대상 아님 → NaN
    d["pay_weight"] = w
    d["pay_share_daegu"] = w / np.nansum(w)
    d["pay_amount_krw"] = d["pay_share_daegu"] * BUDGET["issuance_krw"]
    return d


# --------------------------------------------------------------------------- #
# 우선순위 큐 — (tier 내림차순, 유형 내 Axis 2 백분위 오름차순, 미관측은 유형 내 후미)
# --------------------------------------------------------------------------- #
def build_tier(d: pd.DataFrame) -> pd.Series:
    """tier = [axis3_class=='高'] + [axis4_class=='高']. 유형 미부여 격자는 NaN."""
    a3 = d["axis3_class"].astype(object).eq("高")
    a4 = d["axis4_class"].astype(object).eq("高")
    tier = a3.astype(float) + a4.astype(float)
    return tier.where(d["type_id"].notna())


def axis2_pct_in_type(d: pd.DataFrame) -> pd.Series:
    """
    유형 내 Axis 2 백분위 (0=순감 가장 심함 … 1=순증 가장 우위).
    미관측(NaN)은 NaN 그대로. 0 으로 채우면 '순증 0' 과 구분되지 않는다 (TYPOLOGY.md §9.2).
    """
    v = num(d["axis2_value"])
    return v.groupby(d["type_id"]).rank(method="min", pct=True, na_option="keep")


def priority_order(d: pd.DataFrame) -> np.ndarray:
    """
    지원 우선순위 정렬 인덱스. 앞쪽 = 먼저 지원.
      1) tier 내림차순 (압박 요인 많은 격자 먼저)
      2) 유형 내 Axis 2 백분위 오름차순 (순감이 심한 격자 먼저)
      3) Axis 2 미관측 격자는 같은 tier 안에서 **후미** — 배정 근거가 없다.
         그 안의 순서는 grid_cd 오름차순으로 고정한다 (정책적 의미 없음, 재현성 목적).
    강등은 이 순서의 역순이다 — 근거가 약한 격자부터 예산에서 뺀다.
    """
    key = pd.DataFrame({
        "neg_tier": -d["tier"].fillna(-1),
        "unobs": d["axis2_pct_in_type"].isna().astype(int),
        "pct": d["axis2_pct_in_type"].fillna(9.0),
        "grid_cd": d["grid_cd"],
    })
    return key.sort_values(["neg_tier", "unobs", "pct", "grid_cd"], kind="stable").index.to_numpy()


# --------------------------------------------------------------------------- #
# (c) 배정 엔진
# --------------------------------------------------------------------------- #
def allocate_priority(d: pd.DataFrame, budget_krw: float,
                      q_forced: float | None = None) -> tuple[pd.Series, pd.Series, dict]:
    """
    반환: (rate, stage, meta)

    배정 순서 — **5%p 를 먼저 고정하고, 남은 예산으로 3%p 범위를 조정한다.**
    (이전 설계는 반대였다. 예산이 줄면 5%p 구간이 통째로 사라져 정책으로 성립하지 않았다.
     경위는 docs/ALLOCATION.md §2.3.)

    STEP 1  tier = [Axis3 高] + [Axis4 高]
    STEP 2  **5%p 고정** — tier2 각 유형 내 Axis 2 **관측** 격자를 오름차순 정렬해 하위
            floor(n · Q5["fixed"]) 를 5%p. 예산을 보지 않는다.
            Axis 2 미관측 격자는 제외한다 (배정 근거가 없다).
    STEP 3  5%p 비용이 예산을 넘는 예외 상황이면 그때만 q 를 step 씩 낮춘다 (경고를 meta 에 남긴다).
    STEP 4  잔여 예산으로 **3%p 배정** — 우선순위 순으로 tier2 나머지 → tier1 → tier0.
            잔여보다 비싼 격자는 건너뛰고 다음을 본다 (잔여 예산을 사장시키지 않기 위함).
            예산이 부족하면 이 단계가 뒤에서부터 잘린다. **5%p 는 끝까지 유지된다.**
    """
    # 결제 대리지표가 정의되지 않은 격자(NaN)를 비용 0 으로 취급한다.
    # 채택 지표 B' 에서는 이 격자가 0개다 — 그 수를 meta 에 남긴다.
    pay_nan = int((d["pay_amount_krw"].isna()
                   & d["analysis_target"].fillna(False)).sum())
    pay = d["pay_amount_krw"].fillna(0.0).to_numpy(dtype=float)
    tier = d["tier"].to_numpy(dtype=float)
    tgt = d["analysis_target"].fillna(False).to_numpy(dtype=bool)
    rate = np.zeros(len(d), dtype=float)
    stage = np.array(["0%p 비대상(비타깃 격자)"] * len(d), dtype=object)
    stage[~d["in_daegu"].fillna(False).to_numpy(dtype=bool)] = "정책 적용 대상 아님(대구 밖)"
    stage[tgt & (tier == 0.0)] = "0%p tier0 (예산 미도달)"
    stage[tgt & np.isnan(tier)] = "0%p 유형 미부여(SGIS 결측)"
    stage[tgt & np.isin(tier, [1.0, 2.0])] = "0%p 예산 미도달"
    meta: dict = {"budget_krw": budget_krw, "pay_nan_in_target_treated_as_zero": pay_nan}

    order = priority_order(d)
    pos = d.index.get_indexer(order)                     # 우선순위 순 위치

    # ---- STEP 2  5%p 고정 (예산을 보지 않는다) ------------------------------- #
    t2 = d.index[tgt & (tier == 2.0)]
    obs_by_type: dict = {}
    for tid, g in d.loc[t2].groupby("type_id"):
        o = g.dropna(subset=["axis2_value"]).sort_values(["axis2_value", "grid_cd"])
        obs_by_type[int(tid)] = d.index.get_indexer(o.index)

    def sel_for(q: float) -> np.ndarray:
        out = [idx[:int(math.floor(len(idx) * q))] for idx in obs_by_type.values()]
        return np.concatenate(out) if out else np.array([], dtype=int)

    q_used = Q5["fixed"] if q_forced is None else q_forced
    sel = sel_for(q_used)

    # ---- STEP 3  예외: 5%p 만으로 예산 초과 --------------------------------- #
    q_reduced = False
    while len(sel) and float((pay[sel] * RATES["high"]).sum()) > budget_krw:
        q_used = round(max(0.0, q_used - Q5["step"]), 4)
        sel = sel_for(q_used)
        q_reduced = True
    rate[sel] = RATES["high"]
    stage[sel] = f"5%p tier2·유형 내 Axis2 하위 {q_used:.0%}"
    cost = float((pay * rate).sum())
    meta.update(q_used=q_used, q_fixed=Q5["fixed"], q_reduced_by_budget=q_reduced,
                n_5p=int(len(sel)), cost_5p_krw=cost)

    # ---- STEP 4  잔여 예산으로 3%p 배정 ------------------------------------- #
    selset = set(map(int, sel))
    n_3p = n_skipped = 0
    for i in pos:
        if not tgt[i] or i in selset or np.isnan(tier[i]):
            continue
        c = pay[i] * RATES["mid"]
        if cost + c <= budget_krw:
            rate[i] = RATES["mid"]
            stage[i] = ("3%p tier{}".format(int(tier[i]))
                        + ("" if tier[i] >= 1 else " 확장(잔여예산)"))
            cost += c
            n_3p += 1
        else:
            n_skipped += 1
    meta.update(n_3p=n_3p, n_skipped_by_budget=n_skipped, cost_krw=cost,
                step=("q 축소" if q_reduced else "정상"),
                unspent_krw=max(0.0, budget_krw - cost))
    return (pd.Series(rate, index=d.index), pd.Series(stage, index=d.index), meta)


def allocate_uniform(d: pd.DataFrame) -> pd.Series:
    """(b) 균등 — analysis_target 전 격자 +3%p. 비타깃(대구 내)은 0, 대구 밖은 NaN."""
    r = pd.Series(0.0, index=d.index)
    r[d["analysis_target"].fillna(False)] = RATES["mid"]
    return r.where(d["in_daegu"].fillna(False))


def allocate_flat(d: pd.DataFrame) -> pd.Series:
    """(a) 현행 일괄 — 추가 캐시백 0%p (충전 10% 할인만)."""
    return pd.Series(0.0, index=d.index).where(d["in_daegu"].fillna(False))


# --------------------------------------------------------------------------- #
# 정책 지표
# --------------------------------------------------------------------------- #
def policy_metrics(d: pd.DataFrame, rate: pd.Series, vuln: dict) -> dict:
    pay = d["pay_amount_krw"].fillna(0.0)
    tgt = d["analysis_target"].fillna(False)
    r = rate.fillna(0.0)
    bud = pay * r
    total = float(bud.sum())
    stc = num(d["store_cnt"]).fillna(0.0)

    m: dict = {
        "budget_used_krw": round(total, 0),
        "budget_used_eok": round(total / 1e8, 2),
        "budget_limit_eok": round(BUDGET_KRW / 1e8, 2),
        "budget_use_rate": round(total / BUDGET_KRW, 4),
        "grids_covered": int(((r > 0) & tgt).sum()),
        "grids_5p": int((r == RATES["high"]).sum()),
        "grids_3p": int((r == RATES["mid"]).sum()),
        "grids_0p_in_target": int(((r == 0) & tgt).sum()),
        "stores_covered": int(stc[(r > 0) & tgt].sum()),
        "stores_5p": int(stc[r == RATES["high"]].sum()),
        "stores_3p": int(stc[r == RATES["mid"]].sum()),
        "stores_target_total": int(stc[tgt].sum()),
    }
    m["stores_covered_rate"] = round(m["stores_covered"] / m["stores_target_total"], 4)

    for k, mask in vuln.items():
        share = float(bud[mask].sum() / total) if total > 0 else float("nan")
        m[f"vulnerable_{k}_budget_share"] = round(share, 4) if share == share else None
        m[f"vulnerable_{k}_grids_covered"] = int(((r > 0) & mask).sum())
        m[f"vulnerable_{k}_n"] = int(mask.sum())

    # 형평성 — 지니. 예산이 0이면 정의 불가(None). 0 으로 채우지 않는다.
    sub = tgt.to_numpy(dtype=bool)
    g_bud = gini(bud[sub].to_numpy())
    per_store = np.where(stc[sub] > 0, bud[sub] / stc[sub].where(stc[sub] > 0), np.nan)
    g_ps = gini(per_store[np.isfinite(per_store)])
    m["gini_budget_by_grid"] = None if g_bud != g_bud else round(g_bud, 4)
    m["gini_budget_per_store"] = None if g_ps != g_ps else round(g_ps, 4)
    m["equity_index_note"] = ("지니 계수. 0=완전 균등, 1=완전 집중. "
                              "격자별 배정액 기준과 1점포당 배정액 기준 두 가지. "
                              "예산이 0인 정책은 정의 불가(None)")

    # 월별 소진 (가정: 발행액이 12개월 균등 결제, 캐시백은 결제 즉시 지급)
    burn = {}
    for mult in BURN["payment_multipliers"]:
        monthly = total * mult / BURN["months"]
        if monthly <= 0:
            burn[str(mult)] = {"exhaust_month": None, "residual_eok": round(BUDGET_KRW / 1e8, 2)}
            continue
        mo = BUDGET_KRW / monthly
        burn[str(mult)] = {
            "monthly_burn_eok": round(monthly / 1e8, 2),
            "exhaust_month": (round(mo, 2) if mo <= BURN["months"] else None),
            "residual_at_12m_eok": (round((BUDGET_KRW - monthly * BURN["months"]) / 1e8, 2)
                                    if mo > BURN["months"] else 0.0),
        }
    m["burn"] = burn
    return m


# --------------------------------------------------------------------------- #
# §4 대안 배분 기준 — 상위 10% 집합
# --------------------------------------------------------------------------- #
def alt_criteria(d: pd.DataFrame) -> tuple[dict, dict]:
    tgt = d["analysis_target"].fillna(False)
    at = d[tgt]
    n_top = int(math.floor(len(at) * TOP_SHARE))

    # A — 본 제안 (tier desc, 유형 내 Axis 2 백분위 asc)
    ordA = priority_order(at)
    setA = set(at.loc[ordA[:n_top], "grid_cd"])

    def top_by(series: pd.Series, ascending: bool) -> tuple[set, int]:
        s = series.dropna()
        srt = s.sort_values(ascending=ascending, kind="stable")
        idx = srt.index[:n_top]
        return set(at.loc[idx, "grid_cd"]), int(len(s))

    closed_rate = num(at["permit_closed_3y"]) / num(at["store_cnt_food"]).where(
        num(at["store_cnt_food"]) > 0)
    setB, nB = top_by(closed_rate, ascending=False)
    setC, nC = top_by(num(at["axis3_value"]), ascending=False)
    act = num(at["pop_2024"]) + num(at["emp_2024"])
    setD, nD = top_by(act, ascending=True)

    sets = {"A": setA, "B": setB, "C": setC, "D": setD}
    meta = {
        "universe": "analysis_target 833격자",
        "top_n": n_top,
        "definitions": {
            "A": "본 제안 — 압박 등급(tier) 내림차순 + 유형 내 Axis 2 백분위 오름차순",
            "B": "폐업률 단독 — permit_closed_3y / store_cnt_food 내림차순",
            "C": "점포 밀도 단독 — Axis 3 = store_cnt/(pop+emp) 내림차순",
            "D": "저활동인구 우선 — pop_2024 + emp_2024 오름차순",
        },
        "defined_n": {"A": int(len(at)), "B": nB, "C": nC, "D": nD},
        "set_sizes": {k: len(v) for k, v in sets.items()},
    }
    keys = list(sets)
    meta["intersection"] = {f"{a}_{b}": len(sets[a] & sets[b])
                            for i, a in enumerate(keys) for b in keys[i:]}
    meta["jaccard"] = {f"{a}_{b}": round(jaccard(sets[a], sets[b]), 4)
                       for i, a in enumerate(keys) for b in keys[i:]}
    return sets, meta


# --------------------------------------------------------------------------- #
# §5 민감도
# --------------------------------------------------------------------------- #
def change_rate(base: set, new: set) -> dict:
    inter = len(base & new)
    union = len(base | new)
    return {
        "n_base": len(base), "n_new": len(new), "intersection": inter,
        "symmetric_diff": union - inter,
        "change_rate_vs_base": round((len(base) - inter) / len(base), 4) if base else None,
        "jaccard": round(inter / union, 4) if union else None,
    }


def reclassify(d: pd.DataFrame, thr: dict, scale: dict) -> pd.DataFrame:
    """
    임계값을 축별 배율로 옮겨 8유형을 다시 매긴 사본을 만든다.
    typology.parquet 을 수정하지 않는다 — 축 값(axis*_value)만 읽어 재분류한다.
    """
    from build_typology import TYPE_LABELS   # 라벨 정의를 중복 선언하지 않는다
    e = d.copy()
    tgt = e["analysis_target"].fillna(False).to_numpy(dtype=bool)
    tri = tgt & e[["axis1_value", "axis3_value", "axis4_value"]].notna().all(axis=1).to_numpy()
    hi = {}
    for k in ("axis1", "axis3", "axis4"):
        v = num(e[f"{k}_value"]).to_numpy()
        h = v >= thr[k] * scale.get(k, 1.0)
        hi[k] = np.where(np.isnan(v), False, h)
        e[f"{k}_class"] = pd.array(np.where(tri, np.where(hi[k], "高", "低"), None), dtype="string")
    tid = np.full(len(e), -1, dtype="int64")
    for key, (t, _l, _dsc) in TYPE_LABELS.items():
        msk = tri & (hi["axis1"] == key[0]) & (hi["axis3"] == key[1]) & (hi["axis4"] == key[2])
        tid[msk] = t
    e["type_id"] = pd.array(np.where(tid > 0, tid, np.nan), dtype="Int64")
    e["tier"] = build_tier(e)
    e["axis2_pct_in_type"] = axis2_pct_in_type(e)
    return e


def sensitivity(d: pd.DataFrame, base5: set, base3: set,
                thr: dict, q_star: float) -> dict:
    out: dict = {}

    # (1) 예산 ±30%
    out["budget"] = {}
    for f in BUDGET_SENSITIVITY:
        r, _s, meta = allocate_priority(d, BUDGET_KRW * f)
        s5 = set(d.loc[r == RATES["high"], "grid_cd"])
        s3 = set(d.loc[r == RATES["mid"], "grid_cd"])
        out["budget"][f"x{f}"] = {
            "budget_eok": round(BUDGET_KRW * f / 1e8, 2),
            "q_used": meta.get("q_used"), "q_reduced_by_budget": meta.get("q_reduced_by_budget"),
            "step": meta.get("step"),
            "cost_eok": round(meta["cost_krw"] / 1e8, 2),
            "cost_5p_eok": round(meta["cost_5p_krw"] / 1e8, 2),
            "unspent_eok": round(meta["unspent_krw"] / 1e8, 2),
            "n_3p": len(s3), "n_skipped_by_budget": meta.get("n_skipped_by_budget"),
            "set5_vs_base": change_rate(base5, s5),
            "set3_vs_base": change_rate(base3, s3),
        }
    # 5%p 가 깨지기 시작하는 예산 하한 — q_fixed 를 유지할 수 있는 최소 예산
    r0, _s0, m0 = allocate_priority(d, float("inf"))
    out["budget"]["breaking_point"] = {
        "cost_of_5p_only_eok": round(m0["cost_5p_krw"] / 1e8, 2),
        "as_share_of_budget": round(m0["cost_5p_krw"] / BUDGET_KRW, 4),
        "note": "예산이 이 금액 밑으로 내려가야 비로소 q 가 축소된다",
    }

    # (2) Axis 2 하위 기준선 q ±5%p — q 는 예산과 무관하게 고정된 값이므로 순수 효과가 나온다
    out["q_line"] = {}
    for q in [max(0.0, q_star - Q5["step"]), q_star, min(1.0, q_star + Q5["step"])]:
        q = round(q, 4)
        r, _s, meta = allocate_priority(d, BUDGET_KRW, q_forced=q)
        s5 = set(d.loc[r == RATES["high"], "grid_cd"])
        out["q_line"][f"q={q:.2f}"] = {
            "n_5p": len(s5),
            "cost_5p_eok": round(meta["cost_5p_krw"] / 1e8, 2),
            "cost_eok": round(meta["cost_krw"] / 1e8, 2),
            "n_3p": meta["n_3p"], "n_skipped_by_budget": meta["n_skipped_by_budget"],
            "set5_vs_base": change_rate(base5, s5),
            "set3_vs_base": change_rate(base3, set(d.loc[r == RATES["mid"], "grid_cd"])),
        }

    # (3) 유형 임계값 ±10%
    band = pd.Series(False, index=d.index)
    tgt = d["analysis_target"].fillna(False)
    tri = tgt & d[["axis1_value", "axis3_value", "axis4_value"]].notna().all(axis=1)
    for k in ("axis1", "axis3", "axis4"):
        v = num(d[f"{k}_value"])
        band |= (v > thr[k] * 0.9) & (v <= thr[k] * 1.1)
    pay = d["pay_amount_krw"].fillna(0.0)
    bud_base = pay * d["rate_c"].fillna(0.0)
    out["threshold"] = {
        "band_grids": int((band & tri).sum()),
        "band_rate_of_classified": round(float((band & tri).sum() / tri.sum()), 4),
        "band_share_of_c_budget": round(float(bud_base[band & tri].sum() / bud_base.sum()), 4),
        "band_share_of_5p_grids": round(
            float(((band & tri) & (d["rate_c"] == RATES["high"])).sum()
                  / max(1, (d["rate_c"] == RATES["high"]).sum())), 4),
        "scenarios": {},
    }
    scenarios = ([{k: s} for k in ("axis1", "axis3", "axis4") for s in THRESHOLD_SENSITIVITY]
                 + [{"axis1": s, "axis3": s, "axis4": s} for s in THRESHOLD_SENSITIVITY])
    for sc in scenarios:
        name = "·".join(f"{k}x{v}" for k, v in sc.items())
        e = reclassify(d, thr, sc)
        r, _s, meta = allocate_priority(e, BUDGET_KRW)
        s5 = set(e.loc[r == RATES["high"], "grid_cd"])
        tier_moved = int((e["tier"].fillna(-1) != d["tier"].fillna(-1))[tgt].sum())
        out["threshold"]["scenarios"][name] = {
            "n_5p": len(s5), "cost_eok": round(meta["cost_krw"] / 1e8, 2),
            "tier_changed_grids": tier_moved,
            "set5_vs_base": change_rate(base5, s5),
            "set3_vs_base": change_rate(base3, set(e.loc[r == RATES["mid"], "grid_cd"])),
        }

    # (4) 결제액 대리지표 교체 — §1 한계의 직접 검증
    out["pay_proxy"] = {}
    for px in [k for k in PAY_PROXIES if k != PAY_PROXY]:
        e = attach_payment(d.drop(columns=["pay_weight", "pay_share_daegu", "pay_amount_krw"]), px)
        e["tier"], e["axis2_pct_in_type"] = d["tier"], d["axis2_pct_in_type"]
        r, _s, meta = allocate_priority(e, BUDGET_KRW)
        s5 = set(e.loc[r == RATES["high"], "grid_cd"])
        out["pay_proxy"][px] = {
            "n_5p": len(s5), "cost_eok": round(meta["cost_krw"] / 1e8, 2),
            "pay_nan_in_target_treated_as_zero": meta.get("pay_nan_in_target_treated_as_zero"),
            "target_share_of_payment": round(
                float(e.loc[e["analysis_target"].fillna(False), "pay_share_daegu"].sum()), 4),
            "grids_with_nan_weight_in_daegu": int(
                (e["pay_weight"].isna() & e["in_daegu"].fillna(False)).sum()),
            "type8_budget_share": round(float(
                (e["pay_amount_krw"].fillna(0.0) * r)[(e["type_id"] == 8).fillna(False)].sum()
                / (e["pay_amount_krw"].fillna(0.0) * r).sum()), 4),
            "set5_vs_base": change_rate(base5, s5),
            "set3_vs_base": change_rate(base3, set(e.loc[r == RATES["mid"], "grid_cd"])),
        }
    return out


# --------------------------------------------------------------------------- #
def main() -> None:
    report: dict = {
        "budget": BUDGET | {"budget_krw": BUDGET_KRW, "budget_eok": BUDGET_KRW / 1e8},
        "rates_pp": {k: v for k, v in RATES.items()},
        "policies": POLICIES,
        "pay_proxy": {"selected": PAY_PROXY, "candidates": PAY_PROXIES},
        "tier_rule": {str(k): v for k, v in TIER_RULE.items()},
    }

    print("[read] typology.parquet · master.parquet (읽기 전용)")
    t = pd.read_parquet(TYPOLOGY)
    m = pd.read_parquet(MASTER)[["grid_cd", "permit_open_cnt", "permit_closed_cnt"]]
    d = t.merge(m, on="grid_cd", how="left").reset_index(drop=True)
    thr = json.loads((ROOT / "data_processed" / "typology_report.json")
                     .read_text(encoding="utf-8"))["thresholds"]["values"]
    report["thresholds_from_typology"] = thr

    print("[proxy] 가맹 불가 추정 점포 식별 (대규모점포 입점 · SSM)")
    grids = gpd.read_file(GRIDS_GEOJSON).to_crs(GRID_CRS)
    grids["grid_cd"] = grids["grid_cd"].astype(str)
    adj, adj_meta = build_franchisable_adjustment(grids)
    report["franchisable_adjustment"] = adj_meta
    d = d.merge(adj.reset_index(), on="grid_cd", how="left")
    d[["n_large", "n_ssm"]] = d[["n_large", "n_ssm"]].fillna(0).astype("int64")

    d["tier"] = build_tier(d)
    d["axis2_pct_in_type"] = axis2_pct_in_type(d)
    d = attach_payment(d, PAY_PROXY)

    tgt = d["analysis_target"].fillna(False)
    report["frame"] = {
        "rows": int(len(d)), "in_daegu": int(d["in_daegu"].fillna(False).sum()),
        "analysis_target": int(tgt.sum()),
        "target_share_of_payment": round(float(d.loc[tgt, "pay_share_daegu"].sum()), 6),
        "non_target_in_daegu_stores": int(num(d.loc[d["in_daegu"].fillna(False) & ~tgt,
                                                    "store_cnt"]).sum()),
        "axis2_unobserved_in_target": int(d.loc[tgt, "axis2_value"].isna().sum()),
        "store_cnt_target": int(num(d.loc[tgt, "store_cnt"]).sum()),
        "n_large_target": int(d.loc[tgt, "n_large"].sum()),
        "n_ssm_target": int(d.loc[tgt, "n_ssm"].sum()),
        "franchisable_target": int(pay_weight(d, "B_franchisable")[tgt].sum()),
    }

    # 결제액 대리지표 후보 비교 (§1 근거 표)
    cmpr = []
    for px in PAY_PROXIES:
        w = pay_weight(d, px).where(d["in_daegu"].fillna(False))
        s = (w / np.nansum(w)).to_numpy(dtype=float)
        srt = np.sort(s[np.isfinite(s)])[::-1]
        cmpr.append({
            "proxy": px,
            "nan_in_daegu": int((w.isna() & d["in_daegu"].fillna(False)).sum()),
            "nan_in_target": int((w.isna() & tgt).sum()),
            "target_share": round(float(np.nansum(s[tgt.to_numpy(dtype=bool)])), 4),
            "gini": round(gini(srt), 4),
            "top10pct_share": round(float(srt[:int(len(srt) * 0.10)].sum()), 4),
            "max_share": round(float(srt[0]), 5),
            "type8_share": round(float(np.nansum(
                s[(d["type_id"] == 8).fillna(False).to_numpy(dtype=bool)])), 5),
            "share_by_type": {str(t): round(float(np.nansum(
                s[(d["type_id"] == t).fillna(False).to_numpy(dtype=bool)])), 5)
                for t in range(1, 9)},
            "selected": px == PAY_PROXY,
        })
    report["pay_proxy_comparison"] = cmpr

    # tier 요약
    tier_tab = []
    for tv, g in d[tgt].dropna(subset=["tier"]).groupby("tier"):
        tier_tab.append({
            "tier": int(tv), "label": TIER_RULE[int(tv)]["label"],
            "types": sorted({int(x) for x in g["type_id"]}),
            "grids": int(len(g)), "stores": int(num(g["store_cnt"]).sum()),
            "pay_share_daegu": round(float(g["pay_share_daegu"].sum()), 5),
            "axis2_median": round(float(num(g["axis2_value"]).median()), 4),
            "axis2_unobserved": int(g["axis2_value"].isna().sum()),
        })
    report["tier_summary"] = tier_tab
    report["tier_summary_no_type"] = {
        "grids": int((tgt & d["type_id"].isna()).sum()),
        "pay_share_daegu": round(float(d.loc[tgt & d["type_id"].isna(), "pay_share_daegu"].sum()), 5),
    }

    # ---- 정책 3안 --------------------------------------------------------- #
    d["rate_a"] = allocate_flat(d)
    d["rate_b"] = allocate_uniform(d)
    rc, stage_c, meta_c = allocate_priority(d, BUDGET_KRW)
    d["rate_c"] = rc.where(d["in_daegu"].fillna(False))
    d["alloc_stage_c"] = pd.array(stage_c.to_numpy(), dtype="string")
    report["c_allocation"] = meta_c | {"cost_eok": round(meta_c["cost_krw"] / 1e8, 2)}
    q_star = float(meta_c["q_used"])

    # (c) 유형별 배정 내역 — 어느 유형의 몇 격자가 어느 구간에 들어갔는가
    by_type = []
    for tid, g in d[tgt].dropna(subset=["type_id"]).groupby("type_id"):
        r = g["rate_c"].fillna(0.0)
        by_type.append({
            "type_id": int(tid), "type_label": str(g["type_label"].iloc[0]),
            "tier": int(g["tier"].iloc[0]), "grids": int(len(g)),
            "n_5p": int((r == RATES["high"]).sum()), "n_3p": int((r == RATES["mid"]).sum()),
            "n_0p": int((r == 0).sum()),
            "share_5p_of_type": round(float((r == RATES["high"]).mean()), 4),
            "budget_eok": round(float((g["pay_amount_krw"] * r).sum() / 1e8), 2),
            "axis2_unobserved": int(g["axis2_value"].isna().sum()),
        })
    report["c_allocation_by_type"] = by_type
    report["c_allocation_stages"] = {
        str(k): int(v) for k, v in d.loc[tgt, "alloc_stage_c"].value_counts().items()
    }
    report["c_axis2_unobserved_handling"] = {
        "rule": ("Axis 2 미관측 격자는 유형(구조)에 따른 3%p 는 받되 5%p 대상에서 제외한다. "
                 "5%p 배정 근거가 '유형 내 Axis 2 하위'인데 그 값이 없어 근거를 만들 수 없다. "
                 "0 으로 채우면 '순증 0(개업=폐업)'과 구분되지 않는다 (TYPOLOGY.md §9.2)."),
        "n_in_target": int(d.loc[tgt, "axis2_value"].isna().sum()),
        "n_in_tier2": int((tgt & (d["tier"] == 2.0) & d["axis2_value"].isna()).sum()),
        "n_received_3p": int((tgt & d["axis2_value"].isna()
                              & (d["rate_c"] == RATES["mid"])).sum()),
        "n_received_5p": int((tgt & d["axis2_value"].isna()
                              & (d["rate_c"] == RATES["high"])).sum()),
    }
    print(f"[c] q(고정) = {q_star:.2f}  5%p {meta_c['n_5p']}격자 "
          f"({meta_c['cost_5p_krw']/1e8:.2f}억) · 3%p {meta_c['n_3p']}격자 · "
          f"총 {meta_c['cost_krw']/1e8:.2f}억 / {BUDGET_KRW/1e8:.0f}억 "
          f"(미집행 {meta_c['unspent_krw']/1e8:.2f}억)")

    # 취약 상권 정의 (배정 규칙과 독립)
    a2 = num(d["axis2_value"]).where(tgt)
    v1 = (a2 <= a2.quantile(VULNERABLE["quantile"])).fillna(False) & tgt
    cr = (num(d["permit_closed_3y"]) / num(d["store_cnt_food"]).where(
        num(d["store_cnt_food"]) > 0)).where(tgt)
    v2 = (cr >= cr.quantile(1 - VULNERABLE["quantile"])).fillna(False) & tgt
    vuln = {"V1": v1, "V2": v2}
    report["vulnerable_definition"] = VULNERABLE | {
        "V1_n": int(v1.sum()), "V2_n": int(v2.sum()),
        "V1_V2_overlap": int((v1 & v2).sum()),
        "V1_cutoff_axis2": round(float(a2.quantile(VULNERABLE["quantile"])), 4),
        "V2_cutoff_closed_rate": round(float(cr.quantile(1 - VULNERABLE["quantile"])), 4),
    }

    report["policy_metrics"] = {
        pol: policy_metrics(d, d[f"rate_{pol[0]}"], vuln) for pol in POLICIES
    }

    # ---- §4 중복도 -------------------------------------------------------- #
    sets, alt_meta = alt_criteria(d)
    report["overlap"] = alt_meta
    for k, s in sets.items():
        d[f"crit_{k}_top10"] = d["grid_cd"].isin(s)

    # ---- §5 민감도 -------------------------------------------------------- #
    base5 = set(d.loc[d["rate_c"] == RATES["high"], "grid_cd"])
    base3 = set(d.loc[d["rate_c"] == RATES["mid"], "grid_cd"])
    report["sensitivity"] = sensitivity(d, base5, base3, thr, q_star)

    # 민감도 시나리오 결과를 격자 단위로도 남긴다 (프론트 아님 — 검증용)
    for f in BUDGET_SENSITIVITY:
        if f == 1.0:
            continue
        r, _s, _mt = allocate_priority(d, BUDGET_KRW * f)
        d[f"rate_c_budget_x{str(f).replace('.', '')}"] = r.where(d["in_daegu"].fillna(False))
    for q in (round(q_star - Q5["step"], 4), round(q_star + Q5["step"], 4)):
        if 0 <= q <= 1:
            r, _s, _mt = allocate_priority(d, BUDGET_KRW, q_forced=q)
            d[f"rate_c_q{int(round(q*100))}"] = r.where(d["in_daegu"].fillna(False))

    band = pd.Series(False, index=d.index)
    for k in ("axis1", "axis3", "axis4"):
        v = num(d[f"{k}_value"])
        band |= (v > thr[k] * 0.9) & (v <= thr[k] * 1.1)
    d["threshold_band_flag"] = band & tgt

    # ---- 저장 ------------------------------------------------------------- #
    cols = (["grid_cd", "in_daegu", "analysis_target", "type_id", "type_label",
             "tier", "axis2_value", "axis2_rank_in_type", "axis2_pct_in_type",
             "axis2_undefined_reason", "store_cnt", "store_cnt_food",
             "permit_open_3y", "permit_closed_3y", "pop_2024", "emp_2024",
             "axis3_value", "axis4_value", "n_large", "n_ssm",
             "pay_weight", "pay_share_daegu", "pay_amount_krw",
             "rate_a", "rate_b", "rate_c", "alloc_stage_c"]
            + [c for c in d.columns if c.startswith("rate_c_")]
            + [f"crit_{k}_top10" for k in sets] + ["threshold_band_flag", "adm_dong"])
    out = d[cols].copy()
    for p in ("a", "b", "c"):
        out[f"budget_{p}_krw"] = out[f"rate_{p}"] * out["pay_amount_krw"]
    out.to_parquet(OUT_PARQUET, index=False)
    OUT_REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str),
                          encoding="utf-8")

    print(f"\n[done] {OUT_PARQUET}  ({len(out):,} 행 × {out.shape[1]} 열)")
    print(f"[done] {OUT_REPORT}")
    for pol in POLICIES:
        pm = report["policy_metrics"][pol]
        print(f"[{pol}] 예산 {pm['budget_used_eok']}억 / 격자 {pm['grids_covered']} "
              f"(5%p {pm['grids_5p']} · 3%p {pm['grids_3p']}) · 점포 {pm['stores_covered']:,}")
    print(f"[overlap] jaccard = {report['overlap']['jaccard']}")


if __name__ == "__main__":
    main()
