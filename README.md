<p align="center">
  <img src="docs/assets/banner.png" alt="대구 정Check — 정책 담당자와 함께 검토하는 AI 데이터 분석 도구" width="100%">
</p>

<p align="center">
  <a href="https://youtu.be/qsHHuV-lYqg"><img src="https://img.shields.io/badge/시연_영상-YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="시연 영상"></a>
  <a href="docs/proposal/jeongcheck-proposal-summary.pdf"><img src="https://img.shields.io/badge/제안_요약서-PDF-33704A?style=for-the-badge&logo=adobeacrobatreader&logoColor=white" alt="제안 요약서"></a>
  <a href="../../tree/v1.0-submission"><img src="https://img.shields.io/badge/제출본-v1.0--submission-54A948?style=for-the-badge&logo=git&logoColor=white" alt="제출본 태그"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/pandas-150458?style=flat-square&logo=pandas&logoColor=white" alt="pandas">
  <img src="https://img.shields.io/badge/GeoPandas-139C5A?style=flat-square&logo=geopandas&logoColor=white" alt="GeoPandas">
  <img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Leaflet-199900?style=flat-square&logo=leaflet&logoColor=white" alt="Leaflet">
  <img src="https://img.shields.io/badge/Recharts-22B5BF?style=flat-square" alt="Recharts">
  <img src="https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/Claude_API-D97757?style=flat-square&logo=anthropic&logoColor=white" alt="Claude API">
</p>

<p align="center">
  <b>2026 AI Blockchain Challenge in Daegu</b> 출품작 · iM뱅크 주최 · 대구디지털혁신진흥원 주관<br>
  Team <b>CHECKMATE</b> · 2026.09
</p>

<br>

> **정Check**는 정책 담당자가 정책을 말로 입력하면, AI가 **가진 데이터로 무엇을 확인할 수 있는지 먼저 따져 분석 계획서를 내고**,
> 담당자가 **승인한 뒤에만** 정해진 분석 도구가 실제 데이터로 계산해 보고서·그래프·지도·표를 만들어 주는 정책 검토 도구입니다.
> 대구로페이 추가 캐시백을 상권별로 차등 지원하는 정책을 대표 사례로 만들었습니다.

<br>

## 📌 한눈에 보기

<table>
  <tr>
    <td align="center" width="25%"><h3>8,692</h3>SGIS 500m 격자<br><sub>대구 + 주변 2km</sub></td>
    <td align="center" width="25%"><h3>215,453</h3>격자에 결합한 점 자료<br><sub>상가 118,357 · 음식점 인허가 97,096</sub></td>
    <td align="center" width="25%"><h3>4축 · 8유형</h3>상권 유형화<br><sub>분석 대상 833격자</sub></td>
    <td align="center" width="25%"><h3>0 / 3 / 5 %p</h3>추가 캐시백 배분<br><sub>예산 90억 원 시나리오</sub></td>
  </tr>
</table>

<br>

## 🎬 화면

<p align="center">
  <img src="docs/assets/screens/01-start.png" alt="정책 입력 화면" width="100%">
  <br><sub><b>① 정책 입력</b> — 검토하려는 정책을 자연어로 입력합니다.</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screens/02-plan.png" alt="분석 계획서"><p align="center"><sub><b>② 분석 계획서</b> — 데이터별 적합도·한계·대체안을 먼저 보여주고 승인을 받습니다</sub></p></td>
    <td width="50%"><img src="docs/assets/screens/03-report.png" alt="보고서"><p align="center"><sub><b>③ 보고서</b> — 모든 수치는 도구 계산값과 대조합니다</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screens/04-map.png" alt="지도"><p align="center"><sub><b>④ 지도</b> — 500m 격자별 추가 캐시백 구간</sub></p></td>
    <td width="50%"><img src="docs/assets/screens/05-chart.png" alt="그래프"><p align="center"><sub><b>⑤ 그래프</b> — 구간별·유형별 분포</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screens/06-assets.png" alt="새 자료"><p align="center"><sub><b>⑥ 새 자료</b> — AI가 만든 지표는 "검증 전"으로 구분해 저장</sub></p></td>
    <td width="50%"><img src="docs/assets/screens/07-export.png" alt="내보내기"><p align="center"><sub><b>⑦ 내보내기</b> — 표 CSV · 보고서 Markdown · 계획 JSON</sub></p></td>
  </tr>
</table>

