# -*- coding: utf-8 -*-
"""
점 데이터 진단 — §2 가맹제외 필터 · §3 C-15 2×2 교차표 · §4 Axis2 재료.

측정·집계만 한다. 유형화·임계값·스코어 없음. 파생 지표 없음.
원본 data/ 는 읽기 전용.

실행: PYTHONIOENCODING=utf-8 python scripts/point_data_diag.py
산출: data_processed/permit_yearly.parquet   (격자 × 연도 LONG 개폐업)
      data_processed/point_data_diag.md      (전체 수치 원본)
"""

from __future__ import annotations

import sys
from pathlib import Path

import math

import geopandas as gpd
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_master import (  # noqa: E402
    GRIDS_GEOJSON,
    GRID_CRS,
    PERMIT_CSV,
    PERMIT_REF_DATE,
    SANGGA_EXCLUDE_KEYWORDS,
    SANGGA_ZIP,
    load_permit,
    load_sangga,
)

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "data_processed"
OUT_MD = OUT_DIR / "point_data_diag.md"
OUT_YEARLY = OUT_DIR / "permit_yearly.parquet"
MASTER = OUT_DIR / "master.parquet"

L: list[str] = []
w = L.append


def q(s: pd.Series) -> dict:
    s = pd.to_numeric(s, errors="coerce").dropna()
    if s.empty:
        return {}
    return {"n": int(len(s)), "min": float(s.min()), "p25": float(s.quantile(.25)),
            "median": float(s.median()), "p75": float(s.quantile(.75)),
            "max": float(s.max()), "mean": float(s.mean())}


def qrow(label: str, s: pd.Series) -> str:
    d = q(s)
    if not d:
        return f"| {label} | 0 | — | — | — | — | — | — |"
    return (f"| {label} | {d['n']:,} | {d['min']:,.0f} | {d['p25']:,.1f} | "
            f"{d['median']:,.1f} | {d['p75']:,.1f} | {d['max']:,.0f} | {d['mean']:,.2f} |")


# =========================================================================== #
# 격자 조인 (build_master 와 동일 로더 · 동일 프레임)
# =========================================================================== #
grids = gpd.read_file(GRIDS_GEOJSON).to_crs(GRID_CRS)
grids["grid_cd"] = grids["grid_cd"].astype("string")
frame = grids[["grid_cd", "in_daegu", "geometry"]]

sangga = load_sangga(SANGGA_ZIP).to_crs(GRID_CRS)
permit = load_permit(PERMIT_CSV).to_crs(GRID_CRS)

sg_j = gpd.sjoin(sangga, frame, how="left", predicate="within")
pm_j = gpd.sjoin(permit, frame, how="left", predicate="within")

w("# 점 데이터 진단 — §2 필터 · §3 C-15 교차표 · §4 Axis2 재료\n")
w(f"산출: `scripts/point_data_diag.py` / 인허가 기준일 **{PERMIT_REF_DATE.date()}**\n")

# =========================================================================== #
# §2 가맹 제외 업종 필터
# =========================================================================== #
w("---\n\n## §2 대구로페이 가맹 제외 업종 근사 필터 (상가정보)\n")
w(f"키워드(상권업종소분류명 부분일치): {', '.join('`'+k+'`' for k in SANGGA_EXCLUDE_KEYWORDS)}\n")

raw_all = load_sangga(SANGGA_ZIP)   # 좌표 보유 전량
hit = raw_all[raw_all["excluded"]]
w("### 제외된 소분류 (대구 전체, 좌표 보유 118,357건 기준)\n")
w("| 상권업종대분류명 | 상권업종소분류명 | 매칭 키워드 | 건수 |")
w("|---|---|---|---|")
for (maj, sub), n in hit.groupby(["상권업종대분류명", "상권업종소분류명"]).size().sort_values(
        ascending=False).items():
    kws = [k for k in SANGGA_EXCLUDE_KEYWORDS if k in sub]
    w(f"| {maj} | {sub} | {', '.join(kws)} | {n:,} |")
