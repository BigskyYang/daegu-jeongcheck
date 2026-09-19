# 대구 정Check — 상권 정책 AI 검토 시연 (React + Vite)

`web/public/data/`의 정적 JSON을 읽어, 정책 질문 → AI 분석 계획 확인 → 분석 실행 → 결과 검토 → 내보내기 흐름을 시연하는 프론트엔드다.
정적 데이터는 **읽기 전용**이며 이 앱은 배분·유형화를 다시 계산하지 않는다. UX 기준은 `docs/DEMO_UX_SPEC.md`, AI 연동 계약은 `docs/AI_HANDOFF.md`.

## 실행

```bash
npm install
cp .env.example .env.local   # 기본 VITE_AI_MODE=mock
npm run dev
```

| `VITE_AI_MODE` | 동작 |
|---|---|
| `mock` (기본) | `src/ai/fixtures/*.json` 재생. 실제 데이터로 계산한 가짜 AI 이벤트 |
| `replay` | `public/ai-recordings/`의 녹화본 재생 |
| `live` | `ai/` 서버(Vite dev 플러그인)의 `/api/ai/plan`, `/api/ai/execute` 호출. `.env.local`에 `ANTHROPIC_API_KEY` 필요 (`docs/AI_HANDOFF.md`) |

mock fixture 다시 만들기 (데이터가 바뀌었을 때):

```bash
node scripts/build-ai-fixtures.mjs
```

보유 자료 트리 다시 만들기 (프로젝트 루트에서):

```bash
python scripts/export_raw_inventory.py
```

## 구조

```
src/
  App.jsx               헤더·단계 막대·전역 레일 + 시작 화면 / 작업 화면 전환
  state.js              useReducer 하나로 단계·AI run·검토 기록 관리
  demoScenario.js       5단계 정의, 대표 질문
  ai/                   AI 어댑터(client.js) · SSE 파서 · 스트림 훅 · mock fixture
  exporters.js          CSV · 보고서 Markdown 내보내기
  generatedData.js      '생성 자료' 서랍 트리 (meta.json 값)
  layers.js · palette.js · data.js   지도 레이어 · 색 · 정적 JSON 로딩
  components/
    AppHeader           헤더 · DEMO 시연 메뉴 · 단계 막대
    GlobalNavigation    전역 레일 · 보유 자료 / 생성 자료 / 검토 기록 서랍
    RequestHome · RequestPanel   시작 화면 · 입력창
    RawDataTree         data/ 원본 트리
    MapView · Legend · DetailPanel   지도 결과물에서 재사용
    workspace/          ChatPane(대화·진행·계획 카드) · ArtifactPanel(계획서·보고서·그래프·지도·표·내보내기)
ai/                     AI 서버 (npm run dev 에서만 동작)
  vitePlugin.js         /api/ai/plan · /api/ai/execute 라우트 등록
  agent/                Claude 호출 루프 · 시스템 프롬프트 · SSE
  tools/                모델이 쓰는 도구 (집계 · 축 계산 · 그래프 · 지도 · 표 · 계획/보고서 제출)
  schema/ knowledge/    계획·결과물 JSON 스키마 · 데이터 사전 · 한계 목록
  tests/                node --test (npm run test:ai)
scripts/
  build-ai-fixtures.mjs mock 이벤트 생성기 (축 수식은 ai/tools/axis_formula.js 로 생성)
  check-tool-schemas.mjs live 실행 전 도구 스키마 사전 점검 (count_tokens, API 키 필요)
```

## 표현 제약

- 결과는 지원 대상 확정이 아니라 **우선 검토 후보**다.
- 추가 캐시백은 **0 / 3 / 5%p**만 표시한다.
- 결측(`null`)은 0으로 바꾸지 않고 "값 없음"으로 표시한다. CSV에서는 빈 칸.
- 90억원은 **시나리오**이며 실제 대구시 예산·집행액이 아니다. `pay_amount_krw`는 **대리지표**다.
- 캐시백의 소비 이동·매출 효과는 산출하지 않는다.