<p align="center">▶ 전체 흐름은 <a href="https://youtu.be/qsHHuV-lYqg"><b>시연 영상</b></a>에서 볼 수 있습니다.</p>

<br>

## 💡 왜 만들었나

<p align="center"><img src="docs/assets/concept.jpg" alt="바로 답하는 AI에서, 정책 계획을 확인받는 AI로" width="90%"></p>

한정된 재원을 지역에 나누는 정책은 "어디를, 무슨 근거로 먼저 볼지"를 데이터로 설명해야 합니다. 그런데 현실에서는

1. 인구·상가·인허가·공시지가 자료가 **기관마다 형식·좌표계·공간 단위가 달라** 결합부터 어렵고,
2. 분석을 외부에 맡기면 **어떤 데이터로, 결측을 어떻게 처리했는지** 담당자가 확인하기 어렵고,
3. 결제액·유동인구처럼 **없는 데이터**를 구분하지 않으면 근거 이상의 해석이 나오고,
4. 한 번 만든 지표가 **보고서에만 남아** 다음 검토에서 다시 쓰이지 않습니다.

정Check는 이 네 가지를 **"AI는 계획하고 설명만, 수치는 도구가, 결정은 사람이"** 라는 구조로 풉니다.

<br>

## 🧭 설계 원칙

| 원칙 | 구현 |
| --- | --- |
| **분석 전에 사람이 승인한다** | AI는 먼저 "어떤 데이터로 무엇을 만들지" 계획서를 냅니다. 승인 전에는 어떤 결과물도 만들지 않습니다 |
| **데이터의 한계를 먼저 말한다** | 데이터마다 적합 · 부분 적합 · 대체 · 없음을 판정하고, 부족하면 더 적합한 분석에 필요한 데이터(단위·확보처)를 적습니다 |
| **숫자는 AI가 쓰지 않는다** | 모든 수치는 서버 도구가 실제 데이터로 계산합니다. 보고서 문장 속 숫자는 도구 결과와 대조해 다르면 경고합니다 |
| **만든 자료는 쌓인다** | AI가 만든 지표를 담당자가 저장하면, 다음 검토에서 정의가 같을 때 재사용합니다 |
| **할 수 없는 것은 거절한다** | 효과 예측, 제도에 없는 율·새 점수, 보유하지 않은 데이터가 필요한 분석은 하지 않고 대안을 안내합니다 |

<br>

## 🏗️ 시스템 구조

<p align="center"><img src="docs/assets/architecture.jpg" alt="시스템 구조도" width="95%"></p>

```mermaid
flowchart LR
    subgraph DATA["데이터 층 · Python"]
        RAW["원본 자료<br/>SGIS 격자통계 · 상가정보<br/>인허가 · 공시지가"] --> MASTER["격자 마스터 테이블<br/>EPSG:5179 · 8,692격자"]
        MASTER --> TYPO["상권 4축 · 8유형"] --> ALLOC["0/3/5%p 배분"]
    end
    subgraph SERVER["AI 서버 · Node"]
        AGENT["Claude 에이전트 루프<br/>plan 6종 · execute 7종 도구"]
        TOOLS["읽기 전용 분석 도구<br/>집계 · 축 계산 · 그래프 · 지도 · 표"]
        CHECK["검증<br/>JSON Schema · 보고서 수치 대조"]
        AGENT --> TOOLS --> CHECK
    end
    subgraph WEB["화면 · React"]
        UI["계획서 · 승인<br/>보고서 · 지도 · 그래프 · 표"]
    end
    ALLOC -- "정적 JSON" --> TOOLS
    CHECK -- "SSE 스트리밍" --> UI
    UI -- "승인한 계획" --> AGENT
```

<br>

## 🔬 기술적으로 고민한 것

<details open>
<summary><b>데이터 — 서로 다른 자료를 하나의 격자로</b></summary>
<br>

