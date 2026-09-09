# -*- coding: utf-8 -*-
"""PANEL_VALIDITY 진단 — master.parquet 읽기 전용. 보정/유형화/스코어 없음.
산출: docs/PANEL_VALIDITY.md 의 표. 실행:  PYTHONIOENCODING=utf-8 python scripts/panel_validity_diag.py
결과는 stdout 으로만 출력한다(파일 쓰기 없음)."""
import os
import pandas as pd
import numpy as np
import io

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
df = pd.read_parquet(os.path.join(_ROOT, 'data_processed', 'master.parquet'))
YEARS = list(range(2018, 2025))
TRANS = list(zip(YEARS[:-1], YEARS[1:]))
out = io.StringIO()
P = lambda *a: print(*a, file=out)

def counts(s):
    """NaN / ==0 / >0 을 분리해서 센다."""
    n = len(s)
    n_nan = int(s.isna().sum())
    n_zero = int((s == 0).sum())
    n_pos = int((s > 0).sum())
    return n, n_nan, n_zero, n_pos

# ---------------------------------------------------------------- 1
P("## 1. 연도별 biz/emp/pop 보유 격자 수 (결측/0/>0 분리)\n")
for label, sub in [("전체 격자 (8,692)", df), ("in_daegu=True (5,974)", df[df.in_daegu == True])]:
    P(f"### {label}")
    for var in ["biz", "emp", "pop"]:
        P(f"\n**{var}** — 연도 / 결측(NA) / ==0 / >0 / 전년대비 >0 증감 / 증감률")
        prev = None
        for y in YEARS:
            n, nn, nz, npos = counts(sub[f"{var}_{y}"])
            if prev is None:
                P(f"{y} | {nn} | {nz} | {npos} | — | —")
            else:
                d = npos - prev
                r = d / prev * 100 if prev else float('nan')
                P(f"{y} | {nn} | {nz} | {npos} | {d:+d} | {r:+.1f}%")
            prev = npos
    P("")

# ---------------------------------------------------------------- 2 & 3
def freq_table(s, keys=(3, 5, 8)):
    s = s.dropna()
    vc = s.value_counts().sort_index()
    total = int(vc.sum())
    rows = []
    for v, c in vc.items():
        rows.append((int(v), int(c), c / total * 100))
    key_share = {k: (int(vc.get(k, 0)), vc.get(k, 0) / total * 100 if total else 0.0) for k in keys}
    return total, rows, key_share

P("\n## 2. 신규 등장 격자 (t: 결측 또는 0  →  t+1: >0)\n")
for var in ["biz"]:
    for a, b in TRANS:
        sa, sb = df[f"{var}_{a}"], df[f"{var}_{b}"]
        was_absent = sa.isna() | (sa == 0)
        from_nan = sa.isna() & (sb > 0)
        from_zero = (sa == 0) & (sb > 0)
        new = was_absent & (sb > 0)
        P(f"### {a}→{b}  신규 등장 = {int(new.sum())}  (결측→>0: {int(from_nan.sum())} / 0→>0: {int(from_zero.sum())})")
        # biz 값 도수분포
        tot, rows, ks = freq_table(sb[new])
        P(f"신규격자 {var}_{b} 도수분포 (n={tot}):")
        P("  " + ", ".join(f"{v}:{c}({p:.1f}%)" for v, c, p in rows[:25]))
        P(f"  3·5·8 비중: 3={ks[3][0]}({ks[3][1]:.1f}%)  5={ks[5][0]}({ks[5][1]:.1f}%)  8={ks[8][0]}({ks[8][1]:.1f}%)  → 합 {ks[3][1]+ks[5][1]+ks[8][1]:.1f}%")
        # emp 값 도수분포 (같은 격자)
        etot, erows, eks = freq_table(df.loc[new, f"emp_{b}"])
        P(f"동일 격자 emp_{b} 도수분포 (n={etot}):")
        P("  " + ", ".join(f"{v}:{c}({p:.1f}%)" for v, c, p in erows[:25]))
        eabs = int(df.loc[new, f"emp_{b}"].isna().sum()); ez = int((df.loc[new, f"emp_{b}"] == 0).sum())
        P(f"  emp 결측: {eabs}  emp==0: {ez}")
        # in_daegu 내역
        nd = new & (df.in_daegu == True)
        P(f"  이 중 in_daegu=True: {int(nd.sum())}")
        P("")

