# 🗺️ 대구 정Check — 격자 상권 유형화와 정책 검토

**2026 AI Blockchain Challenge in Daegu** 출품작 저장소입니다.
`iM뱅크` 주최 · `대구디지털혁신진흥원` 주관 | 본선 2026.10.22 EXCO

<br>

### 📌 무엇을 하는가

1. SGIS **500m 격자**를 기본 단위로 인구·사업체·종사자·점포·인허가·공시지가를 결합한 **마스터 테이블**을 만든다.
2. 상권을 단일 순위로 줄 세우지 않고, **네 개 축**으로 **8유형**으로 나눈다.
3. 유형과 축을 근거로 **대구로페이 추가 캐시백(0 / 3 / 5%p) 배분 시나리오**를 계산한다.
4. 웹 시연 **정Check**에서 정책 질문을 받으면 AI(Claude)가 분석 계획을 세우고, 승인 후 실제 격자 데이터로
   보고서·그래프·지도·표를 만든다.

> **본 프로젝트는 지원 대상을 결정하지 않으며, 정책의 경제적 효과를 예측하지 않는다.**
> 결과는 **우선 검토 후보**이고, 결제 규모는 실제 결제액이 아닌 **대리지표**(가맹 가능 점포 수)다.

<br>

---

### 👥 Team Profile
|![재열](https://github.com/JANGJAEYEOL.png)|![호진](https://github.com/hojink1.png)|![수빈](https://github.com/suvinn.png)|![대천](https://github.com/bigskyyang.png)|
|:---:|:---:|:---:|:---:|
|**장재열** <br> [JANGJAEYEOL](https://github.com/JANGJAEYEOL) <br> |**권호진** <br> [hojink1](https://github.com/hojink1) <br> |**송수빈** <br> [suvinn](https://github.com/suvinn) <br> |**양대천** <br> [bigskyyang](https://github.com/bigskyyang) <br> |

<br><br>

---

## 🧱 시스템 구조

```
data/ (원본, 읽기 전용 · 미추적)
  │
  ├─ scripts/build_master.py      → data_processed/master.parquet      격자 마스터 (8,692격자)
  ├─ scripts/point_data_diag.py   → data_processed/permit_yearly.parquet 인허가 연도별 집계
  ├─ scripts/build_typology.py    → data_processed/typology.parquet    4축 · 8유형
  ├─ scripts/build_allocation.py  → data_processed/allocation.parquet  0/3/5%p 배분 시나리오
  └─ scripts/export_web_data.py   → web/public/data/*.json             프론트 전달용 정적 JSON
                                          │
                                          ▼
                                   web/ 정Check 시연
                                   ├─ React 화면 (web/src)
                                   └─ AI 서버 (web/ai, Vite dev 서버에 붙는 /api/ai/*)
```

- **격자 프레임**: 대구 중심점 기준 5,974격자 + 2km 버퍼 = **8,692격자** (`web/public/data/grids.geojson`, EPSG:4326).
  원 좌표계는 EPSG:5179.
- **분석 대상** (`analysis_target`) = `in_daegu && store_cnt >= 10` → **833격자**. 대구 점포의 97.95%를 담는다.
  대상이 아닌 격자도 지우지 않고 `analysis_target=False`로 둔다.

### 네 개의 축

| 축 | 정의 | 역할 |
| --- | --- | --- |
| **1. 수요 구조** | 2024년 종사자 수 ÷ 2024년 거주인구 (`emp_2024 / pop_2024`) | 유형 구분 |
| **2. 개·폐업 흐름** | (최근 3년 음식점 개업 − 폐업) ÷ 음식 점포 수 | 같은 유형 안의 정렬 (분류에는 쓰지 않음) |
| **3. 경쟁 압력** | 점포 수 ÷ (2024년 거주인구 + 2024년 종사자 수) | 유형 구분 · 압박 등급 |
| **4. 고정비 부담** | 격자 내 개별공시지가 필지 중앙값 (원/㎡, 2026-01-01 기준) | 유형 구분 · 압박 등급 |

- 축 1·3·4를 각각 **중앙값**으로 2분할해 2³ = **8유형**을 만든다. 유형이 확정된 격자는 828개다
  (5개는 축 값이 없어 유형 미확정).
- 축 3의 분모는 `pop`이 아니라 `pop + emp`다. `store / pop`으로 두면 축 1과 분모를 공유해
  Spearman ρ가 0.4794에서 **0.8686**으로 올라간다 (`docs/TYPOLOGY.md` §2).
- 축 2가 관측되지 않은 격자(분석 대상 중 84개)는 **0으로 채우지 않고 값 없음**으로 둔다.

### 8유형과 압박 등급

| 유형 | 이름 | 격자 수 | 압박 등급 |
| --- | --- | ---: | --- |
| 1 | 주거 배후 저비용 안정형 | 146 | 0 (압박 없음) |
| 2 | 주거 배후 고지가 여유형 | 129 | 1 |
| 3 | 생활 골목 과밀형 | 57 | 1 |
| 4 | 주거 상업 과밀 고비용형 | 82 | **2 (과밀 & 고정비)** |
| 5 | 산업 배후 저비용형 | 80 | 0 (압박 없음) |
| 6 | 업무지구 저밀형 | 59 | 1 |
| 7 | 외곽 소규모 결절형 | 131 | 1 |
| 8 | 도심 핵심 상권형 | 144 | **2 (과밀 & 고정비)** |

압박 등급 = [경쟁 압력 高] + [고정비 부담 高]의 개수. **수요 구조(축 1)는 쓰지 않는다** — 압박의 크기가 아니라 상권의 성격이기 때문이다.

### 캐시백 배분 시나리오 (`docs/ALLOCATION.md`)

- 예산 = 발행 3,000억 원 × 3%p = **90억 원** (시나리오이며 실제 대구시 예산·집행액이 아니다).
- 격자별 추가 캐시백은 **0 / 3 / 5%p 세 값뿐**이다. 대구 전체가 받는 비수도권 기준 13% 위에서, 취약 격자에
  인구감소지역 수준인 15%를 적용하는 구성이다.
- 배정 순서: 압박 등급 2 격자 중 같은 유형 안에서 축 2 하위 25%(`q_fixed = 0.25`)에 **5%p를 먼저 고정**하고,
  남은 예산으로 3%p 범위를 정한다. 축 2가 관측되지 않은 격자는 3%p만 받고 5%p 대상에서는 빠진다.

| 정책 | 내용 | 결과 (분석 대상 833격자) |
| --- | --- | --- |
| A 현행 일괄 | 추가 캐시백 없음 | 0%p 833 |
| B 균등 배분 | 전 격자 +3%p | 3%p 833 · 88.12억 원 사용 |
| **C 우선순위 차등** | 압박 등급 + 유형 내 축 2 순위 | **5%p 56 · 3%p 651 · 0%p 126** · 90.0억 원 사용 |

정책 C에서는 유형 8(도심 핵심 상권형)이 배정 예산의 **42.24%**를 가져간다. 그 격자에 소상공인 점포가 가장 많기 때문이며,
유형을 임의로 골라 조정하지 않았다.

### 웹 시연 — 정Check (`web/`)

- 흐름: 정책 탐색 → 분석 계획 확인 → 분석 실행 → 결과 검토(보고서·그래프·지도·표·새 자료) → 내보내기(CSV·Markdown·JSON).
- AI 모드 (`web/.env.local`의 `VITE_AI_MODE`)

  | 모드 | 동작 |
  | --- | --- |
  | `mock` (기본) | `web/src/ai/fixtures/`의 이벤트 재생. 실제 데이터로 계산한 값이며 API 키가 필요 없다 |
  | `replay` | `web/public/ai-recordings/`의 녹화본 재생 |
  | `live` | `web/ai/` 서버가 Claude(`claude-opus-5`)를 호출해 계획·실행을 SSE로 보낸다 |

- AI 서버(`web/ai/`)는 Vite 플러그인이라 `npm run dev`에서만 붙는다. 모델은 정해진 도구로만 데이터에 접근한다:
  `get_data_inventory` · `get_field_catalog` · `get_data_limitations` · `aggregate_grids` · `list_grids` ·
  `compute_axis` · `build_chart` · `build_map` · `build_table` · `submit_plan` · `submit_report`.
- 계획서의 축 수식(`formula_display`)과 보고서 수치는 서버가 만들거나 도구 결과와 대조한다. FE↔AI 계약은 `docs/AI_HANDOFF.md`.

<br>

---

## 📂 폴더 구조

```
data-analysis/
├── data/                 # ⛔ Git 미추적 (원본, 읽기 전용)
├── data_processed/       # ⛔ Git 미추적 (스크립트로 재생성) — ordinance_rules.json 만 추적
├── scripts/              # 데이터 파이프라인
├── tests/                # 파이프라인·웹 데이터 검증
├── docs/                 # 데이터 명세·검증·유형화·배분·AI 연동 문서
└── web/
    ├── public/data/      # 프론트 전달용 정적 JSON (grids · typology · metrics · allocation · meta · raw_inventory)
    ├── src/              # React 화면
    ├── ai/               # AI 서버 (에이전트 루프 · 도구 · 스키마 · 지식 파일 · 테스트)
    └── scripts/          # mock 픽스처 생성 · 도구 스키마 점검
```

<br>

---

## ⚙️ 시작하기

### 웹 시연

```bash
git clone https://github.com/challenge-typology/data-analysis.git
cd data-analysis/web
npm install
cp .env.example .env.local     # 기본 VITE_AI_MODE=mock
npm run dev                    # http://localhost:5173
```

`live` 모드는 `web/.env.local`에 `ANTHROPIC_API_KEY`가 필요하다. 이 키에는 `VITE_` 접두사를 붙이지 않는다(브라우저에 노출됨).

```bash
npm run build      # 프로덕션 빌드
npm run lint       # oxlint
npm run test:ai    # AI 서버 테스트 (node --test)
```

### 데이터 파이프라인

원본 데이터는 공유 드라이브에서 받아 `data/`에 둔다. 파일 목록과 인코딩·좌표계는 `docs/DATA_INVENTORY.md` 참고.

```bash
pip install pandas numpy geopandas shapely pyogrio pyarrow
export PYTHONIOENCODING=utf-8      # 콘솔이 cp949 이면 한글 stdout 이 깨진다

python scripts/build_master.py        # master.parquet + build_master_report.json
python scripts/point_data_diag.py     # permit_yearly.parquet + point_data_diag.md
python scripts/build_typology.py      # typology.parquet + typology_report.json
python scripts/build_allocation.py    # allocation.parquet + allocation_report.json
python scripts/export_web_data.py     # web/public/data/{typology,metrics,allocation,meta}.json
python scripts/export_raw_inventory.py  # web/public/data/raw_inventory.json (보유 자료 트리)

python -m unittest discover -s tests
```

환경: Python 3.14 / pandas 3.0.5 / geopandas 1.1.4 / shapely 2.1.2 / pyogrio 0.13.0.
`export_web_data.py`는 같은 입력이면 바이트 단위로 같은 JSON을 만든다(테스트에서 SHA-256으로 확인).

<br>

---

## 📜 협업 규칙

### 데이터 취급

> ⚠️ **원본 데이터는 절대 커밋하지 않는다.**
> SGIS 격자 CSV, SHP, 상가정보 등은 용량이 크고 재배포 조건이 걸린 것도 있다.
> `data/` 전체가 `.gitignore`에 등록되어 있으며, 데이터는 별도 공유 드라이브로 주고받는다.

- 데이터를 추가하면 `docs/DATA_INVENTORY.md`에 **출처 · 기준일 · 좌표계 · 행 수**를 함께 기록한다.
- 좌표계는 파일마다 다르다. 변환 없이 결합하지 않는다. (EPSG:5179·5186·5187·5174·4326 혼재, 마스터는 5179로 재투영)
- 결측은 임의로 0으로 채우지 않는다. `NaN`을 유지하고 처리 방식을 코드에 남긴다.
- SGIS 격자 통계의 `0`은 실제 0과 마스킹된 소규모 값(인구<5, 사업체·종사자<3)이 섞여 있어 구분할 수 없다.
  절대 카운트를 신뢰하지 않는다 (`docs/SGIS_CODEBOOK.md` §2).

### 브랜치

| 브랜치 | 용도 |
| --- | --- |
| `main` | 항상 동작하는 상태 유지 |
| `feat/작업명` | 기능 작업 (예: `feat/web`, `feat/ai-agent`) |
| `fix/작업명` | 수정 |

`main`에 직접 push하지 않고 PR로 병합한다.

### 커밋 메시지

```
type(scope): 내용

예시
feat(typology): 축 1 종사자÷거주인구 산출 로직 추가
fix(web): 보고서 마크다운 표를 표로 렌더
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
- 검증되지 않은 가정이 들어갔다면 반드시 PR 본문에 남긴다.

<br>

---

## 🗂️ 데이터

| 데이터 | 기준 | 단위 | 쓰는 곳 |
| --- | --- | --- | --- |
| SGIS 격자 통계·경계 (500m: 인구·사업체·종사자 2018–2024 / 1km: 인구·가구·주택·사업체·종사자 2024) | 2018–2024 | 500m·1km 격자 | 500m 통계 → 축 1·3 · 500m 경계 → 격자 프레임 |
| 상가(상권)정보 (118,357건) | 2026-06-30 | 점포 | 축 3, 가맹 가능 점포 수 |
| 일반음식점 인허가 (LOCALDATA 표준, 97,096건 · 폐업 포함) | 2026-09-07 | 점포 | 축 2 |
| 개별공시지가 | 2026-01-01 | 필지 → 격자 | 축 4 |
| 대구 대규모점포 현황 (232건) | — | 점포 | 가맹 가능 점포 수 (백화점·대형마트·복합쇼핑몰·쇼핑센터만 제외, 전통시장은 포함) |
| 버스정류소 · 도시철도역 · 대구 GIS 건물통합정보 | — | 좌표·건물 | 보유 자료 (현재 산출물에는 미사용) |

실제 대구로페이 결제 데이터는 없다. 결제 규모는 가맹 가능 점포 수를 대리지표로 쓴 값이다.

<br>

---

## 📚 문서 (`docs/`)

| 구분 | 문서 | 내용 |
|---|---|---|
| 기준 | `DATA_INVENTORY.md` | `data/` 전체 인벤토리·커버리지·확인 필요 항목(C-1~C-22). 1차 문서 |
| 기준 | `SGIS_CODEBOOK.md` | 통계항목 코드·마스킹 규칙·격자코드 체계·공식 좌표계(5179) |
| 검증·진단 | `NOISE_DIAGNOSTIC.md` | 500m 통계값 노이즈 크기(σ≈0.92)·0값 왜곡의 상한 |
| 검증·진단 | `PANEL_VALIDITY.md` | 사업체·종사자 2018→2024 커버리지 비대칭(2019→2020 계단식 +13.4%) |
| 검증·진단 | `CRS_REVALIDATION.md` | 대구+2km 프레임 좌표계 재검증 |
| 검증·진단 | `GEOMETRY_REPORT.md` | 대구 클리핑 절차·`grids.geojson` 사양 |
| 파이프라인 | `MASTER_TABLE.md` | `master.parquet` 컬럼 사전·빌드 검증·`analysis_target` 기준 비교 |
| 파이프라인 | `AXIS2_SOURCE.md` | 인허가 집계 정의·기준일·좌표 결측 편향 |
| 파이프라인 | `TYPOLOGY.md` | 축 정의·임계값·8유형 라벨·축 2 정렬·한계 |
| 파이프라인 | `ALLOCATION.md` | 예산·대리지표·압박 등급·0/3/5%p 배정 순서·민감도 |
| 웹 | `WEB_DATA.md` | `web/public/data/` JSON 스키마·검증 |
| 웹 | `DEMO_UX_SPEC.md` | 정Check 화면 흐름·컴포넌트 규칙 |
| 웹 | `AI_HANDOFF.md` | FE↔AI 서버 계약 (SSE 이벤트·계획·결과물) |
| 웹 | `AI_PART_STATUS.md` | AI 서버 작업 기록·실측·결정 사항 |
| 조례 | `ORDINANCE_REGISTRY.md` | 대구 9개 구·군 골목형상점가 조례 정량 규칙 |
| 조례 | `ORDINANCE_ENGINE_SPEC.md` | 조례 사전검토 엔진 설계 (입력 데이터 준비: `scripts/prepare_ordinance_mvp_data.py`) |

<br>

---

## 📊 주요 수치

| 수치 | 값 | 출처 |
|---|---|---|
| 격자 조인율 (2018·2024) | 100% | `DATA_INVENTORY.md` §A.2 |
| 전체 / 대구 내부 / 분석 대상 격자 | 8,692 / 5,974 / 833 | `GEOMETRY_REPORT.md` · `MASTER_TABLE.md` |
| 최근 3년 개·폐업 (분석 대상 합계) | 개업 7,664 · 폐업 9,915 · 순증 **−2,251** | `TYPOLOGY.md` §9.1 |
| 축 2 중앙값 | 8유형 전부 음수 (전 유형 순감) | `TYPOLOGY.md` §9.1 |
| 축 상관 ρ | ρ(A1,A3)=0.4794 · ρ(A1,A4)=−0.0154 · ρ(A3,A4)=+0.0409 | `TYPOLOGY.md` §7.1 |
| 정책 C 배분 | 5%p 56 · 3%p 651 · 0%p 126격자 / 90억 원 | `ALLOCATION.md` |
| 정책 C 적용 점포 | 114,140개 중 108,873개 (95.39%) | `web/public/data/meta.json` |

<details>
<summary>조례 관할별 정량 기준 (<code>ORDINANCE_REGISTRY.md</code> §2, 면적은 모두 2,000㎡ 이내 기준)</summary>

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

</details>

<br>

---

## ⚠️ 한계

- 상권 경계 폴리곤이 없어 500m 격자를 상권 단위의 대리로 쓴다. 인접 격자가 하나의 상권일 수 있다.
- 결제 규모·배정액은 대리지표 기반 시나리오다. 금액을 절대값으로 주장하지 않는다.
- 캐시백의 소비 이동·매출 효과는 산출하지 않는다.
- 군위군의 인구감소지역 지정 여부는 보유 데이터로 확인할 수 없다 — **확인 필요**. 현재 배분은 이를 반영하지 않는다.
- 유형 이름은 축 조합의 해석이며 현장 검증은 하지 않았다.