- **다섯 가지 좌표계 통일** — 격자·행정경계 5179, 건물·공시지가 5186, 대형마트 5187, 버스정류소 4326, 대규모점포 5174를 모두 EPSG:5179로 재투영하고, 중간에 잘못 잡힌 검증 프레임을 발견해 다시 검증했습니다 ([`CRS_REVALIDATION.md`](docs/CRS_REVALIDATION.md)).
- **결측은 0이 아니다** — 격자통계는 long 포맷이라 항목 행이 아예 없는 격자가 있습니다. wide로 피벗할 때 생기는 빈칸을 0으로 채우지 않고 `NaN`으로 유지해 "값 없음"과 "값이 0"을 구분했습니다.
- **SGIS 마스킹 대응** — SGIS는 작은 값을 0 또는 5(3)로 확률 대체하고 노이즈를 섞어 공개합니다. 실측으로 인구값에 1~4가 없다는 것을 확인했고, 노이즈 크기를 진단한 뒤 절대 건수 대신 비율·구간으로 해석했습니다 ([`SGIS_CODEBOOK.md`](docs/SGIS_CODEBOOK.md) §2, [`NOISE_DIAGNOSTIC.md`](docs/NOISE_DIAGNOSTIC.md)).
- **시계열 커버리지 점검** — 사업체·종사자 통계의 2019→2020 계단식 증가(+13.4%)를 찾아내 시계열 해석의 한계로 기록했습니다 ([`PANEL_VALIDITY.md`](docs/PANEL_VALIDITY.md)).
- **재현 가능한 산출물** — `export_web_data.py`는 같은 입력이면 바이트 단위로 같은 JSON을 만듭니다(테스트에서 SHA-256으로 확인).

</details>

<details open>
<summary><b>분석 — 연속 점수 없이 유형과 순위로 배분</b></summary>
<br>

가중합 점수는 가중치를 정하는 순간 자의성이 생깁니다. 그래서 **연속 우선순위 점수를 만들지 않고**, 세 축을 중앙값으로 나눈 8유형과 유형 안의 순위로 배분했습니다.

| 축 | 정의 | 쓰임 |
| --- | --- | --- |
| Axis 1 · 수요 구조 | 종사자 ÷ 인구 | 유형 분할 |
| Axis 2 · 개폐업 흐름 | (최근 3년 개업 − 폐업) ÷ 음식점 수 | 유형 안 정렬 |
| Axis 3 · 경쟁 압력 | 점포 ÷ (인구 + 종사자) | 유형 분할 |
| Axis 4 · 고정비 부담 | 격자 내 공시지가 중앙값 | 유형 분할 |

- **축 간 독립성 확보** — 처음 정의한 경쟁 압력(점포 ÷ 인구)은 수요 구조와 분모를 공유해 상관계수가 0.87이었습니다. 분모를 `인구 + 종사자`로 바꿔 0.48로 낮췄습니다 ([`TYPOLOGY.md`](docs/TYPOLOGY.md) §2).
- **배정 순서가 결과를 바꾼다** — 5%p 대상을 먼저 고정하고 남은 예산으로 3%p 범위를 정합니다. 반대 순서는 예산이 30% 줄면 5%p 구간이 통째로 사라졌습니다. 예산 ±30%·대리지표 교체에도 5%p 집합이 바뀌지 않는 것을 확인했습니다(자카드 1.0, [`ALLOCATION.md`](docs/ALLOCATION.md) §2.3).
- **대리지표의 함정** — 결제 데이터가 없어 "가맹 가능 점포 수"를 썼습니다. 대규모점포를 일괄 제외하면 서문시장 같은 **전통시장까지 빠지는 문제**를 발견해 백화점·대형마트·복합쇼핑몰·쇼핑센터만 뺐습니다.

<sub>8유형: 주거 배후 저비용 안정형 · 주거 배후 고지가 여유형 · 생활 골목 과밀형 · 주거 상업 과밀 고비용형 · 산업 배후 저비용형 · 업무지구 저밀형 · 외곽 소규모 결절형 · 도심 핵심 상권형</sub>

</details>

<details open>
<summary><b>AI 서버 — LLM이 숫자를 지어내지 못하게</b></summary>
<br>

- **단계별 도구 제한** — 계획 단계는 6종, 실행 단계는 7종의 읽기 전용 도구만 호출할 수 있습니다. 계산은 전부 도구 안에서 일어납니다.
- **스키마로 강제** — 도구 입력·분석 계획·결과물을 JSON Schema(ajv)로 검증하고, 틀리면 AI가 다시 제출하게 합니다. 정의되지 않은 필드는 자동으로 걷어냅니다.
- **보고서 수치 대조** — 보고서 문장에 나온 숫자를 도구 결과 전체와 대조해, 맞지 않으면 경고를 띄웁니다.
- **끊기지 않는 스트리밍** — 진행 상황을 SSE로 보내고, 어떤 경로로 끝나도 종료 이벤트(`run_completed`/`error`)가 반드시 나가도록 테스트로 고정했습니다.
- **API 키 없이 시연** — 실제 데이터로 미리 계산한 시나리오(`mock`)나 실제 실행 녹화본(`replay`)을 재생할 수 있습니다. AI 서버 테스트 176건(`node --test`).

