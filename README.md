# 🗺️ 대구 정Check — 정책을 AI 데이터 분석으로 검토하세요

**2026 AI Blockchain Challenge in Daegu** 출품작 저장소입니다.
`iM뱅크` 주최 · `대구디지털혁신진흥원` 주관 | 본선 2026.10.22 EXCO

<br>

### 📌 정Check는

**정책 담당자가 검토하려는 정책을 말로 입력하면, AI가 가진 데이터로 무엇을 확인할 수 있는지 먼저 따져 보고,
담당자가 승인한 계획대로 실제 데이터를 분석해 근거 자료를 만들어 주는 정책 검토 도구입니다.**
만든 자료는 저장되어 다음 검토에서 다시 쓰입니다.

```mermaid
flowchart LR
    A["① 정책 입력<br/>정책을 말로 입력"] --> B["② 요청 검토<br/>AI가 적합도 판정<br/>→ 분석 계획서"]
    B -- "담당자 승인" --> C["③ 데이터 분석<br/>도구가 실제 데이터로<br/>계산 · 결과물 생성"]
    B -. "요청 수정" .-> A
    C --> D["④ 저장<br/>내보내기 · 생성 자료<br/>· 검토 기록"]
    D -. "저장한 자료 재사용" .-> B
```

> 정Check는 **결정하지 않고 검토를 돕습니다.** 결과는 지원 대상 확정이 아니라 **우선 검토 후보**이며,
> 정책의 경제적 효과는 예측하지 않습니다.

<br>