w(f"| **합계** | | | **{len(hit):,}** |")
w("")
w("### 필터 적용 전후 건수\n")
w("| 구분 | 건수 |")
w("|---|---|")
w(f"| 원본 (좌표 보유, 대구 전체) | {len(raw_all):,} |")
w(f"| 제외 대상 | {len(hit):,} ({len(hit)/len(raw_all):.4f}) |")
w(f"| 필터 적용 후 | {len(raw_all)-len(hit):,} |")
w("")
w("- 키워드에 걸리지 않은 유사 업종 (참고, 제외하지 않음): "
  f"{sorted(set(raw_all.loc[~raw_all['excluded'],'상권업종소분류명'].unique()) & {'노래방','비디오방','기타 오락장','전자 게임장','목욕탕/사우나','피부 관리실','체형/비만 관리','주류 소매업','담배/전자담배 소매업'})}")
w("- `store_cnt` = 필터 적용 / `store_cnt_raw` = 미적용. 원본 컬럼을 덮어쓰지 않는다.\n")

# =========================================================================== #
# §3 C-15 2×2 교차표
# =========================================================================== #
w("---\n\n## §3 C-15 해소 — SGIS 2024 사업체 × 상가정보 점포 교차표\n")
m = pd.read_parquet(MASTER)
dg = m[m["in_daegu"] == True].copy()  # noqa: E712
n_dg = len(dg)
w(f"대상: `in_daegu=True` 격자 **{n_dg:,}개**. `store_cnt` = 가맹제외 필터 적용본.\n")


def biz_cat(v):
    if pd.isna(v):
        return "NA"
    return "0" if v == 0 else ">0"


dg["_biz"] = dg["biz_2024"].map(biz_cat)
dg["_store"] = np.where(dg["store_cnt"] > 0, ">0", "0")

ct = pd.crosstab(dg["_biz"], dg["_store"]).reindex(index=["0", ">0", "NA"],
                                                   columns=["0", ">0"]).fillna(0).astype(int)
w("### 3.1 교차표 (격자 수 / 전체 5,974 대비 비율)\n")
w("| SGIS 사업체 `biz_2024` \\ 상가정보 `store_cnt` | 0 | >0 | 행 합 |")
w("|---|---|---|---|")
for r in ["0", ">0", "NA"]:
    a, b = int(ct.loc[r, "0"]), int(ct.loc[r, ">0"])
    w(f"| **{r}** | {a:,} ({a/n_dg:.4f}) | {b:,} ({b/n_dg:.4f}) | {a+b:,} ({(a+b)/n_dg:.4f}) |")
w(f"| **열 합** | {int(ct['0'].sum()):,} | {int(ct['>0'].sum()):,} | {n_dg:,} |")
w("")
w("*`NA` 는 0과 합치지 않았다. `NA` = 2024년 격자통계 CSV에 해당 격자의 `to_fa_010` 행이 없음.*\n")

# store_cnt_raw 버전도
dg["_store_raw"] = np.where(dg["store_cnt_raw"] > 0, ">0", "0")
ctr = pd.crosstab(dg["_biz"], dg["_store_raw"]).reindex(index=["0", ">0", "NA"],
                                                        columns=["0", ">0"]).fillna(0).astype(int)
w("### 3.2 동일 교차표 — `store_cnt_raw`(가맹제외 미적용)\n")
w("| SGIS 사업체 \\ 상가정보 raw | 0 | >0 |")
w("|---|---|---|")
for r in ["0", ">0", "NA"]:
    w(f"| **{r}** | {int(ctr.loc[r,'0']):,} | {int(ctr.loc[r,'>0']):,} |")
w("")