</details>

<br>

## 🗣️ 시연 시나리오

`mock` 모드(기본, API 키 불필요)는 미리 계산해 둔 시나리오를 재생합니다. `live` 모드에서는 어떤 질문이든 AI가 같은 흐름으로 판단합니다.

| 질문 | 보여주는 것 |
| --- | --- |
| 대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘. | 생성 자료 재사용 · 결제 데이터가 없어 대체 지표 선택 · 보조 지표 3개 생성 · 보고서·그래프·지도·표 |
| 유동인구 많은 상권 보여줘 | "데이터 없음" 판정 → 필요한 데이터 안내 + 대체 지표 "근무 인구 비중" 생성 |
| 캐시백 주면 매출이 얼마나 늘어? | 효과 예측은 범위 밖 → 가능한 검토 방향 안내 |

<br>

## ⚠️ 한계

- 상권 경계 폴리곤이 없어 500m 격자를 상권 단위의 대리로 씁니다. 인접 격자가 하나의 상권일 수 있습니다.
- SGIS 격자통계의 `0`은 실제 0인지 마스킹된 작은 값인지 구분할 수 없어, 절대 인원을 그대로 믿지 않습니다.
- 결제 규모는 대리지표 기반 시나리오입니다. 절대 금액으로 주장하지 않으며, 캐시백의 소비 이동 효과도 추정하지 않습니다.
- AI가 새로 만든 지표는 "검증 전"입니다. 저장한 자료와 검토 기록은 브라우저에만 남습니다.

<br>

## 👥 팀 CHECKMATE