### 👥 Team Profile
|![재열](https://github.com/JANGJAEYEOL.png)|![호진](https://github.com/hojink1.png)|![수빈](https://github.com/suvinn.png)|![대천](https://github.com/bigskyyang.png)|
|:---:|:---:|:---:|:---:|
|**장재열** <br> [JANGJAEYEOL](https://github.com/JANGJAEYEOL) <br> |**권호진** <br> [hojink1](https://github.com/hojink1) <br> |**송수빈** <br> [suvinn](https://github.com/suvinn) <br> |**양대천** <br> [bigskyyang](https://github.com/bigskyyang) <br> |

<br>

---

## 💡 정Check가 지키는 원칙

| 원칙 | 어떻게 지키나 |
| --- | --- |
| **분석 전에 사람이 승인한다** | AI는 먼저 "어떤 데이터로 무엇을 만들지" 계획서를 낸다. 승인 전에는 아무 결과물도 만들지 않는다 |
| **데이터의 한계를 먼저 말한다** | 요청에 필요한 데이터마다 적합 · 부분 적합 · 대체 · 없음을 판정하고, 부족하면 **더 적합한 분석에 필요한 데이터**(단위·확보처)를 계획서에 적는다 |
| **숫자는 AI가 쓰지 않는다** | 모든 수치는 서버 도구가 실제 데이터로 계산한다. 보고서 문장 속 숫자는 도구 결과와 대조해 맞지 않으면 경고한다 |
| **만든 자료는 쌓인다** | AI가 새로 만든 지표(축)를 담당자가 저장하면, 다음 검토에서 AI가 정의를 확인해 같으면 재사용한다 |
| **할 수 없는 것은 거절한다** | 효과 예측, 제도에 없는 율·새 점수, 보유하지 않은 데이터가 필요한 분석은 하지 않고 가능한 대안을 안내한다 |

<br>

---

## 🔁 검토 흐름

### ① 정책 입력 — 화면 `정책 탐색`

- 시작 화면에 검토하려는 정책을 자연어로 입력한다. 예: "○○ 지원을 상권별로 차등하려고 해. 우선 검토할 지역을 보여줘."
- 이미지·파일·음성을 첨부할 수 있지만 이름만 전달되고, 내용은 분석에 쓰지 않는다고 AI가 밝힌다.

### ② 요청 검토 — 화면 `분석 계획 확인`

AI가 요청을 해석하고 자료를 **생성 자료 → 저장한 자료 → 웹 데이터로 새 지표 계산 → 원본 보유 자료** 순서로 찾은 뒤,
다음을 담은 **분석 계획서**를 낸다.

- 이해한 내용과 가정, 이 도구로 다룰 수 있는 요청인지(범위 밖이면 이유와 대안)
- 쓸 데이터와 적합도 판정, 경고와 근거
- 쓸 지표(기존 축 / 새로 만들 축), 만들 결과물(보고서 · 그래프 · 지도 · 표), 새로 저장할 자료
- 더 적합한 분석에 필요한 데이터, 할 수 없는 것, 신뢰도 요약

담당자는 계획서를 읽고 선택(대체 지표 사용 / 이 항목 빼고 진행 등)한 뒤 **승인**하거나 요청을 고친다.

### ③ 데이터 분석 — 화면 `분석 실행` → `결과 검토`

- 승인된 계획대로 서버 도구가 집계 · 지표 계산 · 그래프 · 지도 · 표를 만들고, AI가 보고서를 쓴다. 진행 상황은 대화창에 실시간으로 보인다.
- 결과 패널: **보고서**(근거 수치 포함) · **그래프** · **지도**(격자를 누르면 상세) · **표** · **새 자료**(이번에 만든 지표의 정의·분포).
- 값이 없는 칸은 0이 아니라 "값 없음"으로 표시한다.

### ④ 저장 — 화면 `내보내기`와 왼쪽 메뉴

- **내보내기**: 표 CSV · 분석 보고서 Markdown · 분석 계획 JSON.
- **생성 자료에 저장**: 새로 만든 지표를 "AI 생성 · 검증 전"으로 저장한다. 다음 검토의 ② 단계에서 AI가 정의가 같으면 재사용한다(`live` 모드).
- **검토 기록**: 질문 · 진행 단계 · 결과를 남겨 로딩 없이 다시 연다.
- 현재 저장본과 검토 기록은 이 브라우저에만 남는다.

<br>

---

## 🧰 검토에 쓰는 자료

AI는 왼쪽 메뉴의 **보유 자료**와 **생성 자료**를 확인해 검토한다. 계산은 생성 자료와 웹용 격자 데이터로 하고, 원본에만 있어
가공이 필요한 자료는 계획서에 "필요한 데이터"로 안내한다. 공간 단위는 대구와 주변 2km를 덮는 **SGIS 500m 격자 8,692칸**이다
(상권 경계 데이터가 없어 격자를 상권 단위로 쓴다).

| 구분 | 내용 |
| --- | --- |
| **보유 자료** (원본) | SGIS 격자 인구·사업체·종사자(2018–2024) · 상가(상권)정보 118,357건(2026-06-30) · 일반음식점 인허가 97,096건(2026-09-07) · 개별공시지가(2026-01-01) · 대규모점포 · 버스정류소 · 도시철도역 · 건물통합정보. 목록과 한계는 `docs/DATA_INVENTORY.md` |
| **생성 자료** (검증된 분석 산출물) | 격자 마스터 · 상권 4축과 8유형 · 압박 등급 · 추가 캐시백 배분 시나리오. 결측·경계 처리를 확정해 두어 AI가 가장 먼저 재사용한다. 만든 방법은 `docs/TYPOLOGY.md` · `docs/ALLOCATION.md` |
| **저장한 자료** | 담당자가 검토 중에 저장한 AI 생성 지표 |

실제 결제·매출·유동인구 데이터는 없다. 이런 데이터가 필요한 요청에는 AI가 대체 지표를 제안하거나 필요한 데이터로 안내한다.

### AI가 질문마다 정하는 것과 정해진 것

| AI가 정하는 것 | 정해져 있어 바꾸지 않는 것 |
| --- | --- |
| 요청 해석, 다룰 수 있는 요청인지 | 공간 단위는 500m 격자 (행정동·유형·등급별로 묶어 집계는 가능) |
| 쓸 데이터와 적합도, 더 필요한 데이터 | 새 가중합·복합 점수는 만들지 않는다 (표 정렬까지만) |
| 기존 지표를 쓸지, 새 지표를 만들지 (두 값의 비율 · 차이 · 증가율) | 제도에 없는 율은 다루지 않는다 |
| 분석 범위, 그래프 종류, 지도 레이어, 표 구성 | 숫자는 도구 결과에 있는 것만 쓴다 · 결측은 0으로 채우지 않는다 |

<br>

---

## 🎬 시연 시나리오

`mock` 모드(기본, API 키 불필요)에 미리 계산해 둔 시나리오다. 질문 문구로 시나리오를 고르며, 숫자는 모두 실제 데이터로 계산했다.
`live` 모드에서는 어떤 질문이든 AI가 위 흐름대로 직접 판단한다.

| 질문 | 보여주는 것 |
| --- | --- |
| 대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘. (대표 질문) | 생성 자료 재사용 · 결제 데이터가 없어 대체 지표 선택 · 설명용 새 지표 3개 생성 · 보고서·그래프·지도·표 |
| 유동인구 많은 상권 보여줘 | 데이터 없음 판정 → 필요한 데이터 요청 + 대체 지표 "근무 인구 비중"을 새로 만들어 저장 |
| 캐시백 주면 매출이 얼마나 늘어? | 효과 예측은 범위 밖 → 가능한 검토로 안내 |
| 그 밖의 질문 | mock 에는 준비되지 않은 질문으로 안내 (live 에서는 AI가 판단) |

| AI 모드 (`web/.env.local`의 `VITE_AI_MODE`) | 동작 |
| --- | --- |
| `mock` (기본) | 위 시나리오 재생 |
| `replay` | 실제 AI 실행 녹화본 재생 (녹화본은 저장소에 포함하지 않음) |
| `live` | `web/ai/` 서버가 Claude(`claude-opus-5`)를 호출. `ANTHROPIC_API_KEY` 필요 |

<br>

---

## ⚠️ 한계

- 상권 경계 폴리곤이 없어 500m 격자를 상권 단위의 대리로 쓴다. 인접 격자가 하나의 상권일 수 있다.
- SGIS 격자 통계는 작은 값을 0 또는 5(3)로 바꾸고 노이즈를 섞어 공개한다. 그래서 `0`이 실제 0인지 구분할 수 없고,
  절대 인원을 그대로 믿지 않는다 (`docs/SGIS_CODEBOOK.md` §2).
- 결제 규모 같은 대리지표 기반 금액은 시나리오다. 절대 금액으로 주장하지 않는다.
- AI가 새로 만든 지표는 "검증 전"이다. 저장해도 검증된 생성 자료와 구분해 표시한다.
- 후속 질문(대화 이어가기)은 지원하지 않는다. 새 질문은 처음부터 다시 입력한다.
- 저장한 자료와 검토 기록은 브라우저에만 남아 다른 기기·사용자와 공유되지 않는다.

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
npm run build      # 프로덕션 빌드 (mock/replay 화면만. AI 서버는 dev 에서만 동작)
npm run lint       # oxlint
npm run test:ai    # AI 서버 테스트 (node --test). 로컬 녹화 원본이 필요한 1건은 건너뛴다
```

### 생성 자료 다시 만들기 (데이터 파이프라인)

저장소에는 웹용 결과 JSON이 들어 있어 이 단계 없이도 화면이 뜬다. 원본에서 다시 만들 때만 필요하다.
원본 데이터는 공유 드라이브에서 받아 `data/`에 둔다. 파일 목록과 인코딩·좌표계는 `docs/DATA_INVENTORY.md` 참고.

```bash
pip install pandas numpy geopandas shapely pyogrio pyarrow
export PYTHONIOENCODING=utf-8      # 콘솔이 cp949 이면 한글 stdout 이 깨진다

python scripts/build_master.py        # master.parquet + build_master_report.json
python scripts/build_typology.py      # typology.parquet + typology_report.json
python scripts/build_allocation.py    # allocation.parquet + allocation_report.json
python scripts/export_web_data.py     # web/public/data/{typology,metrics,allocation,meta}.json
python scripts/export_raw_inventory.py  # web/public/data/raw_inventory.json (보유 자료 트리)

python -m unittest discover -s tests
```

진단용 스크립트(위 결과에 필요하지 않음): `point_data_diag.py`(인허가 연도별 집계·점 데이터 진단 → `docs/AXIS2_SOURCE.md`),
`panel_validity_diag.py`(시계열 커버리지 진단 → `docs/PANEL_VALIDITY.md`), `prepare_ordinance_mvp_data.py`(조례 엔진 입력 준비).

환경: Python 3.14 / pandas 3.0.5 / geopandas 1.1.4 / shapely 2.1.2 / pyogrio 0.13.0 / pyarrow 25.0.1.
`export_web_data.py`는 같은 입력이면 바이트 단위로 같은 JSON을 만든다(테스트에서 SHA-256으로 확인).

<br>

---

## 📂 폴더 구조

```
data-analysis/
├── data/                 # ⛔ 저장소 미포함 (원본, 읽기 전용)
├── data_processed/       # ⛔ 저장소 미포함 (스크립트로 재생성) — ordinance_rules.json 만 포함
├── scripts/              # 데이터 파이프라인
├── tests/                # 파이프라인·웹 데이터 검증
├── docs/                 # 데이터 명세·검증·유형화·배분·AI 연동 문서
└── web/
    ├── public/data/      # 웹용 격자 집계 JSON (grids · typology · metrics · allocation · meta · raw_inventory)
    ├── src/              # React 화면
    ├── ai/               # AI 서버 (에이전트 루프 · 도구 · 스키마 · 지식 파일 · 테스트)
    └── scripts/          # mock 픽스처 생성 · 도구 스키마 점검
```

`AGENTS.md`·`CLAUDE.md`는 이 저장소에서 작업하는 AI 코딩 도구용 지침이다(데이터 원칙·확정 사항 요약).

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
| 웹 | `AI_HANDOFF.md` | FE↔AI 서버 계약 (SSE 이벤트·계획·결과물)·구현 위치 |
| 웹 | `AI_PART_STATUS.md` | AI 서버 작업 기록 (날짜순) |
| 조례 | `ORDINANCE_REGISTRY.md` | 대구 9개 구·군 골목형상점가 조례 정량 규칙 조사 |
| 조례 | `ORDINANCE_ENGINE_SPEC.md` | 조례 사전검토 엔진 설계와 입력 데이터 준비(`scripts/prepare_ordinance_mvp_data.py`). 화면에는 연결하지 않았다 |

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

### 브랜치 · 커밋 · PR

- `main`은 항상 동작하는 상태를 유지하고, 기능은 `feat/작업명`·수정은 `fix/작업명` 브랜치에서 작업해 PR로 병합한다.
- 커밋 메시지는 `type(scope): 내용` (type = `feat` · `fix` · `docs` · `refactor` · `chore`).
  예: `feat(typology): 축 1 종사자÷거주인구 산출 로직 추가`
- PR 본문에 **입력 데이터 / 산출물 경로 / 확인한 것 / 확인하지 못한 것**을 적고, 검증되지 않은 가정은 반드시 남긴다.