# (a) SGIS=0 & 상가>0
cellA = dg[(dg["_biz"] == "0") & (dg["_store"] == ">0")]
cellNA = dg[(dg["_biz"] == "NA") & (dg["_store"] == ">0")]
cellB = dg[(dg["_biz"] == ">0") & (dg["_store"] == "0")]
w("### 3.3 칸별 분포\n")
w("| 칸 | n | min | p25 | median | p75 | max | mean |")
w("|---|---|---|---|---|---|---|---|")
w(qrow("SGIS=0 & 상가>0 → `store_cnt` 분포", cellA["store_cnt"]))
w(qrow("SGIS=NA & 상가>0 → `store_cnt` 분포", cellNA["store_cnt"]))
w(qrow("SGIS>0 & 상가=0 → `biz_2024` 분포", cellB["biz_2024"]))
w("")
w("**SGIS=0 & 상가>0 격자의 `store_cnt` 도수 (1~15)**\n")
vc = cellA["store_cnt"].value_counts().sort_index()
w("| store_cnt | 격자 수 | 누적비율 |")
w("|---|---|---|")
cum = 0
for k in range(1, 16):
    n = int(vc.get(k, 0))
    cum += n
    w(f"| {k} | {n:,} | {cum/len(cellA):.4f} |")
w(f"| 16+ | {int((cellA['store_cnt'] >= 16).sum()):,} | 1.0000 |")
w("")
w("**SGIS>0 & 상가=0 격자의 `biz_2024` 도수**\n")
vb = cellB["biz_2024"].value_counts().sort_index()
w("| biz_2024 | 격자 수 |")
w("|---|---|")
for k, v in vb.items():
    w(f"| {k} | {v:,} |")
w("")

# (c) 양쪽 >0 상관
both = dg[(dg["_biz"] == ">0") & (dg["_store"] == ">0")].copy()
# scipy 미설치 → Spearman = 동점 평균순위에 대한 Pearson 상관으로 직접 계산
_b = both["biz_2024"].astype(float)
_s = both["store_cnt"].astype(float)
rho = float(np.corrcoef(_b.rank(method="average"), _s.rank(method="average"))[0, 1])
pear = float(np.corrcoef(_b, _s)[0, 1])
_n = len(both)
tstat = rho * math.sqrt((_n - 2) / (1 - rho ** 2))
w("### 3.4 양쪽 0초과 격자의 상관\n")
w(f"- n = {_n:,}")
w(f"- **Spearman ρ = {rho:.4f}** (동점 평균순위 기준. t = {tstat:.1f}, df = {_n-2:,})")
w(f"- (참고) Pearson r = {pear:.4f}")
w("- *scipy 미설치 — ρ 는 순위 Pearson 으로 직접 계산했고 p값은 산출하지 않았다.*")
w("")
bins = [0, 3, 5, 8, 15, 31, 63, 127, 10**9]
labels = ["1–3", "4–5", "6–8", "9–15", "16–31", "32–63", "64–127", "128+"]
both["_bin"] = pd.cut(both["biz_2024"].astype(float), bins=bins, labels=labels,
                      include_lowest=False)
g = both.groupby("_bin", observed=True)["store_cnt"]
w("**SGIS `biz_2024` 구간별 `store_cnt` 통계**\n")
w("| biz_2024 구간 | 격자 수 | store_cnt 평균 | 중앙 | p25 | p75 | store_cnt/biz 평균비 |")
w("|---|---|---|---|---|---|---|")
for lab in labels:
    sub = both[both["_bin"] == lab]
    if not len(sub):
        continue
    ratio = (sub["store_cnt"].astype(float) / sub["biz_2024"].astype(float)).mean()
    w(f"| {lab} | {len(sub):,} | {sub['store_cnt'].mean():.2f} | "
      f"{sub['store_cnt'].median():.1f} | {sub['store_cnt'].quantile(.25):.1f} | "
      f"{sub['store_cnt'].quantile(.75):.1f} | {ratio:.3f} |")
w("")

# =========================================================================== #
# §4 Axis2 재료
# =========================================================================== #
w("---\n\n## §4 Axis 2 재료 — 인허가 기반\n")
raw_permit = pd.read_csv(PERMIT_CSV, encoding="cp949", dtype=str,
                         keep_default_na=False, na_values=[""])
lic = pd.to_datetime(raw_permit["인허가일자"], errors="coerce", format="%Y-%m-%d")
cls = pd.to_datetime(raw_permit["폐업일자"], errors="coerce", format="%Y-%m-%d")
is_closed = raw_permit["영업상태명"].eq("폐업")
is_open = raw_permit["영업상태명"].eq("영업/정상")
REF = PERMIT_REF_DATE