| | 이름 | GitHub | 맡은 일 |
|:---:|:---:|:---:|---|
| <img src="https://github.com/bigskyyang.png" width="64"> | **양대천** | [@bigskyyang](https://github.com/bigskyyang) | 데이터 파이프라인(격자 마스터·유형화·배분) · 웹 화면 · FE↔AI 연동 계약 |
| <img src="https://github.com/suvinn.png" width="64"> | **송수빈** | [@suvinn](https://github.com/suvinn) | AI 서버(에이전트 루프·도구·스키마 검증·수치 대조) |
| <img src="https://github.com/hojink1.png" width="64"> | **권호진** | [@hojink1](https://github.com/hojink1) | <!-- TODO: 역할 확인 --> |
| <img src="https://github.com/JANGJAEYEOL.png" width="64"> | **장재열** | [@JANGJAEYEOL](https://github.com/JANGJAEYEOL) | <!-- TODO: 역할 확인 --> |

<br>

## ⚙️ 실행하기

> [!NOTE]
> 격자 단위 데이터(`web/public/data`의 4개 파일)는 원천 자료의 재배포 조건을 확인하지 못해 **저장소에 포함하지 않았습니다.**
> 코드를 받아도 지도와 대표 시나리오는 데이터를 다시 만들어야 동작합니다. 화면은 위 스크린샷과 시연 영상으로 확인할 수 있습니다.
> 자세한 내용은 [`web/public/data/README.md`](web/public/data/README.md).

**웹**

```bash
cd web
npm install
cp .env.example .env.local     # 기본 VITE_AI_MODE=mock
npm run dev                    # http://localhost:5173
npm run test:ai                # AI 서버 테스트 (격자 데이터 필요)
```

`live` 모드는 `web/.env.local`에 `ANTHROPIC_API_KEY`가 필요합니다. 이 키에는 `VITE_` 접두사를 붙이지 않습니다(브라우저에 노출됨).

**데이터 파이프라인** — 원본 자료를 `data/`에 두고 실행합니다. 목록·인코딩·좌표계는 [`DATA_INVENTORY.md`](docs/DATA_INVENTORY.md).

```bash
pip install -r requirements.txt
python scripts/build_master.py        # 격자 마스터 테이블
python scripts/build_typology.py      # 4축 · 8유형
python scripts/build_allocation.py    # 0/3/5%p 배분
python scripts/export_web_data.py     # web/public/data/*.json
python -m unittest discover -s tests
```

<br>

<details>
<summary><b>📂 폴더 구조</b></summary>

```
├── scripts/          # 데이터 파이프라인 (마스터 → 유형화 → 배분 → 웹 export) · 진단 스크립트
├── tests/            # 웹 export 재현성 테스트
├── docs/             # 데이터 명세 · 검증 · 유형화 · 배분 · AI 연동 문서, README 이미지, 제안 요약서
└── web/
    ├── src/          # React 화면
    ├── ai/           # AI 서버 (에이전트 루프 · 도구 · 스키마 · 지식 파일 · 테스트)
    ├── public/data/  # 웹용 정적 데이터 (격자 단위 파일은 미포함)
    └── scripts/      # mock 픽스처 생성 · 도구 스키마 점검
```

`AGENTS.md`·`CLAUDE.md`는 이 저장소에서 작업한 AI 코딩 도구용 지침입니다(데이터 원칙·확정 사항).

</details>

<details>
<summary><b>📚 문서</b></summary>

| 구분 | 문서 | 내용 |
|---|---|---|
| 기준 | [`DATA_INVENTORY.md`](docs/DATA_INVENTORY.md) | 원본 자료 인벤토리 · 커버리지 · 확인 필요 항목 |
| 기준 | [`SGIS_CODEBOOK.md`](docs/SGIS_CODEBOOK.md) | 통계항목 코드 · 마스킹 규칙 · 격자코드 체계 · 좌표계 |
| 검증 | [`NOISE_DIAGNOSTIC.md`](docs/NOISE_DIAGNOSTIC.md) | 500m 통계값 노이즈 크기와 0값 왜곡의 상한 |
| 검증 | [`PANEL_VALIDITY.md`](docs/PANEL_VALIDITY.md) | 2018→2024 시계열 커버리지 비대칭 |
| 검증 | [`CRS_REVALIDATION.md`](docs/CRS_REVALIDATION.md) | 좌표계 재검증 |
| 검증 | [`GEOMETRY_REPORT.md`](docs/GEOMETRY_REPORT.md) | 대구 클리핑 절차 · 격자 프레임 사양 |
| 파이프라인 | [`MASTER_TABLE.md`](docs/MASTER_TABLE.md) | 마스터 테이블 컬럼 사전 · 분석 대상 기준 |
| 파이프라인 | [`AXIS2_SOURCE.md`](docs/AXIS2_SOURCE.md) | 인허가 집계 정의 · 좌표 결측 편향 |
| 파이프라인 | [`TYPOLOGY.md`](docs/TYPOLOGY.md) | 축 정의 · 임계값 · 8유형 · 한계 |
| 파이프라인 | [`ALLOCATION.md`](docs/ALLOCATION.md) | 예산 · 대리지표 · 배정 순서 · 민감도 |
| 웹 | [`WEB_DATA.md`](docs/WEB_DATA.md) | 웹 JSON 스키마 |
| 웹 | [`DEMO_UX_SPEC.md`](docs/DEMO_UX_SPEC.md) | 화면 흐름 · 컴포넌트 규칙 |
| 웹 | [`AI_HANDOFF.md`](docs/AI_HANDOFF.md) | FE↔AI 서버 계약 (SSE 이벤트 · 계획 · 결과물) |
| 웹 | [`AI_PART_STATUS.md`](docs/AI_PART_STATUS.md) | AI 서버 작업 기록 |

</details>

<details>
<summary><b>🗂️ 개발 이력</b></summary>
<br>

기능별 브랜치를 차례로 쌓아 개발했고, 공개용으로 정리하면서 `main`에 순서대로 병합했습니다. 각 머지 커밋이 하나의 작업 단위입니다.

```
main
 ├─ feat/data-analysis-import  격자 마스터 테이블 · 상권 유형화 파이프라인
 ├─ feat/allocation            추가 캐시백 배분 로직 · 정책안 비교
 ├─ feat/ledger                정책 원장 설계 (최종 제출 범위에서 제외)
 ├─ feat/web-data              React용 정적 데이터 export
 ├─ feat/ai-agent              AI 분석계획 · 실행 서버
 └─ feat/web                   정Check 웹 화면  ← v1.0-submission (대회 제출본)
```

`v1.0-submission` 태그는 대회에 제출한 프로토타입과 같은 상태입니다(격자 단위 데이터 파일만 제외).
원래 팀 조직 저장소에서 옮겨 온 것이며, 커밋 작성자 정보는 그대로 보존했습니다.

</details>