P("\n## 3. 소멸 격자 (t: >0  →  t+1: 결측 또는 0)\n")
P("전이 | 소멸 총계 | >0→결측 | >0→0 | (참고) 신규 등장 | 신규/소멸 배율")
for var in ["biz"]:
    for a, b in TRANS:
        sa, sb = df[f"{var}_{a}"], df[f"{var}_{b}"]
        gone = (sa > 0) & (sb.isna() | (sb == 0))
        to_nan = (sa > 0) & sb.isna()
        to_zero = (sa > 0) & (sb == 0)
        new = (sa.isna() | (sa == 0)) & (sb > 0)
        ratio = new.sum() / gone.sum() if gone.sum() else float('inf')
        P(f"{a}→{b} | {int(gone.sum())} | {int(to_nan.sum())} | {int(to_zero.sum())} | {int(new.sum())} | {ratio:.1f}x")

# ---------------------------------------------------------------- 4
P("\n\n## 4. 총량(값 합계) 대조 — NaN 제외 합\n")
for label, sub in [("전체 격자", df), ("in_daegu=True", df[df.in_daegu == True])]:
    P(f"### {label}")
    P("연도 | biz 합 | vs2018 | emp 합 | vs2018 | pop 합 | vs2018")
    base = {v: sub[f"{v}_2018"].sum() for v in ["biz", "emp", "pop"]}
    for y in YEARS:
        cells = []
        for v in ["biz", "emp", "pop"]:
            tot = int(sub[f"{v}_{y}"].sum())
            r = (tot - base[v]) / base[v] * 100 if base[v] else float('nan')
            cells.append(f"{tot} | {r:+.1f}%")
        P(f"{y} | " + " | ".join(cells))
    P("")

# ---------------------------------------------------------------- 5
P("\n## 5. 2018년 biz>0 이었던 격자 부분집합의 연도별 추이\n")
for label, sub in [("전체 격자", df), ("in_daegu=True", df[df.in_daegu == True])]:
    mask = sub["biz_2018"] > 0
    ss = sub[mask]
    P(f"### {label} — 기준 부분집합 격자 수 = {int(mask.sum())}")
    P("연도 | biz 합 | vs2018 | 그 중 biz>0 유지 격자 | biz 결측 | biz==0 | emp 합 | vs2018")
    b0 = ss["biz_2018"].sum(); e0 = ss["emp_2018"].sum()
    for y in YEARS:
        bs = int(ss[f"biz_{y}"].sum()); es = int(ss[f"emp_{y}"].sum())
        br = (bs - b0) / b0 * 100 if b0 else float('nan')
        er = (es - e0) / e0 * 100 if e0 else float('nan')
        keep = int((ss[f"biz_{y}"] > 0).sum())
        na = int(ss[f"biz_{y}"].isna().sum()); z = int((ss[f"biz_{y}"] == 0).sum())
        P(f"{y} | {bs} | {br:+.1f}% | {keep} | {na} | {z} | {es} | {er:+.1f}%")
    P("")

# ---------------------------------------------------------------- 6
P("\n## 6. 외부 대조 기준\n")
sub = df[df.in_daegu == True]
P(f"master in_daegu=True biz_2024 합계 = {int(sub['biz_2024'].sum())}")
P(f"master in_daegu=True emp_2024 합계 = {int(sub['emp_2024'].sum())}")
P("SGIS 행정구역 통계 2025년기준_2024년 (SIDO_CD=22 대구광역시):")
P("  to_fa_010 총사업체수 = 260,331")
P("  to_em_020 총종사자수 = 994,179")
P("  파일: data/국가데이터처_SGIS 행정구역 통계 및 경계_1KM_.../4.2024년 행정구역 통계(사업체,종사자)/2025년기준_2024년_산업분류별(11차_대분류)_총괄{사업체수,종사자수}.csv")
P("  → 2024 단일 연도만 존재. 2018~2024 연도별 공식 시계열은 data/ 에 없음.")

print(out.getvalue())