w("### 4.1 기준일 확정\n")
upd = pd.to_datetime(raw_permit["데이터갱신시점"], errors="coerce")
mod = pd.to_datetime(raw_permit["최종수정시점"], errors="coerce")
w("| 후보 | 값 |")
w("|---|---|")
w(f"| `데이터갱신시점` 최대 | {upd.max()} |")
w(f"| `최종수정시점` 최대 | {mod.max()} |")
w(f"| `인허가일자` 최대 | {lic.max().date()} |")
w(f"| `폐업일자` 최대 | {cls.max().date()} |")
w(f"| **채택 기준일** | **{REF.date()}** (= `데이터갱신시점` 최대일) |")
w("")

w("### 4.2 결측·이상값 (자동 수정 없음)\n")
w("| 검사 | 건수 |")
w("|---|---|")
w(f"| 전체 행 | {len(raw_permit):,} |")
w(f"| 영업상태='폐업' | {int(is_closed.sum()):,} |")
w(f"| **폐업 상태인데 폐업일자 결측** | **{int((is_closed & cls.isna()).sum()):,}** |")
w(f"| 영업상태='영업/정상' | {int(is_open.sum()):,} |")
w(f"| 영업 상태인데 폐업일자 존재 | {int((is_open & cls.notna()).sum()):,} |")
w(f"| **인허가일자 결측 (업력 계산 제외 대상)** | **{int(lic.isna().sum()):,}** |")
w(f"| 인허가일자 파싱 실패 | {int((raw_permit['인허가일자'].notna() & lic.isna()).sum()):,} |")
w(f"| 인허가일자 > 기준일 | {int((lic > REF).sum()):,} |")
w(f"| 인허가일자 < 1900-01-01 | {int((lic < pd.Timestamp('1900-01-01')).sum()):,} |")
w(f"| 폐업일자 > 기준일 | {int((cls > REF).sum()):,} |")
w(f"| 폐업일자 < 1900-01-01 | {int((cls < pd.Timestamp('1900-01-01')).sum()):,} |")
w(f"| 폐업일자 < 인허가일자 (역전) | {int((cls.notna() & lic.notna() & (cls < lic)).sum()):,} |")
w(f"| 좌표 결측 | {int(pd.to_numeric(raw_permit['좌표정보(X)'].str.strip(), errors='coerce').isna().sum()):,} |")
w("")
w(f"- 인허가일자 범위: {lic.min().date()} ~ {lic.max().date()}")
w(f"- 폐업일자 범위: {cls.min().date()} ~ {cls.max().date()}")
w("")

# 격자 밖 / 격자 조인 결과
pm_in = pm_j["grid_cd"].notna()
w("### 4.3 격자 조인 결과\n")
w("| 구분 | 건수 |")
w("|---|---|")
w(f"| 좌표 보유 (로더 통과) | {len(permit):,} |")
w(f"| grids.geojson 프레임 격자에 조인 | {int(pm_in.sum()):,} |")
w(f"| 프레임 밖 (대구+2km 버퍼 밖) | {int((~pm_in).sum()):,} |")
sg_in = sg_j["grid_cd"].notna()
w(f"| (상가정보) 좌표 보유 | {len(sangga):,} |")
w(f"| (상가정보) 프레임 조인 | {int(sg_in.sum()):,} |")
w(f"| (상가정보) 프레임 밖 | {int((~sg_in).sum()):,} |")
w("")

# 격자별 집계 = master 컬럼 재확인
w("### 4.4 격자별 집계 컬럼 요약 (`in_daegu=True` 5,974격자)\n")
w("| 컬럼 | 0인 격자 | NaN 격자 | 합계 | min | p25 | median | p75 | max |")
w("|---|---|---|---|---|---|---|---|---|")
for c in ["permit_open_cnt", "permit_closed_cnt", "permit_open_1y", "permit_closed_1y",
          "permit_open_3y", "permit_closed_3y", "permit_age_median",
          "permit_age_p25", "permit_age_p75", "store_cnt", "store_cnt_raw"]:
    s = pd.to_numeric(dg[c], errors="coerce")
    tot = f"{s.sum():,.0f}" if "age" not in c else "—"
    w(f"| `{c}` | {int((s == 0).sum()):,} | {int(s.isna().sum()):,} | {tot} | "
      f"{s.min():.2f} | {s.quantile(.25):.2f} | {s.median():.2f} | "
      f"{s.quantile(.75):.2f} | {s.max():.2f} |")
