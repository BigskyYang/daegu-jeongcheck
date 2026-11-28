# 🗺️ 대구 상권 지표 검증 및 다축 유형화

**2026 AI Blockchain Challenge in Daegu** 출품작 저장소입니다.
`iM뱅크` 주최 · `대구디지털혁신진흥원` 주관 | 본선 2026.10.22 EXCO

<br>

### 📌 프로젝트 목표

1. 현행 상권 진단 지표가 **실제 상권 변화를 설명하는지 검증**하고, 사전 등록한 기준을 통과한 지표만 채택한다.
2. 상권을 단일 순위로 줄 세우지 않고, **정책 처방이 갈리는 네 개 축**으로 유형화한다.
3. 산출된 유형을 **현행 골목형상점가 조례 요건과 대조**해 제도의 포착 범위를 진단한다.
4. 정책 결정에 개입한 **가정과 산출 근거를 원장에 기록**해 사후 검증을 가능하게 한다.

> **본 프로젝트는 지원 대상을 결정하지 않으며, 정책의 경제적 효과를 예측하지 않는다.**
> 시뮬레이터의 반응 탄력성은 추정치가 아니라 사용자가 입력하는 가정이다.

<br>

---

### 👥 Team Profile
|![재열](https://github.com/JANGJAEYEOL.png)|![호진](https://github.com/권호진username.png)|![수빈](https://github.com/suvinn.png)|![대천](https://github.com/bigskyyang.png)|
|:---:|:---:|:---:|:---:|
|**장재열** <br> [JANGJAEYEOL](https://github.com/JANGJAEYEOL) <br> |**권호진** <br> [hojink1](https://github.com/hojink1) <br> |**송수빈** <br> [suvinn](https://github.com/suvinn) <br> |**양대천** <br> [bigskyyang](https://github.com/bigskyyang) <br> |

<br><br>

---

## 🧱 시스템 구조

```
① 지표 산출 및 검증   ← AI의 중심
      ↓
② 다축 유형화
      ↓
③ 제도 요건 대조 + 배분 시뮬레이션
      ↓
④ 기록 계층 (해시 고정)
```

### 계층 ② — 네 개의 축

| 축 | 구분 | 측정 |
| --- | --- | --- |
| **1. 수요 구조** | 배후 거주형 ↔ 외부 유입형 | 종사자수 ÷ 거주인구 (`emp_2024 / pop_2024`) |
| **2. 전환 단계** | 고착형 ↔ 교체형 ↔ 신생형 | (최근 3년 개업 − 폐업) ÷ 음식 점포수 · 업력·개업비중은 좌표결측 편향으로 제외 |
| **3. 경쟁 압력** | 과당경쟁형 ↔ 공백형 | 점포수 ÷ 주간활동인구(거주인구 + 종사자) · 분모는 pop+emp. pop 단독으로 되돌리면 축 1 과 상관 0.87 로 복귀 |
| **4. 고정비 부담** | 고임대료형 ↔ 저임대료형 | 격자 내 개별공시지가 필지 중앙값 (2026-01-01 기준) |

<br>

---

## 📂 폴더 구조

```
data-analysis/
├── data/            # ⛔ Git 미추적 (원본, 읽기 전용)
├── data_processed/  # ⛔ Git 미추적 (스크립트로 재생성)
├── scripts/         # 파이프라인 (build_master → build_typology 등)
├── tests/
├── docs/            # 데이터 명세·검증·유형화 리포트
└── web/public/data/ # grids.geojson (프론트 전달용)
```

<br>

---

## 📜 협업 규칙

### 데이터 취급

> ⚠️ **원본 데이터는 절대 커밋하지 않는다.**
> SGIS 격자 CSV, SHP, 상가정보 등은 용량이 크고 재배포 조건이 걸린 것도 있다.
> `data/` 전체가 `.gitignore`에 등록되어 있으며, 데이터는 별도 공유 드라이브로 주고받는다.

- 데이터를 추가하면 `docs/DATA.md`에 **출처 · 기준일 · 좌표계 · 행 수**를 함께 기록한다.
- 좌표계는 파일마다 다르다. 변환 없이 결합하지 않는다. (EPSG:5179·5186·5187·5174·4326 혼재, 마스터는 5179로 재투영)
- 결측은 임의로 0으로 채우지 않는다. `NaN`을 유지하고 처리 방식을 코드에 남긴다.

### 브랜치

| 브랜치 | 용도 |
| --- | --- |
| `main` | 항상 동작하는 상태 유지 |
| `feat/이름-작업명` | 기능 작업 (예: `feat/daecheon-axis1`) |
| `fix/이름-작업명` | 수정 |

`main`에 직접 push하지 않고 PR로 병합한다.

### 커밋 메시지

```
type(scope): 내용

예시
feat(typology): 축 1 종사자÷거주인구 산출 로직 추가
fix(preprocess): 500m 격자 부모코드 파싱 인덱스 수정
docs(readme): 데이터 명세 갱신
chore(data): .gitignore에 SHP 확장자 추가
```

| type | 의미 |
| --- | --- |
| `feat` | 기능 추가 |
| `fix` | 버그 수정 |
| `docs` | 문서 |
| `refactor` | 동작 변화 없는 구조 개선 |
| `chore` | 설정, 의존성, 기타 |

### Pull Request

- 제목: `[축2] 업력 중앙값 산출` 처럼 어느 계층·축인지 밝힌다.
- 본문에 **입력 데이터 / 산출물 경로 / 확인한 것 / 확인하지 못한 것**을 적는다.
- 검증되지 않은 가정이 들어갔다면 반드시 PR 본문에 남긴다. 나중에 발표 Q&A에서 그대로 질문이 된다.

<br>

---

## 🗓️ 일정

| 마일스톤 | 기한 | 상태 |
| --- | --- | --- |
| 격자 결합 파이프라인 완성 | 09.10 | ⬜ |
| 축 1~4 산출 완료 | 09.13 | ⬜ |
| 데모 화면 초안 | 09.15 | ⬜ |
| **제안서 제출** | **09.20** | ⬜ |
| 본선 발표 (EXCO) | 10.22 | ⬜ |

<br>

---

## 🗂️ 데이터 현황

<details>
<summary>📘 확보 완료</summary>

| 데이터 | 단위 | 용도 |
| --- | --- | --- |
| SGIS 격자 통계 및 경계 (500m: 인구·사업체·종사자 2018–2024 7개년 / 1km: 인구·가구·주택·사업체·종사자 2024) | 500m·1km 격자 | 축 1·3 |
| 상가(상권)정보 2026.06 (118,357건) | 점포 | 축 2·3 |
| 일반음식점 인허가 (LOCALDATA 표준, 97,096건 · 폐업 포함) | 점포 | 축 2, 지표 검증 |
| 개별공시지가 | 필지→격자 | 축 4 |
| 대구 대규모점포 현황 (232건) | 좌표 | 축 3 |
| 버스정류소·도시철도역 | 좌표 | 축 1 |
| 대구 GIS 건물통합정보 | 건물→격자 | 축 4 |

</details>

<details>
<summary>📙 확보 예정 · 검증 필요</summary>

| 항목 | 필요한 조치 |
| --- | --- |
| 도시철도역 좌표 (94개소) | 주소 지오코딩 |
| 대규모점포 좌표 결측 (~26%) | 지오코딩 (EPSG:5174) |
| 건물통합정보 컬럼 코드북 | A13 = 사용승인일 여부 확인 |
| 9개 구·군 골목형상점가 조례 | 9곳 현행 조문 확인 완료 (2026-09-09) — `docs/ORDINANCE_REGISTRY.md` |

</details>

<br>

---

## ⚙️ 시작하기

```bash
git clone https://github.com/challenge-typology/data-analysis.git
cd data-analysis

python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

데이터는 공유 드라이브에서 내려받아 `data/raw/`에 배치한다. 경로 구조는 `docs/DATA.md` 참고.

<br>

---

## 🧪 데이터 분석 파트

> 이 절은 데이터 분석 파트의 **확정 전제·문서·재현 절차**를 한곳에 모은 것이다.
> 위 절들과 서술이 갈리면 이 절과 `docs/` 의 값이 기준이다. 수치는 전부 `docs/` 에서 확인한 값이며,
> 문서 간 값이 다른 경우 범위(scope)를 함께 밝혔다.

### 3.1 확정 사항

- **격자 기준 단위 = SGIS 500m 표준격자.** 위경도를 잘라 만든 격자와는 `grid_cd` 조인이 불가능하다.
  500m 경계 `GRID_CD` ↔ 격자통계 CSV 2번째 필드 조인율은 2018·2024 모두 100%.
- **`analysis_target` = `in_daegu == True & store_cnt >= 10` → 833격자.** 이 833격자가 대구 점포의
  97.95% (`store_cnt` 합계 기준)를 담는다. 비타깃 격자는 삭제하지 않고 `analysis_target=False` 로 유지.
- **8유형 구조 = 1단계 분류 + 2단계 정렬.** 1단계는 Axis 1·3·4 를 각각 중앙값으로 2분할(2³=8유형),
  2단계는 Axis 2(최근 3년 개폐업 동태)로 유형 내 순위만 매긴다. Axis 2 는 분류에 쓰지 않는다.
- **Axis 3 의 분모는 `pop + emp` 다.** `store / pop` 으로 되돌리면 Axis 1 과 분모를 공유해
  Spearman ρ 가 0.4794 → **0.8686** 으로 복귀하고 8유형 중 하나가 30격자 미만으로 붕괴한다.
  경위는 `docs/TYPOLOGY.md` §2 — 되돌리지 말 것.
- **실제 보유 점 데이터 = 상가정보 118,357건 / 일반음식점 인허가 97,096건.** 그 외 인허가 업종은 없다.
- **결측은 0으로 채우지 않고 NaN 으로 유지한다.** SGIS 격자 통계값의 `0` 은 실제 0 과 iLBA 마스킹
  (인구<5, 사업체·종사자<3 을 0 또는 5/3 으로 확률 대체)이 섞여 있어 구분 불가다. 절대 카운트를 신뢰하지 않는다.

### 3.2 문서 지도 (`docs/` 12종)

| 구분 | 문서 | 내용 · 언제 읽는가 |
|---|---|---|
| 기준 | `DATA_INVENTORY.md` | `data/` 전체 인벤토리·커버리지 매트릭스·확인필요(C-1~C-22). 데이터를 새로 붙일 때, "이 값이 어디서 왔나" 물을 때 — 1차 문서 |
| 기준 | `SGIS_CODEBOOK.md` | 통계항목 코드·iLBA 마스킹 규칙·격자코드 체계·공식 좌표계(5179). SGIS 값 해석·0 처리·격자코드 파싱 전에 |
| 검증·진단 | `NOISE_DIAGNOSTIC.md` | 500m 통계값 노이즈 크기(σ≈0.92)·0값 왜곡의 상한 실측. 절대 카운트를 쓰려 할 때, 구간화 폭을 정할 때 |
| 검증·진단 | `PANEL_VALIDITY.md` | 사업체·종사자 2018→2024 커버리지 비대칭(2019→2020 계단식 +13.4%). SGIS 7개년을 시계열 축으로 쓸지 판단할 때 |
| 검증·진단 | `CRS_REVALIDATION.md` | 대구+2km 프레임으로 다시 한 좌표계 검증(세션 ② 프레임 무효 정정). 공간 데이터 재투영·좌표계 신뢰도 확인할 때 |
| 검증·진단 | `GEOMETRY_REPORT.md` | 대구 클리핑 절차·`grids.geojson` 사양(8,692셀). 격자 프레임·`in_daegu` 정의 확인 시 (§4 POI CRS 표는 무효 → CRS_REVALIDATION) |
| 파이프라인 산출물 | `MASTER_TABLE.md` | `master.parquet` 컬럼 사전·빌드 검증·`analysis_target` 후보 비교·C-15 교차표. 마스터 컬럼·결측 의미를 볼 때 |
| 파이프라인 산출물 | `AXIS2_SOURCE.md` | 인허가 집계 정의·기준일(2026-09-07)·좌표결측 편향 진단. Axis 2 를 다루거나 개폐업 수를 인용할 때 |
| 파이프라인 산출물 | `TYPOLOGY.md` | 축 정의·임계값 설계·8유형 라벨·Axis 2 정렬·한계 10항. 유형화 관련 모든 질문의 1차 문서 |
| 조례 (본선 연기) | `ORDINANCE_REGISTRY.md` | 대구 9개 구·군 골목형상점가 조례 현행 정량 규칙·기존 주장 검증표. 관할별 기준값·출처를 인용할 때 |
| 조례 (본선 연기) | `ORDINANCE_ENGINE_SPEC.md` | 조례 사전검토 엔진 MVP 설계(동구·중구, Conditional Go). 엔진 구현 착수 시 — 500m 유형화·스코어와 분리된 트랙 |

**조례 2종은 본선 연기 항목이다.** 파일은 이동하지 않으며, 위 구분은 문서 안에서만의 묶음이다.

### 3.3 디렉터리와 git 추적 여부

| 디렉터리 | git 추적 | 비고 |
|---|---|---|
| `data/` | **미추적** (`.gitignore` `/data/`) | 원본. 읽기 전용, 공유 드라이브로 주고받음 |
| `data_processed/` | **전부 미추적** (`.gitignore` `/data_processed/`) | 스크립트로 재생성. 현재 예외 없이 전량 미커밋 |
| `scripts/` | 추적 | `build_master.py` · `point_data_diag.py` · `build_typology.py` · `panel_validity_diag.py` · `prepare_ordinance_mvp_data.py` |
| `tests/` | 추적 | `test_ordinance_data.py` |
| `docs/` | 추적 | 위 12종 리포트 |
| `web/` | 추적 | `web/public/data/grids.geojson` (프론트 전달용) |

### 3.4 재현 방법

```bash
# 콘솔이 cp949 → 한글 stdout 깨짐 방지
export PYTHONIOENCODING=utf-8

python scripts/build_master.py       # master.parquet + build_master_report.json
python scripts/point_data_diag.py    # permit_yearly.parquet + point_data_diag.md
python scripts/build_typology.py     # typology.parquet + typology_report.json
# (조례) python scripts/prepare_ordinance_mvp_data.py  → ordinance_*.parquet / ordinance_rules.json  — 본선 연기
```

환경: Python 3.14 / pandas 3.0.5 / geopandas 1.1.4 / shapely 2.1.2 / pyogrio 0.13.0 / pyarrow (Parquet 입출력).

### 3.5 주요 수치 (제안서·발표 인용용)

| 수치 | 값 | 출처 |
|---|---|---|
| 격자 조인율 (2018·2024) | 100% | `DATA_INVENTORY.md` §A.2 |
| `in_daegu` 격자 | 5,974 | `GEOMETRY_REPORT.md` §2.2 · `DATA_INVENTORY.md` §C-14 |
| `analysis_target` 격자 | 833 (`store_cnt` 포함률 97.95%) | `MASTER_TABLE.md` §6.3 · `TYPOLOGY.md` §1 |
| 최근 3년 개·폐업 (`analysis_target` 833 합계) | 개업 7,664 · 폐업 9,915 · 순증 **−2,251** | `TYPOLOGY.md` §9.1 |
| Axis 2 중앙값 | 8유형 전부 음수 (전 유형 순감) | `TYPOLOGY.md` §9.1 |
| 8유형별 격자 수 (유형 1~8) | 146 · 129 · 57 · 82 · 80 · 59 · 131 · 144 | `TYPOLOGY.md` §7.2 · §8.1 |
| 축 상관 ρ | ρ(A1,A3)=0.4794 · ρ(A1,A4)=−0.0154 · ρ(A3,A4)=+0.0409 | `TYPOLOGY.md` §7.1 |

**조례 관할별 정량 기준 요약** (`ORDINANCE_REGISTRY.md` §2, 면적은 모두 2,000㎡ 이내 기준)

| 관할 | 점포 수 기준 |
|---|---|
| 중구 · 군위군 | 15개 (용도지역 구분 없음) |
| 남구 | 15개 + 2,000㎡ 초과 시 300㎡당 1개 |
| 북구 · 달서구 | 상업 20개 · 비상업 15개 |
| 달성군 | 상업 25개 · 비상업 20개 |
| 서구 | 상업 20개 · 비상업 15개 (+ 3,000/4,000㎡ 명시표) |
| 동구 | 2,000/3,000/4,000㎡ = 15/23/30개 (용도 구분 없는 배수형) |
| 수성구 | 2,000/3,000/4,000㎡ = 20/30/40개 |
| (상위 시행령 기본값) | 2,000㎡ 이내 30개 — 장관 협의 조례가 달리 정하면 대체됨 |

### 3.6 진행 상황

**완료**

- [x] 데이터 인벤토리 (`DATA_INVENTORY.md`)
- [x] SGIS 코드북 — 마스킹 규칙·CRS 확정 (`SGIS_CODEBOOK.md`)
- [x] `9023년_*` = `2023` 오타 확정, 제외 방침 (C-1)
- [x] 대구 클리핑 격자 프레임 (`web/public/data/grids.geojson`, `GEOMETRY_REPORT.md`)
- [x] POI/공간데이터 CRS 검증 + 재검증 (`CRS_REVALIDATION.md`)
- [x] 통계 CSV long→wide 병합 → `data_processed/master.parquet` (`MASTER_TABLE.md`)
- [x] 점 데이터 조인 (상가정보 118,357 · 인허가 97,096) — C-15 해소
- [x] `analysis_target` 기준 확정 = `in_daegu & store_cnt >= 10` (833격자)
- [x] 상권 유형화 8유형 + Axis 2 유형 내 정렬 → `data_processed/typology.parquet` (`TYPOLOGY.md`)

**미착수 · 미추진**

- [ ] 도시철도역 94 + 대규모점포 61 주소 지오코딩
- [ ] 우선순위 스코어 (가중합·캐시백 배분) — 미착수. 유형화까지만 완료
- [ ] React용 JSON 생성
- 조례 사전검토 엔진 (`ORDINANCE_ENGINE_SPEC.md`) — **본선 연기.** 500m 유형화·스코어와 별도 트랙
- DIP 빅데이터활용센터 카드 데이터 — **미추진.** 격자 단위 반출 불가(동 단위 이상만 가능)로 현재 설계에 사용할 수 없다