w("")

# ------------------------------------------------------------------ 연도별
pm = pm_j.loc[pm_in].copy()
pm["open_year"] = pm["lic_date"].dt.year
pm["close_year"] = pm["cls_date"].dt.year

o = (pm.dropna(subset=["open_year"])
       .groupby(["grid_cd", "open_year"]).size().rename("open_cnt"))
c = (pm.loc[pm["is_closed"]].dropna(subset=["close_year"])
       .groupby(["grid_cd", "close_year"]).size().rename("closed_cnt"))
o.index = o.index.set_names(["grid_cd", "year"])
c.index = c.index.set_names(["grid_cd", "year"])
yearly = pd.concat([o, c], axis=1).fillna(0).astype("int64").reset_index()
yearly["year"] = yearly["year"].astype("int64")
yearly = yearly.sort_values(["grid_cd", "year"]).reset_index(drop=True)
yearly.to_parquet(OUT_YEARLY, index=False)

w("### 4.5 연도별 개폐업 LONG 파일\n")
w(f"- 산출: `data_processed/permit_yearly.parquet` — {len(yearly):,}행 "
  f"(격자 × 연도, 개업/폐업 중 하나라도 발생한 조합만)")
w(f"- 컬럼: `grid_cd`(str) · `year`(int) · `open_cnt`(int) · `closed_cnt`(int)")
w(f"- 격자 수 {yearly['grid_cd'].nunique():,} / 연도 범위 {yearly['year'].min()}~{yearly['year'].max()}")
w(f"- `open_cnt` 합 {yearly['open_cnt'].sum():,} / `closed_cnt` 합 {yearly['closed_cnt'].sum():,}")
w("- `open_cnt` 은 현재 상태(영업/폐업)와 무관하게 그 해 인허가된 건수다.\n")

dgset = set(dg["grid_cd"])
yl_dg = yearly[yearly["grid_cd"].isin(dgset)]
tot_all = yearly.groupby("year")[["open_cnt", "closed_cnt"]].sum()
tot_dg = yl_dg.groupby("year")[["open_cnt", "closed_cnt"]].sum()

w("### 4.6 연도별 개폐업 추이 (2015~2026)\n")
w("| 연도 | 개업(프레임 전체) | 폐업(프레임 전체) | 개업(in_daegu) | 폐업(in_daegu) | "
  "개업 전년Δ% | 폐업 전년Δ% |")
w("|---|---|---|---|---|---|---|")
prev_o = prev_c = None
for y in range(2015, 2027):
    oa = int(tot_all["open_cnt"].get(y, 0))
    ca = int(tot_all["closed_cnt"].get(y, 0))
    od = int(tot_dg["open_cnt"].get(y, 0))
    cd = int(tot_dg["closed_cnt"].get(y, 0))
    do = f"{(oa-prev_o)/prev_o*100:+.1f}%" if prev_o else "—"
    dc = f"{(ca-prev_c)/prev_c*100:+.1f}%" if prev_c else "—"
    w(f"| {y} | {oa:,} | {ca:,} | {od:,} | {cd:,} | {do} | {dc} |")
    prev_o, prev_c = oa, ca
w("")
w("*2026년은 기준일(2026-09-07)까지의 부분 연도다. 연 환산하지 않았다.*\n")

w("### 4.7 전 기간 연도별 (1963~2026, 프레임 전체)\n")
w("| 연도 | 개업 | 폐업 |")
w("|---|---|---|")
for y in sorted(tot_all.index):
    w(f"| {int(y)} | {int(tot_all['open_cnt'].get(y,0)):,} | "
      f"{int(tot_all['closed_cnt'].get(y,0)):,} |")
w("")

OUT_MD.write_text("\n".join(L), encoding="utf-8")
print(f"[done] {OUT_MD}")
print(f"[done] {OUT_YEARLY}  ({len(yearly):,} 행)")
