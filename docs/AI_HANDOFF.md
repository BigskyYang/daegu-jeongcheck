# 정Check AI 연동 인계서 (FE ↔ AI 계약)

작성일: 2026-09-15 · 작성: FE 담당 · 대상: AI 개발 담당(및 그가 쓰는 AI 코딩 도구)  
현재 상태(2026-09-19): 이 계약대로 live 서버가 `web/ai/`에 구현돼 있다. 이 문서가 FE↔AI 계약의 정본이며, 작업 경과는 `docs/AI_PART_STATUS.md`에 있다.

> **AI 코딩 도구에게**: 이 문서는 통째로 컨텍스트에 넣는 용도로 썼다. §3(교체 구조), §4(SSE 계약), §5·§6(JSON 스키마), §7(도구), §9(도메인 규칙)이 **구현 시 반드시 지킬 계약**이다. 계약을 바꿔야 하면 코드보다 이 문서를 먼저 고치고 FE 담당에게 알린다. 모르는 값은 추정하지 말고 `확인 필요`로 둔다.

---

## 0. 한 줄 요약

- 별도 백엔드 없이 **Vite 개발 서버(Node) 안의 미들웨어**가 Claude API를 호출한다. `npm run dev` 하나로 화면 + AI가 같이 뜬다.
- AI는 **판단·계획·설명**만 한다. 화면에 나오는 **숫자는 전부 도구(tool)가 실제 JSON에서 계산**한다.
- AI의 진행은 **SSE 이벤트**로 흘려보낸다. FE는 같은 형식의 **mock 이벤트**로도 화면을 그리며, mock · replay · live 는 **환경변수 `VITE_AI_MODE` 하나로 바꾼다.**
- 녹화용으로 실제 AI 실행 결과를 **녹화 파일로 저장 → 재생(replay)** 할 수 있어야 한다.

---

## 1. 시연 시나리오 (시작 → 끝)

대표 질문: **"대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘."**

| # | 단계(상단 막대) | 사용자 행동 | 화면 | AI 호출 | 주요 이벤트 |
|---|---|---|---|---|---|
| 1 | 정책 탐색 | 질문 입력 → `분석` | 시작 화면(연초록, 한 줄 입력창) | 없음 | – |
| 2 | (해석 로딩) | 기다림 | 왼쪽 대화에 **진행 상태 목록이 실시간으로 쌓임** | `POST /api/ai/plan` | `status` 여러 개, `message_delta` |
| 3 | 분석 계획 확인 | 항목별 대체안 선택 → `승인` 또는 `요청 수정` | 왼쪽: 계획 요약 카드 + 승인 버튼 / 오른쪽: 계획 보고서 | (plan 스트림 종료) | `plan` 1회, `run_completed` |
| 4 | 분석 실행 | 기다림 | 왼쪽: 실행 진행 상태 / 오른쪽: 결과물이 생기는 대로 탭 추가 | `POST /api/ai/execute` | `status`, `artifact` 여러 개 |
| 5 | 결과 검토 | 탭 전환(보고서·그래프·지도) | 오른쪽 결과물 패널. **지도는 AI가 map 결과물을 만든 경우에만** | (execute 스트림 종료) | `run_completed` |
| 6 | 내보내기 | CSV / 보고서(.md) 받기 | FE가 artifact와 plan으로 파일 생성 | 없음 | – |

화면 배치(FE 담당): **왼쪽 = 대화·진행 상태·계획 카드**, **오른쪽 = 결과물 탭(보고서 / 그래프 / 지도 / 표)**. 상단 단계 막대는 유지.

후속 질문(결과를 보고 "+5%p만 다시 보여줘" 등)은 **1차 범위에서 미지원(확인 필요)**. §4의 요청 본문에 `history` 자리만 비워 둔다.

---

## 2. 역할 분담

| 영역 | FE 담당(나) | AI 담당(팀원) |
|---|---|---|
| 화면 | 대화 UI, 진행 상태 목록, 계획 카드·승인, 결과물 탭, 차트·지도 렌더링, CSV·md 내보내기 | – |
| 클라이언트 어댑터 | `web/src/ai/client.js` (mock / replay / live 전환) | – |
| mock 데이터 | `web/src/ai/fixtures/*.json` (계약 형식, 실제 데이터로 계산) — **live 출력의 모범 예시로 참고** | 형식 검토 |
| 서버 | – | `web/ai/**` (Vite 미들웨어, Claude 호출, 도구 구현, 검증) |
| 도메인 지식 파일 | 내용 검토 | `web/ai/knowledge/*.json` 작성(§8) |
| 녹화 | replay 재생 | live 실행 시 녹화 파일 저장 |
| 공유 파일 | `web/vite.config.js`에 플러그인 1줄 등록은 **서로 알리고** 수정 | |

**AI 담당이 건드리지 않는 것**: `data/`, `data_processed/`, `web/public/data/*.json`(읽기 전용), `web/src/**`(FE 코드).

---

## 3. 교체 구조 (mock → live)

```
web/
├─ src/ai/                      ← FE 소유 (구현됨)
│  ├─ client.js                 # startPlan / startExecute (모드별 구현 선택)
│  ├─ sse.js                    # fetch + ReadableStream 로 SSE 파싱 (POST 라서 EventSource 불가)
│  ├─ useAiRuns.js              # 상태가 streaming 이 되면 스트림 시작·취소
│  └─ fixtures/                 # scripts/build-ai-fixtures.mjs 가 실제 JSON 으로 계산해 생성
│     ├─ plan.representative.json
│     ├─ execute.representative.json
│     ├─ execute.representative.no-payment.json   # need_payment = exclude 선택 시
│     ├─ plan.footfall.json                       # 데이터 없음 → 대체 제안 (실행 없음)
│     ├─ plan.effect.json                         # 범위 밖
│     └─ plan.unsupported.json                    # mock 에서 준비 안 된 질문
├─ scripts/build-ai-fixtures.mjs  # mock 이벤트 생성기 — live 결과와 비교할 기준값
├─ ai/                          ← AI 담당 소유 (Node 전용, 브라우저 번들에 포함 금지)
│  ├─ vitePlugin.js             # configureServer 로 /api/ai/* 등록
│  ├─ routes/plan.js            # POST /api/ai/plan
│  ├─ routes/execute.js         # POST /api/ai/execute
│  ├─ agent/loop.js             # Claude 스트리밍 + 도구 루프 → 이벤트 방출
│  ├─ agent/systemPrompt.js     # §9 규칙
│  ├─ tools/*.js                # §7 도구 구현
│  ├─ data/load.js              # public/data JSON 1회 로드·캐시
│  ├─ schema/plan.schema.json   # §5
│  ├─ schema/artifact.schema.json # §6
│  ├─ knowledge/data_catalog.json # §8.3
│  ├─ knowledge/limitations.json  # §8.4
│  └─ recordings/               # 녹화 원본 (gitignore 권장)
├─ public/ai-recordings/        # 재생용으로 골라 복사한 녹화 (커밋 가능)
└─ .env.local                   # ANTHROPIC_API_KEY (이미 *.local 로 gitignore 됨)
```

### 3.1 FE 어댑터 인터페이스 (AI 담당은 이 동작만 맞추면 된다)

```js
// web/src/ai/client.js  (FE 소유 — 참고용 시그니처)
// onEvent 는 §4.3 이벤트 객체를 순서대로 받는다. signal 로 취소한다.
export function startPlan({ query, attachments = [] }, { onEvent, signal }) {}
export function startExecute({ plan, decisions }, { onEvent, signal }) {}
```

| `VITE_AI_MODE` | 동작 |
|---|---|
| `mock` (기본) | `fixtures/*.json`의 이벤트를 `t`(ms) 간격대로 재생 |
| `replay` | `public/ai-recordings/<파일>`을 같은 방식으로 재생. 파일명은 `VITE_AI_REPLAY_PLAN`, `VITE_AI_REPLAY_EXECUTE` |
| `live` | `POST /api/ai/plan`, `/api/ai/execute` SSE를 그대로 전달 |

**세 모드 모두 onEvent 에 똑같은 객체가 들어온다.** 그래서 AI 담당의 live 구현이 계약을 지키면 FE 코드는 바뀌지 않는다.

---

## 4. HTTP / SSE 계약

### 4.1 엔드포인트

| 메서드·경로 | 요청 본문 | 응답 |
|---|---|---|
| `GET /api/ai/health` | – | `{"ok":true,"mode":"live","model":"claude-opus-5","has_key":true}` |
| `POST /api/ai/plan` | `{"query": string, "attachments": [{"name":string,"type":string}], "history": [], "saved_assets": SavedAssetSummary[], "record": boolean}` | `text/event-stream` |
| `POST /api/ai/execute` | `{"plan": Plan, "decisions": {"<data_need_id>": "accept"\|"use_substitute"\|"exclude"}, "record": boolean}` | `text/event-stream` |

- `health.mode` 는 **서버가 하는 일**을 그대로 쓴다 — 이 플러그인이 붙어 있으면 항상 `"live"` 고정이다. 브라우저의 `VITE_AI_MODE`(mock/replay/live)와는 무관하며, 서버는 그 값을 알지도 못한다. 키가 없으면 `ok:false`·`has_key:false`로 내려 원인을 바로 알 수 있게 한다(키 값 자체는 절대 응답에 넣지 않는다). FE는 이 엔드포인트를 호출하지 않는다 — 사람이 `curl` 로 점검하는 용도다.
- 서버는 **무상태**로 둔다. execute 는 FE가 보낸 `plan`을 **다시 스키마 검증**한 뒤 실행한다.
- `attachments`는 이름·형식만 온다(실제 업로드 없음). AI는 "첨부 내용은 분석에 쓰지 않았다"고 밝힌다.
- `saved_assets`는 사용자가 **생성 자료에 저장한** 축·데이터의 요약이다: `{id, kind: "axis"|"dataset", name, description, definition}`. AI는 `get_data_inventory(scope:"generated")` 결과에 이 목록을 포함해 재사용 여부를 판단한다. 저장본은 브라우저에만 있고 "AI 생성 · 검증 전"이므로, 재사용 시 `sources[].kind = "generated"`, `ref = "saved:<id>"`로 표시하고 caution 경고를 붙인다.
- `record: true`면 이벤트 전체를 `web/ai/recordings/<phase>-<YYYYMMDD-HHmmss>.json`에 §11 형식으로 저장한다.

### 4.2 SSE 프레이밍

```
event: status
data: {"v":1,"run_id":"r_20260915_143012_ab12","seq":3,"t":1840,"type":"status", ...}

```

- 한 이벤트 = `event:` 줄 + `data:` 한 줄(JSON 한 줄) + 빈 줄.
- 응답 헤더: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache`, `Connection: keep-alive`.
- 15초마다 `: ping` 주석 줄로 연결 유지.
- 클라이언트가 연결을 끊으면(취소) Claude 스트림도 중단한다.

### 4.3 이벤트 타입 (모든 이벤트 공통 필드: `v`, `run_id`, `seq`(0부터 증가), `t`(실행 시작 후 ms), `type`)

| type | 추가 필드 | 언제 | FE 표시 |
|---|---|---|---|
| `run_started` | `phase: "plan"\|"execute"`, `query` | 맨 처음 1회 | 로딩 시작 |
| `status` | `step: {id, label, state, detail?, tool?}` · `state: "running"\|"done"\|"warn"\|"error"` | 도구 호출 시작/종료, 주요 판단 단계 | 진행 목록 한 줄 (같은 `id`는 갱신) |
| `message_delta` | `text` | AI가 사용자에게 하는 말(스트리밍). **마지막 턴에서만** — 아래 규칙 | 대화 말풍선에 이어 붙임 |
| `plan` | `plan: Plan` (§5) | plan 단계에서 **정확히 1회** | 계획 카드 + 계획 보고서 |
| `artifact` | `artifact: Artifact` (§6) | execute 단계에서 결과물이 완성될 때마다 | 오른쪽 탭 추가 |
| `run_completed` | `phase`, `usage?: {input_tokens, output_tokens}` | 정상 종료 1회 | 로딩 종료 |
| `error` | `code: "upstream"\|"tool"\|"validation"\|"refusal"\|"aborted"`, `message`, `retryable: boolean` | 실패 시(이후 스트림 종료) | 오류 말풍선 + 재시도 버튼 |

**`message_delta` 규칙** (live 1차 실측 후 추가):
- FE는 한 단계(plan·execute)의 `message_delta` 를 **구분자 없이 한 문자열로 이어 붙여 말풍선 하나**로 그린다(`web/src/state.js` `applyPhaseEvent`). 여러 턴의 텍스트가 섞이면 "먼저 자료를 확인하겠습니다.요청을 이렇게 이해했습니다…"처럼 중간 혼잣말과 최종 설명이 붙어 나온다.
- 그래서 서버는 **어시스턴트 턴마다 텍스트를 버퍼에 모았다가**, 그 턴이 끝났을 때
  - 마지막 턴(plan: `submit_plan` 을 부른 턴 · execute: `submit_report` 를 부른 턴 · 또는 `end_turn`)이면 버퍼를 `message_delta` 로 내보낸다(작은 조각으로 나눠 보내 스트리밍처럼 보이게 해도 된다).
  - 그 밖의 도구 호출 턴이면 **내보내지 않는다.** 진행 상황은 `status` 가 이미 보여준다.
- system prompt 에도 "사용자에게 하는 설명은 마지막 제출 턴에만 쓴다"를 넣는다. 서버 버퍼링은 모델이 이를 어겼을 때의 안전장치다.
- 결과적으로 `message_delta` 는 `plan`/`artifact`(보고서) 이벤트 직전에 모이며, fixture 의 순서와 같아진다.

**`status.label` 작성 규칙** (시연에서 가장 눈에 띄는 부분):
- 사용자 언어로 짧게: `생성 자료 확인`, `보유 자료 확인`, `데이터 사전 확인`, `데이터 한계 확인`, `격자 집계`, `새 축 계산`, `그래프 생성`, `지도 레이어 준비`, `계획 정리`, `보고서 작성`.
- 자료 검토 단계는 **`생성 자료 확인` → `보유 자료 확인` 순서**로 보여준다(§9-13). `보유 자료 확인` 을 생략해도 되는 조건도 §9-13 에 있다.
- `detail`에는 **도구 결과에서 나온 실제 숫자**를 쓴다. 예: `원본 파일 625개 · 생성 자료 8개`, `분석 대상 833격자 중 값 없음 84`.
- 도구 이름·JSON·영어 로그를 그대로 노출하지 않는다.

**status 묶음 규칙** (mock 과 진행 목록 길이를 맞추는 방법):
- 기본은 §10.3 그대로 **도구 호출 1개 = status 1줄**이다.
- 단, **한 어시스턴트 턴에서 같은 도구를 여러 번 부르면(병렬 도구 호출) 한 줄로 묶는다.** `step.id` 를 그 턴의 첫 `tool_use.id` 로 쓰고, `detail` 에 개수를 적는다. 예: `compute_axis` ×3 → `보조 축 계산 · 새 축 3개 · 배분에는 쓰지 않음` (mock 의 `e_support` 가 이 경우다).
- 묶는 단위는 (어시스턴트 턴 × 도구 이름)이다. 턴이 다르면 도구가 같아도 새 줄이다.
- **artifact 와 status 는 1:1 이 아니다.** FE는 둘을 연결하지 않으므로, artifact 만 나오거나(mock 의 `chart_rate`) status 만 나오는 경우가 있어도 화면은 정상이다. live 에서는 도구 호출에서 나오니 자연히 짝이 맞는다 — 굳이 mock 을 흉내 내려고 status 를 빼지 말 것.
- 보고서 수치 대조(§6)처럼 도구 호출이 아닌 서버측 검사는 **별도 `step.id`** 로 낸다. 이미 `done` 으로 끝난 `submit_report` 줄을 `warn` 으로 되돌리지 않는다 — 도구는 실제로 성공했고, 실패한 것은 내용 검사다.

### 4.4 이벤트 예시 (plan 단계, 요약)

```jsonl
{"v":1,"run_id":"r1","seq":0,"t":0,"type":"run_started","phase":"plan","query":"대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘."}
{"v":1,"run_id":"r1","seq":1,"t":420,"type":"status","step":{"id":"s0","label":"생성 자료 확인","state":"running","tool":"get_data_inventory"}}
{"v":1,"run_id":"r1","seq":2,"t":700,"type":"status","step":{"id":"s0","label":"생성 자료 확인","state":"done","detail":"생성 자료 8개"}}
{"v":1,"run_id":"r1","seq":3,"t":720,"type":"status","step":{"id":"s1","label":"보유 자료 확인","state":"running","tool":"get_data_inventory"}}
{"v":1,"run_id":"r1","seq":4,"t":980,"type":"status","step":{"id":"s1","label":"보유 자료 확인","state":"done","detail":"원본 파일 625개"}}
{"v":1,"run_id":"r1","seq":5,"t":1010,"type":"status","step":{"id":"s2","label":"데이터 한계 확인","state":"running","tool":"get_data_limitations"}}
{"v":1,"run_id":"r1","seq":6,"t":1500,"type":"status","step":{"id":"s2","label":"데이터 한계 확인","state":"warn","detail":"실제 결제액 없음 → 대리지표 필요"}}
{"v":1,"run_id":"r1","seq":7,"t":6200,"type":"message_delta","text":"요청을 이렇게 이해했습니다. "}
{"v":1,"run_id":"r1","seq":11,"t":9100,"type":"plan","plan":{"schema_version":"plan.v1","...":"§5"}}
{"v":1,"run_id":"r1","seq":12,"t":9120,"type":"run_completed","phase":"plan","usage":{"input_tokens":0,"output_tokens":0}}
```

---

## 5. Plan 스키마 (`plan.v1`)

AI는 plan 단계 마지막에 **`submit_plan` 도구**로 이 객체를 제출한다. plan 단계 도구 중 이것만 `strict: false` 다(§7 예외). 서버는 **`web/ai/schema/plan.schema.json` 전체로 JSON Schema 검증(ajv)** 을 하고, 그 위에 스키마로 표현하기 어려운 의미 조건(`fit≠suitable` 이면 `data_request` 필수, `in_scope:false` 면 `out_of_scope` 비어 있지 않음, `status:"new"` 면 `spec` 필수 등)을 손으로 검사한다. 실패하면 모델에 오류를 돌려 재제출시키거나(최대 2회) `error(code:"validation")`를 보낸다.

- 최상위 필드만 확인하는 검사로는 부족하다. `sources[]`·`substitute`·`axes[].spec`(§7 `AxisSpec`: `op` 허용값, `a/b.fields` 존재)·`out_of_scope[]`·`execution_steps[]`·`new_assets[]` 의 항목 형태까지 검증해야 한다. 여기서 놓친 오류는 execute 에서야 드러나며, 그때는 이미 사용자가 승인한 뒤다.
- **예외(2026-09-19, FE 합의): `submit_plan` 입력(모델이 제출한 plan)에 한해, ajv 오류가 "전부" `additionalProperties`(정의 안 된 필드) 일 때만 서버가 그 필드들을 지우고 조용히 통과시킨다.** 다른 종류의 오류가 하나라도 섞이면 지금처럼 거부하고 재제출시킨다. 이 처리는 §10.4 "재제출 최대 2회" 횟수에 넣지 않는다(모델 쪽에서는 한 번에 통과한 것과 같다) — 형 변환·기본값 채우기는 하지 않고 지우기만 한다(ajv 의 전역 `removeAdditional` 옵션은 쓰지 않는다, 정의 안 된 필드에 한해 서버가 직접 경로를 찾아 지운다). 지운 내용(경로·값)은 **서버 콘솔 로그와 녹화 파일 최상위 `stripped_fields: [{path, value}]` 에만** 남는다 — SSE 이벤트·화면에는 절대 나가지 않는다(녹화의 `events` 는 여전히 SSE 로 보낸 것과 byte 단위로 같다, §11). **이 예외는 `submit_plan`(모델 출력)에만 적용된다** — execute 가 FE 로부터 받은 `plan` 을 재검증할 때(§4.1) 정의 안 된 필드가 있으면 지금처럼 그냥 거부한다(자동 정리 없음). 구현: `web/ai/tools/submit_plan.js`.

```ts
type Plan = {
  schema_version: "plan.v1";
  query: string;
  in_scope: boolean;                       // 전부 범위 밖이면 false (§9)
  understanding: {
    summary: string;                       // 2~3문장. "…하는 요청으로 이해했습니다."
    goal: string;                          // 예: "추가 캐시백 차등 적용의 우선 검토 후보 격자 찾기"
    region: string;                        // 예: "대구광역시"
    spatial_unit: string;                  // 예: "SGIS 500m 격자"
    target_rule: string;                   // 예: "대구 내부 & 점포 10개 이상 (833격자)"
    time_basis: string;                    // 예: "SGIS 2024 · 상가정보 2026-06-30 · 인허가 2026-09-07"
  };
  assumptions: string[];                   // 질문이 모호해 AI가 가정한 것
  data_needs: DataNeed[];
  axes: AxisPlan[];
  deliverables: Deliverable[];
  new_assets: NewAsset[];                  // 실행 중 새로 만들어 사용자가 저장할 수 있는 축·데이터 (없으면 [])
  out_of_scope: { request: string; reason: string }[];
  execution_steps: { id: string; label: string }[];   // execute 로딩에 보여줄 예정 단계
  caveat_summary: string;                  // 정성적 신뢰도 요약. 숫자 점수 금지
};

type DataNeed = {
  id: string;                              // "need_payment"
  need: string;                            // "격자별 결제 규모"
  fit: "suitable" | "partial" | "substitute" | "unavailable";
  sources: SourceRef[];                    // 실제로 쓸 자료 (fit=unavailable 이면 빈 배열)
  reason: string;                          // 판정 이유 한 줄
  substitute?: { label: string; sources: SourceRef[]; caveat: string };
  data_request?: DataRequest;              // fit 이 suitable 이 아니면 필수 — "이런 데이터가 있으면 적합한 지표를 만들 수 있다"
  warnings: { level: "info" | "caution" | "high"; text: string; evidence: string }[]; // evidence 예: "DATA_INVENTORY C-15"
  decision_required: boolean;              // 사용자 선택이 필요한가
  default_decision: "accept" | "use_substitute" | "exclude";
};

type DataRequest = {
  data: string;                            // 필요한 데이터. 예: "대구로페이 가맹점별 결제 금액·건수"
  granularity: string;                     // 필요한 단위. 예: "가맹점 주소(또는 500m 격자) 단위, 월별"
  enables: string;                         // 확보하면 산출할 수 있는 것
  where_to_find: string;                   // 확보처. 문서로 확인된 것만 쓰고, 모르면 반드시 "확인 필요"를 포함
};

type NewAsset = {
  id: string;                              // artifact.save.asset_id 와 같은 값
  kind: "axis" | "dataset";
  name: string;
  description: string;
  from: string[];                          // 입력 필드·파일. 예: ["metrics.emp_2024", "metrics.pop_2024"]
};

type SourceRef = {
  kind: "raw" | "generated";               // raw = data/ 원본(보유 자료), generated = 분석 산출물(생성 자료)
  ref: string;                             // raw: data/ 상대경로 · generated: "meta.axis_definitions.axis3" 또는 "metrics.store_cnt"
  label: string;                           // 사람이 읽는 이름
};

type AxisPlan = {
  id: string;                              // 기존: "axis1".."axis4" · 신규: "new_<slug>"
  name: string;                            // "경쟁 압력"
  status: "existing" | "new";
  role: "priority_tier" | "within_type_sort" | "typology" | "descriptive";
  formula_display: string;                 // 한글 식. 예: "경쟁 압력 = 점포 수 ÷ (2024년 인구 + 2024년 종사자 수)".
                                            // §7 [E](2026-09-19)부터 모델이 안 써도 된다(모델 입력
                                            // 스키마에서 뺐다) — 서버가 항상 생성해 덮어쓴다
                                            // (web/ai/tools/axis_formula.js). 기존 축(axis1~4)은
                                            // 고정 문자열, 새 축은 spec 에서 필드 라벨 기반 생성.
  spec?: AxisSpec;                         // status=new 일 때 필수 (§7 compute_axis 입력과 동일)
  null_rule: string;                       // "분모가 0이거나 입력 중 하나라도 null 이면 null"
};

type Deliverable = {
  id: string;
  kind: "report" | "chart" | "map" | "table" | "axis";
  title: string;
  purpose: string;                         // 왜 필요한가
};
```

### 5.1 fit 판정 기준 (임의 판단 금지, 근거 필수)

| fit | 기준 | 예 |
|---|---|---|
| `suitable` | 필요한 개념을 직접 측정한 필드가 있고 알려진 한계가 결론을 바꾸지 않음 | 최근 3년 폐업 수 → `permit_closed_3y` |
| `partial` | 필드는 있으나 결측·마스킹·커버리지 한계가 결론에 영향 | 사업체 수 → `biz_2024` (0에 마스킹 섞임, C-15) |
| `substitute` | 원하는 개념의 데이터가 없어 다른 지표로 대신 | 결제 규모 → 가맹 가능 점포 수 |
| `unavailable` | 쓸 수 있는 자료도 대체도 없음 | 유동인구, 캐시백 효과 |

- `warnings[].evidence`는 `docs/` 문서의 절·항목 번호를 쓴다. 근거를 못 찾으면 `"확인 필요"`.
- **적합한 데이터가 없으면**(`partial`·`substitute`·`unavailable`) 보유 자료 중 쓸 수 있는 것을 `sources`/`substitute`로 추천하고, **`data_request`로 "어떤 데이터가 있으면 적합한 지표를 산출할 수 있는지"를 반드시 제시**한다. 사용자가 그 데이터를 따로 확보할 수 있게 하는 것이 목적이다.
- `data_request.where_to_find`에 존재가 확인되지 않은 기관·서비스를 단정해 쓰지 않는다. 추정이면 "확인 필요"를 붙인다.
- **신뢰도를 숫자(%, 점수)로 만들지 않는다.** 등급 + 이유만 쓴다.

### 5.2 보조 축(`role: "descriptive"`) 선정 기준

대표 질문은 기존 4축·배분 결과만으로 답이 나온다. 그런데도 보조 축을 만드는 이유는 **후보 목록이 "왜 이 격자인가"를 설명하지 못하기 때문**이다. 기존 4축은 전부 **한 시점의 수준(level)** 이라, 뽑힌 격자가 나아지는 중인지 나빠지는 중인지는 어느 축도 말해주지 않는다. 사용자가 지도에 올리고 생성 자료로 남길 새 축을 만드는 것 자체도 시연의 목적이다.

**만드는 조건 — 전부 만족할 때만 만든다.**

1. **기존 축과 개념이 겹치지 않는다**(§9-13). 단 **기존 축이 상쇄해 버린 성분을 분해하는 것은 새 정보로 본다.** 예: Axis 2는 `(개업−폐업)` 순증이라 "개업도 폐업도 많은 격자"와 "둘 다 적은 격자"가 같은 값으로 보인다. 폐업 쪽만 보는 축은 겹치기가 아니다.
2. **`metrics.json` 필드만** 쓰고 §7 `AxisSpec` 단일 연산(`ratio`/`difference`/`growth_rate`)으로 표현된다.
3. **기간·분모 선택에 근거가 있다.** `get_data_limitations` 결과로 설명되지 않는 임의 기간을 쓰지 않는다. 예: 사업체 시계열은 `biz_panel_step`(C-18, 2019→2020 계단) 때문에 **2020년을 시작점**으로 잡는다. 인구는 해당 한계가 없어 2018→2024 전 구간을 쓴다. 폐업은 `permit_coord_missing`(C-20) 때문에 전체 기간 `permit_closed_cnt` 대신 **최근 3년 `permit_closed_3y`** 를 쓴다.
4. **배분·tier에 쓰지 않는다.** `role: "descriptive"`, artifact `notes` 첫 줄에 "보조 축 — 추가 캐시백 배분에는 쓰지 않음", 0/3/5%p 결과를 바꾸지 않는다.
5. **2~4개.** 더 만들면 화면이 산만하고 검증도 안 된다.

`plan.deliverables` 에는 **보조 축 전체를 `kind:"axis"` deliverable 1개로 묶어** 예고하고(fixture 의 `d_support_axes`), `plan.axes[]` 에는 축마다 한 항목씩(`status:"new"`, `spec` 필수) 넣는다. execute 에서는 **축마다 `artifact` 를 하나씩** 낸다 — deliverable 개수와 artifact 개수는 여기서만 1:N 이다.

**고를 때의 우선순위**: ① 최근 변화(기존 4축에 아예 없는 차원) → ② 기존 축이 상쇄한 성분의 분해 → ③ 그 외.

fixture의 3개가 이 기준에서 나온 결과다 — 음식점 폐업 압력(②, `permit_closed_3y / permit_open_cnt`) · 사업체 증가율 2020→2024(①, 조건 3으로 기간 결정) · 인구 변화율 2018→2024(①).

**인수 기준은 이름이 아니라 성질이다.** live 결과가 fixture와 글자 그대로 같을 필요는 없다(시연은 녹화본을 쓴다). ⓐ 2~4개 ⓑ 전부 변화 축이거나 분해 축 ⓒ `role="descriptive"` 이고 배분 미사용 ⓓ 기간·분모 선택이 `limitations` 로 설명됨 — 이 네 가지면 통과다. 조건을 만족하는 축이 하나도 없으면 **만들지 않는 것이 맞다**(`new_assets: []`).

대체 축(유동인구의 "근무 인구 비중")은 여기 해당하지 않는다. 그건 사용자 선택이 걸린 `substitute` 이고 `role` 도 다르다.

---

## 6. Artifact 스키마 (`artifact.v1`)

execute 단계에서 **서버가** 도구 결과로 artifact를 조립해 `artifact` 이벤트로 보낸다. **AI가 data 배열이나 숫자를 직접 쓰지 않는다.**

```ts
type Artifact =
  | { schema_version: "artifact.v1"; id: string; kind: "report"; title: string;
      markdown: string;                    // AI 작성. 숫자는 facts 에 있는 값만 인용
      facts: { id: string; label: string; value: number | string | null; unit?: string; source_call_id: string }[] }
  | { schema_version: "artifact.v1"; id: string; kind: "chart"; title: string;
      chart: {
        type: "bar" | "stacked_bar" | "line" | "histogram";
        x: { field: string; label: string };
        y: { field: string; label: string; unit?: string };
        series?: { field: string; label: string };
        data: Record<string, number | string | null>[];   // 서버가 계산
      };
      notes: string[];                     // 해석 주의(예: "값 없음 84격자 제외")
      source: { tool: string; call_id: string; input: unknown } }
  | { schema_version: "artifact.v1"; id: string; kind: "map"; title: string;
      layer:
        | { type: "builtin"; id: "overview" | "type" | "axis1" | "axis3" | "axis4" | "rate" }
        | { type: "axis"; axis_id: string; bins: number[];                 // 서버가 분위수로 계산
            values: Record<string, number | null>;                         // grid_cd → 값 (분석 대상만)
            format?: "percent" | "number";                                 // 범례 표시 형식
            unit?: string };                     // §4(2026-09-20, FE 합의) 선택 필드. 있으면 소수
                                                  // 첫째 자리 + 이 단위로 표시(예: axis1 "배").
                                                  // 대부분의 축엔 없다 — 그런 값엔 이 표시 규칙이
                                                  // 안 맞기 때문(원/㎡ 등).
      notes: string[] }
  | { schema_version: "artifact.v1"; id: string; kind: "table"; title: string;
      columns: { key: string; label: string; unit?: string }[];
      rows: Record<string, number | string | null>[];
      download_name: string;
      save?: SaveInfo }                    // 파생 데이터로 저장 가능할 때
  | { schema_version: "artifact.v1"; id: string; kind: "axis"; title: string;   // compute_axis 로 만든 새 축
      spec: AxisSpec;
      formula_display: string;             // 서버가 생성(§5 AxisPlan.formula_display 주석 참고)
      null_rule: string;
      format?: "percent" | "number";       // §7 [D](2026-09-19): growth_rate=항상 percent,
                                            // difference=항상 number, ratio=분자·분모 필드의
                                            // data_catalog.json unit 이 같으면 percent·다르면
                                            // number(판정이 안 되면 number 로 대체, §7[D-2]).
                                            // 기존 4축(axis1~4)은 이 규칙 대신 서버 고정값을
                                            // 쓴다(web/ai/tools/axis_format.js).
      unit?: string;                       // §4(2026-09-20, FE 합의) 선택 필드. 있으면 소수 첫째
                                            // 자리 + 이 단위로 표시한다(예: axis1 "배" — 종사자
                                            // 수가 거주인구의 몇 배인지). 대부분의 축엔 없다 —
                                            // FE 표시 규칙(소수 첫째 자리)이 원/㎡ 같은 값엔 안
                                            // 맞기 때문. map artifact 의 axis 레이어도 같은 값을
                                            // 그대로 갖는다(위 참고).
      stats: { n: number; n_null: number; null_reasons: Record<string, number>;
               quantiles: { p10: number|null; p25: number|null; p50: number|null; p75: number|null; p90: number|null } };
      values: Record<string, number | null>;   // grid_cd → 값 (서버 계산)
      notes: string[];
      save: SaveInfo };

type SaveInfo = {
  asset_id: string;                        // plan.new_assets[].id 와 같게
  kind: "axis" | "dataset";
  name: string;                            // 생성 자료 서랍에 보일 이름
  description: string;
};
```

- `builtin` 레이어 id는 FE `web/src/layers.js`에 이미 있는 것만 쓴다(`overview`, `type`, `axis1`, `axis3`, `axis4`, `rate`).
- `null`은 그대로 보낸다. FE가 "값 없음"으로 따로 표시한다.
- **저장은 사용자가 한다.** 서버·AI는 `save` 정보만 붙이고 저장하지 않는다. FE가 결과물의 "생성 자료에 저장" 버튼으로 브라우저에 저장하고, 서랍에 "AI 생성 · 검증 전"으로 표시한다.
- `compute_axis`로 만든 축은 반드시 `kind:"axis"` artifact로 한 번 보내 정의·분포·결측을 사용자가 확인할 수 있게 한다. FE는 map artifact가 없는 축도 25·50·75% 분위수 구간으로 **지도 레이어로 자동 추가**한다.
- **저장 대상은 다른 분석에서 재사용할 수 있는 격자 단위 파생 지표(축·변수)만이다.** 이번 질문의 결과표(예: 우선 검토 후보 목록)에는 `save`를 붙이지 않는다.
- 요청에 직접 필요하지 않은 새 축을 만들 때는 `role: "descriptive"`(보조 축)로 두고, 기존 확정 로직(예: 0/3/5%p 배분)을 바꾸지 않는다고 계획·보고서에 명시한다.
- 보고서 `markdown`에서 facts에 없는 숫자가 보이면 서버가 `status(state:"warn")`로 알린다(간단한 정규식 대조로 충분).
  - `submit_report` 줄을 갱신하지 말고 **새 step**(예: `id: "<submit_report의 id>_facts"`, label `보고서 수치 대조`, detail `근거 수치에 없는 숫자 2개`)으로 낸다. 문제가 없으면 이 줄은 내지 않는다(성공 시 침묵).
  - 오탐을 줄이려면 **세 자리 이상 정수와 소수만** 검사하고, 콤마·`%`·`격자`·`억` 같은 단위를 떼고 비교한다. 연도(2018·2024 등)·문서 번호(C-15)·율(0·3·5%p)·분위수 표기는 제외한다.

---

## 7. 도구 목록 (서버 실행, 전부 읽기 전용)

모든 도구는 `strict: true`, `additionalProperties: false`. **예외: `submit_plan` · `build_chart` · `build_map` · `build_table` 은 `strict: false`** — `submit_plan` 은 live 1차 실행(2026-09-16)에서 Plan 전체를 strict 로 걸면 API 가 `The compiled grammar is too large` 400 을 냈고(중첩 배열·객체·enum 이 제약 디코딩 문법 한계를 넘음), `build_*` 셋은 `query`/`layer` 가 합집합이라 `oneOf` 가 필요한데 strict 도구 스키마가 `oneOf` 를 지원하지 않는다(2026-09-19 `count_tokens` 로 재현, `AI_PART_STATUS.md` §7㉒). 이 넷은 서버가 ajv 로 입력 스키마 전체를 검증한다(`submit_plan` 은 §5, `build_*` 는 `validate_tool_input.js`). 다른 도구를 strict 에서 빼려면 같은 근거(재현 기록)가 있어야 한다. 결과는 **짧은 JSON 문자열**로 돌려준다(행 전체를 모델에 넣지 말 것 — 요약·집계만).

| 이름 | 단계 | 입력 | 출력 요약 | status.label |
|---|---|---|---|---|
| `get_data_inventory` | plan | `{scope: "raw"\|"generated"\|"all", search?: string}` | 데이터셋 목록(이름·형식·건수·설명). generated 에는 요청의 `saved_assets` 포함. **`generated`를 먼저, `raw`를 나중에** 호출한다(§9-13) | 생성 자료 확인 / 보유 자료 확인 |
| `get_field_catalog` | plan, execute | `{fields?: string[]}` | §8.3 항목 | 데이터 사전 확인 |
| `get_data_limitations` | plan | `{topics?: string[]}` | §8.4 항목 | 데이터 한계 확인 |
| `aggregate_grids` | plan, execute | `AggregateQuery` | `{rows, n_rows_used, n_null_by_field}` | 격자 집계 |
| `compute_axis` | execute (plan 에서는 미리보기 허용) | `AxisSpec` | `{axis_id, n, n_null, null_reasons, quantiles:{p10,p25,p50,p75,p90}}` + execute 에서는 서버가 `kind:"axis"` artifact 방출 | 새 축 계산 |
| `build_chart` | execute | `{title, type, query: AggregateQuery \| {axis_id, histogram_bins}, x, y, series?}` | `{artifact_id, n_points}` + 서버가 `artifact` 방출 | 그래프 생성 |
| `build_map` | execute | `{title, layer: {type:"builtin", id} \| {type:"axis", axis_id}}` | `{artifact_id}` + `artifact` 방출 | 지도 레이어 준비 |
| `build_table` | execute | `{title, query: ListGridsQuery \| AggregateQuery, download_name}` | `{artifact_id, n_rows}` + `artifact` 방출 (행 전체는 artifact 에만) | 표 생성 |
| `submit_plan` | plan (마지막) | `{plan: Plan}` | `{ok}` 또는 검증 오류 | 계획 정리 |
| `submit_report` | execute (마지막) | `{title, markdown, facts}` | `{artifact_id}` + `artifact` 방출 | 보고서 작성 |

```ts
type AggregateQuery = {
  population: "analysis_target" | "in_daegu" | "all";          // 기본 analysis_target (833)
  filter?: {
    type_id?: number[]; tier?: (0|1|2)[]; rate_c?: (0|0.03|0.05)[];
    axis1_class?: ("高"|"低")[]; axis3_class?: ("高"|"低")[]; axis4_class?: ("高"|"低")[];
    adm_dong?: string[];
  };
  group_by: ("type_id"|"type_label"|"tier"|"rate_c"|"adm_dong"|"axis1_class"|"axis3_class"|"axis4_class")[];
  measures: { op: "count"|"sum"|"mean"|"median"|"null_count"; field?: string; as: string }[];
};

// 격자를 한 줄씩 나열하는 목록 질의. 집계(AggregateQuery)와 용도가 다르다 — 묶지 않는다.
type ListGridsQuery = {
  population: "analysis_target" | "in_daegu" | "all";
  filter?: /* AggregateQuery.filter 와 동일 */;
  columns: string[];        // grid_cd, adm_dong, type_id, type_label, tier, rate_c, axis2_value,
                            // axis2_undefined_reason, metrics.json 필드, compute_axis 로 만든 축 id
  sort?: { field: string; direction: "asc" | "desc"; nulls?: "last" | "first" }[];
  limit?: number;           // 기본 없음(대상 전체). 서버 하드 상한 5,000행
};

type AxisSpec = {
  id: string;                     // "new_emp_growth"
  name: string;
  op: "ratio" | "difference" | "growth_rate";   // growth_rate = (a-b)/b
  a: { fields: string[] };        // 합산. metrics.json 필드만
  b: { fields: string[] };
  population: "analysis_target" | "in_daegu";
};
```

구현 규칙:
- 입력 필드 중 하나라도 `null`이면 결과 `null`(사유 `"입력 결측"`). 분모 합이 0이면 `null`(사유 `"분모 0"`). **0으로 채우지 않는다.**
- `sum/mean/median`은 `null`을 제외하고 계산하고, 제외 건수를 `n_null_by_field`로 반드시 돌려준다.
- **가중합·복합 점수 금지.** 새 축은 `ratio / difference / growth_rate` 한 가지 연산만.
- `rate_c`는 `allocation.json`에서, `tier`도 `allocation.json`에서 조인한다(키 `grid_cd`).
- `compute_axis` 결과는 **실행(run) 메모리에만** 둔다. 파일로 쓰지 않는다.
- **분위수(`quantiles`)는 그 축의 유효값만 오름차순 정렬해 선형 보간으로 구한다**(numpy·pandas 기본과 같음): `pos = (n-1)*q`, `lo/hi` 양끝 값을 `pos-lo` 로 보간. 값이 하나도 없으면 `null`. 기준 집합은 **그 축 자신의 유효값**이지 아래 4축 임계값의 828격자가 아니다. 구현 원본은 `web/scripts/build-ai-fixtures.mjs` 의 `quantile()`·`computeAxis()`.
- **기존 4축의 임계값을 다시 계산하지 않는다.** `meta.axis_definitions.thresholds.values` 를 그대로 읽어 쓴다(§8.2).
- **`population` 필터를 먼저 적용하고 센다.** `null` 의 의미가 필드마다 다르다(§8.3): `rate_c`·`pay_*` 는 대구 밖만 null, `tier`·`axis*_class` 는 유형 확정 대상 외 전부 null. 필터를 빼면 고정 수치(§8.2)와 어긋난다.
- **`build_table` 의 행 전체는 artifact 로만 간다.** 모델에는 `{artifact_id, n_rows}` 요약만 돌려준다. 그래서 833행이어도 모델 컨텍스트에 부담이 없고, 상위 N 개로 자르지 않는다(CSV 내보내기가 전체 행이어야 한다). 화면은 100행만 미리보기.
- 후보 목록 표는 fixture(`web/src/ai/fixtures/execute.representative.json`)와 같은 결과여야 한다: 대상 `analysis_target` 833행 전체 · 열 `grid_cd, adm_dong, type_label, tier, rate_c, axis2_value, axis2_undefined_reason` · 정렬 `rate_c desc → tier desc → axis2_value asc(값 없음 뒤) → grid_cd asc` · `null` 유지. 생성 코드는 `web/scripts/build-ai-fixtures.mjs` 의 `candidateRows()`.
- **정렬 키의 `axis2_value` 는 표에 실리는 값(소수 4자리 반올림)을 쓴다 — 원값이 아니다.** 표시값과 정렬 순서가 어긋나면 안 되고(같은 `0.0167` 두 행의 순서를 사용자가 설명할 수 없다), Axis 2 는 분모가 1~2일 때 발산하는 대리지표라 소수 5자리 차이를 우선순위로 주장할 근거가 없다. 반올림 후 동점은 마지막 키 `grid_cd asc` 가 깬다 — 이 키는 그러라고 있는 것이고, 원값으로 정렬하면 사실상 한 번도 쓰이지 않는다. 실측상 이 규칙이 실제로 갈리는 곳은 833행 중 한 쌍(`마마02a64a` 0.016666… · `라마98b64b` 0.016736…)뿐이다.
- 구현은 특례를 두지 말고 **행을 만들 때(projection) 실수 열을 소수 4자리로 반올림**하고 그 행 값으로 정렬한다. 그러면 화면·CSV·정렬이 언제나 같은 값을 본다. 정수 열(원·격자 수)은 반올림해도 그대로다. 4자리에서 0이 되어버리는 축이 있으면 그 축은 표 열로 쓰지 말고 지도·분위수로 보여준다.
- 위 판단은 모델이 한다(system prompt). 서버는 **막지 않고 경고만** 한다: `build_table` 에서 원값이 0이 아닌데 반올림 후 `0` 이 되는 행이 있는 실수 열은 모델에 돌려주는 요약에 `warnings: [{column, n_rounded_to_zero, n_nonnull}]` 로 알린다. 모델은 이를 보고 열을 빼고 지도·분위수로 바꿀 수 있다. artifact 행은 그대로 둔다.

---

## 8. 데이터 레퍼런스 (AI가 알아야 할 사실)

### 8.1 파일 (`web/public/data/`, 서버에서 `fs`로 1회 로드 후 캐시)

| 파일 | 크기 | 구조 | 용도 |
|---|---:|---|---|
| `meta.json` | 15KB | 객체 | 개수·축 정의·임계값·유형 라벨·tier 정의·정책 요약·한계·기준일 |
| `typology.json` | 3.0MB | `{schema_version, key:"grid_cd", metadata, records[8692]}` | 4축 값·등급, 유형, 행정동 |
| `metrics.json` | 5.6MB | 동일 | 2018~2024 인구·사업체·종사자, 점포·인허가 |
| `allocation.json` | 4.8MB | 동일 | 정책 A/B/C 추가 캐시백율, 배정액, tier |
| `raw_inventory.json` | 88KB | `{scanned_on, tree}` | `data/` 원본 트리(보유 자료) |
| `grids.geojson` | 2.0MB | FeatureCollection | 지오메트리(FE 전용, AI 도구에서 불필요) |

필드 정의 원문: `docs/WEB_DATA.md`, `docs/MASTER_TABLE.md` §1, `docs/TYPOLOGY.md`, `docs/ALLOCATION.md`.

### 8.2 고정 수치 (검증 기준 — 도구 결과가 이와 다르면 버그)

전체 격자 8,692(대구 밖 2,718 + 대구 안 비대상 5,141 + 분석 대상 833) · 대구 내부 5,974 · 분석 대상 833 (`in_daegu && store_cnt >= 10`) · 유형 확정 828 · Axis 2 값 없음 84(분석 대상 기준) · 정책 C: +5%p 56 / +3%p 651 / 0%p 126 · 예산 90억 · 원본 파일 625개.

**4축 임계값의 모집단** (`meta.axis_definitions.thresholds`, mode `median`): **세 축(Axis 1·3·4)이 모두 유효한 828격자**의 중앙값이다. 축마다 따로 유효 격자를 세어 중앙값을 내면 값이 달라진다 — 실측: axis1 유효 828(우연히 일치), axis3 유효 829 → `0.032982` ≠ `0.032929`, axis4 유효 833 → `1,055,000` ≠ `1,055,500`. 8유형은 세 축이 모두 있어야 부여되므로 분류 가능한 격자로 기준을 잡은 것이며, 의도된 정의다(근거: `scripts/build_typology.py` `recompute_thresholds()`). **도구는 임계값을 재계산하지 말고 `meta.json` 값을 읽어 쓴다.**

> ⚠️ **이 수치는 전부 `analysis_target` 기준이다.** 필터 없이 세면 다른 값이 나온다 — 예: `rate_c == 0` 은 전체에서 5,267격자(비대상 5,141 + 대상 126). 모든 집계·목록 도구는 `population` 을 적용한 뒤 센다(기본 `analysis_target`).

### 8.3 `web/ai/knowledge/data_catalog.json` — 반드시 들어갈 필드

| 필드 | 파일 | 의미 | 단위 | `null`의 의미 | 주의 |
|---|---|---|---|---|---|
| `grid_cd` | 공통 | SGIS 500m 격자코드(8자) — 세 파일의 조인 키 | – | 없음 | 세 파일 모두 같은 8,692행 프레임, 키 집합 동일(실측) |
| `in_daegu` | typology | 격자 중심점이 대구 안 | bool | – | |
| `analysis_target` | typology | `in_daegu && store_cnt >= 10` | bool | – | |
| `adm_dong` | typology | 행정동 이름 | – | – | **시군구 필드는 웹 데이터에 없다** |
| `axis1_value` | typology | 수요 구조 `emp_2024/pop_2024` | 비율 | 계산 불가 | tier 계산에 쓰지 않음 |
| `axis2_value` | typology | 개·폐업 흐름 `(permit_open_3y − permit_closed_3y)/store_cnt_food` | 비율 | 미관측(사유: `axis2_undefined_reason`) | 0으로 채우지 않음. ⚠️ **분모 `store_cnt_food` 는 마스터 테이블에만 있고 웹 데이터 3개 파일에는 없다** — 도구로 조회·재계산할 수 없으니 "분모 크기를 함께 보여준다" 같은 지침을 쓰지 말 것. 분모 감각이 필요하면 `permit_open_cnt`(일반음식점 영업중 수)가 가장 가깝지만 출처가 달라 같은 수가 아니다 |
| `axis2_undefined_reason` | typology | Axis 2 가 `null` 인 사유 | – | Axis 2 에 값이 있으면 null | 값은 `최근3년 개폐업 0건` · `음식 점포 0` 두 가지뿐(실측). §7 `ListGridsQuery` 의 후보 표 열 |
| `axis3_value` | typology | 경쟁 압력 `store_cnt/(pop_2024+emp_2024)` | 비율 | 계산 불가 | 분모는 pop+emp (되돌리지 말 것) |
| `axis4_value` | typology | 고정비 부담: 격자 내 공시지가 필지 중앙값 | 원/㎡ | 필지 없음 | 2026-01-01 기준 |
| `axis{1,3,4}_class` | typology | 중앙값 기준 `高`/`低` | – | **축 값이 없어서가 아니라 8유형 분류가 안 된 격자**(비대상 포함, 7,864격자). 유형 미확정 5격자는 `axis4_value`가 있어도 class 는 null | 값이 있는지 보려면 `*_value` 를 본다 |
| `type_id`, `type_label` | typology | 8유형 | – | 유형 미확정(5격자) | |
| `pop_2018`~`pop_2024` | metrics | 총인구 | 명 | 통계 미제공(0 아님) | 0은 실제 0과 마스킹(<5)이 섞임 (C-15), ±7 노이즈 |
| `biz_2018`~`biz_2024` | metrics | 총사업체수 | 개 | 〃 | 마스킹 <3, ±4 노이즈. 2019→2020 계단 증가 (C-18) |
| `emp_2018`~`emp_2024` | metrics | 총종사자수 | 명 | 〃 | 〃 |
| `store_cnt` | metrics | 상가정보 점포 수(가맹 제외 업종 키워드 필터 적용) | 개 | 없음(0=진짜 0) | 제조·도매·금융·운수 미포함. 필터는 근사 (C-19) |
| `store_cnt_raw` | metrics | 〃 필터 미적용 | 개 | 없음 | |
| `permit_open_cnt` / `permit_closed_cnt` | metrics | 일반음식점 현재 영업중 / 폐업 수(전체 기간) | 개 | 없음 | 폐업 좌표 결측 편향 (C-20) |
| `permit_open_1y/3y`, `permit_closed_1y/3y` | metrics | 기준일(2026-09-07) 직전 1·3년 인허가·폐업 건수 | 개 | 없음 | `permit_open_cnt`와 정의 다름 |
| `permit_age_median/p25/p75` | metrics | 영업중 업소 업력 | 년 | 영업중 업소 0 | 2000~2002 등록 아티팩트 추정 (C-21) |
| `tier` | allocation | 압박 등급 0/1/2 (Axis 3 高 + Axis 4 高 개수) | – | 유형 확정 분석 대상 828격자 외 전부 null(7,864격자 = 대구 밖 2,718 + 대구 안 비대상 5,141 + 유형 미확정 target 5) | Axis 1 미사용 |
| `rate_c` | allocation | 정책 C 추가 캐시백 | 0 / 0.03 / 0.05 | **대구 밖 2,718격자만 null.** 대구 안 비대상 5,141격자는 null 이 아니라 값 `0.0` | **이 세 값 외 금지.** `rate_c == 0` 을 셀 때 반드시 `analysis_target` 필터를 건다 |
| `pay_weight`, `pay_amount_krw` | allocation | 결제 규모 **대리지표**(가맹 가능 점포 수 기반) | 비율 / 원 | `rate_c` 와 동일 — 대구 밖 2,718격자만 null | 실제 결제액 아님. 절대 금액 주장 금지 |
| `budget_c_krw` | allocation | 정책 C 의 격자별 배정액 | 원 | `rate_c` 와 동일 | 유형별 예산 비중(유형 8 = 42.24%)이 이 값의 합에서 나온다 (§8.2) |

### 8.4 `web/ai/knowledge/limitations.json` — 반드시 들어갈 항목

| id | 주제 | 내용 | 계획에서의 처리 | 근거 |
|---|---|---|---|---|
| `payment_absent` | 결제액 | 실제 대구로페이 결제 데이터 없음 | `substitute` → 가맹 가능 점포 수, caution | ALLOCATION.md |
| `footfall_absent` | 유동인구 | `data/`에 유동인구 없음 | `unavailable`, 대체 제안 시 종사자 수(방문 수요 아님) caution | DATA_INVENTORY §1 |
| `trade_area_absent` | 상권 경계 | 상권 폴리곤 없음 | 500m 격자로 대체, info | C-13 |
| `sgis_masking` | SGIS 0 | 소규모값 마스킹·노이즈 | `partial`, caution | C-15 |
| `biz_panel_step` | 사업체 시계열 | 2019→2020 계단식 증가, 원인 미판정 | 추세 분석 시 `partial`, high. **완화: 시작점을 2020년으로 잡으면 계단을 피한다**(마스킹 caution 은 유지) | C-18 |
| `franchise_exclusion` | 가맹 제외 | 공식 목록 없음, 키워드 근사 | caution | C-19 |
| `permit_coord_missing` | 인허가 좌표 | 폐업 건 좌표 결측 편향(최근 1·3년은 작음) | 전체 기간 지표 caution | C-20 |
| `permit_2000_artifact` | 인허가 연도 | 2000~2002 등록 급증 | 업력 지표 caution | C-21 |
| `subway_no_coords` | 도시철도역 | 좌표 없음(지오코딩 필요) | 역세권 분석 `unavailable` | C-16 |
| `bigstore_partial_coords` | 대규모점포 | 232건 중 61건 좌표 없음 | caution | C-7 |
| `no_household_500m` | 가구·주택 | 500m 격자에 없음(1km만) | `unavailable` 또는 1km 대체(해상도 경고) | DATA_INVENTORY §3 |
| `no_sigungu_field` | 시군구 | 웹 데이터에 시군구 필드 없음 | 행정동 단위로만 가능, 확인 필요 | typology.json |
| `gunwi_status` | 군위군 | 인구감소지역 지정 여부 확인 불가 | 확인 필요 | meta.limitations |
| `effect_not_modeled` | 효과 | 캐시백의 소비 이동·매출 효과 산출 안 함 | `out_of_scope` | CLAUDE.md |
| `raw_reprocessing` | 원본 재가공 | 3GB 원본(SHP·zip) 실시간 재가공 불가 | `out_of_scope`(시연) | 본 문서 |

---

## 9. 도메인 규칙 (system prompt에 반드시 포함)

1. 결측은 `null`로 유지한다. **0으로 채우지 않는다.** "값 없음"과 "0"을 구분해 말한다.
2. 추가 캐시백은 **0 / 3 / 5%p**만 말한다. 연속 율·다른 율을 제안하지 않는다.
3. 캐시백의 **효과(매출 증가, 소비 이동)를 예측·주장하지 않는다.** 요청받으면 `out_of_scope`.
4. 결제액은 **대리지표**다. 절대 금액으로 해석하지 않는다.
5. 결과는 **지원 확정이 아니라 우선 검토 후보**다.
6. 새 가중합·복합 점수를 만들지 않는다. 새 축은 단일 연산(§7 `AxisSpec`)만.
7. 모르는 것은 `확인 필요`. 그럴듯하게 채우지 않는다.
8. **숫자는 도구 결과에 있는 것만** 쓴다. 기억이나 추정으로 숫자를 쓰지 않는다.
9. 압박 등급(tier)은 Axis 3·Axis 4만, 유형 내 정렬은 Axis 2, Axis 1은 유형 구분용이다.
10. 사용자에게는 한국어, 짧은 문장, 도구 이름·영문 필드명은 괄호 보조로만.
11. plan 단계에서는 **결과물을 만들지 않는다**(build_* 호출 금지). 계획 제출로 끝낸다.
12. 첨부 파일은 이름만 전달되며 내용은 분석에 쓰지 않았다고 밝힌다.
13. **자료는 생성 자료부터 검토한다.** 찾는 순서는 다음과 같다.
    1. **검증된 분석 산출물**(생성 자료의 분석 축·파생 데이터: 4축·유형·압박 등급·배분). 이미 결측·경계 처리가 확정돼 있어 결과가 기존 분석과 어긋나지 않는다.
    2. **사용자가 저장한 AI 생성 자료**(`saved_assets`). 정의(식·기간·대상)가 요청과 같을 때만 재사용하고, "AI 생성 · 검증 전" caution 경고를 붙인다. 정의가 다르면 새로 계산한다.
    3. **웹 데이터 필드로 새 축 계산**(`metrics.json` 필드, §7 `AxisSpec`).
    4. **보유 자료(`data/` 원본)**. 위에서 해결되지 않을 때 원본에 필요한 자료가 있는지 확인한다. 시연 중 원본 재가공은 하지 않으므로, 원본에만 있으면 `data_request` 또는 `out_of_scope`로 안내한다.
    - **`보유 자료 확인`(`get_data_inventory(scope:"raw")`) 생략 조건**: `fit` 이 `suitable` 이 아닌 data_need 가 **하나라도 있으면(= `data_request` 를 낼 때) 반드시 부른다.** "우리에게 없다"는 판정은 원본까지 확인했다는 근거가 있어야 한다. 모든 data_need 가 `suitable` 이면 생략해도 된다. 부를 때는 `생성 자료 확인` 다음이다. (live 1차 인수 테스트 1에서 결제 규모가 `substitute` 인데 생략된 사례가 있어 명문화)
    - 이 순서는 **찾는 순서일 뿐 적합도 판정 기준이 아니다.** 기존 축이 요청한 개념을 측정하지 않으면(예: 유동인구 ↔ 수요 구조 Axis 1) 억지로 끼워 맞추지 말고 `fit`을 낮게 판정한다.
    - 기존 산출물과 같은 이름·의미의 축을 다른 식으로 새로 만들지 않는다(예: Axis 3 분모를 `pop`으로 바꾼 "경쟁 압력"). 필요하면 다른 이름의 보조 축으로 만든다.
14. **결과를 낼 때는 후보를 설명할 보조 축을 함께 만들지 판단한다**(§5.2). 기존 4축은 전부 한 시점의 수준이라 "나아지는 중인지"를 말해주지 못한다. §5.2의 다섯 조건을 모두 만족하는 축만 만들고, 없으면 만들지 않는다. 만든 축은 배분·tier·0/3/5%p 결과에 절대 넣지 않는다.

---

## 10. Claude API 구현 가이드 (Node, Vite 미들웨어)

### 10.1 설정

- 패키지: `@anthropic-ai/sdk` (Node 쪽에서만 import). `web/package.json`의 **dependencies**에 추가해도 되지만 `web/src/**`에서 import 하지 않는다.
- 모델: **`claude-opus-5`** (날짜 접미사 붙이지 말 것). 사고(thinking)는 Opus 5 기본값(adaptive) 그대로 둔다.
- 키: `web/.env.local`에 `ANTHROPIC_API_KEY=...`. **`VITE_` 접두사를 붙이지 않는다**(붙이면 브라우저 번들에 노출됨). 플러그인에서 `loadEnv(mode, process.cwd(), "")`로 읽는다.
- 긴 응답·도구 루프이므로 **스트리밍** 사용.
- `stop_reason === "refusal"`이면 `error(code:"refusal")`. Opus 5에서는 서버측 fallback 옵션 사용을 공식 문서로 확인해 적용 권장.
- system prompt(§9)와 도구 정의는 **요청마다 바이트가 같게** 유지(프롬프트 캐시가 잘 먹는다). 날짜·run_id 같은 가변 값은 system에 넣지 않는다.

### 10.2 Vite 플러그인 뼈대

```js
// web/ai/vitePlugin.js
import { loadEnv } from "vite";
import { handlePlan } from "./routes/plan.js";
import { handleExecute } from "./routes/execute.js";

export function jungcheckAi() {
  return {
    name: "jungcheck-ai",
    apply: "serve",                                   // 개발 서버에서만
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), "");
      server.middlewares.use("/api/ai/health", (req, res) => { /* JSON 응답 */ });
      server.middlewares.use("/api/ai/plan", (req, res) => handlePlan(req, res, env));
      server.middlewares.use("/api/ai/execute", (req, res) => handleExecute(req, res, env));
    },
  };
}
// web/vite.config.js 에서: plugins: [react(), jungcheckAi()]   ← FE와 합의 후 1줄 추가
```

### 10.3 스트리밍 도구 루프 → 이벤트 방출 (핵심 패턴)

진행 상태를 도구 호출 단위로 정확히 내보내야 하므로 **수동 루프**를 권장한다(아래는 SDK 공식 문서의 Streaming Manual Loop 패턴에 이벤트 방출을 붙인 형태).

```js
// web/ai/agent/loop.js  (골격)
import Anthropic from "@anthropic-ai/sdk";

export async function runAgent({ apiKey, system, tools, messages, executeTool, emit, signal }) {
  const client = new Anthropic({ apiKey });

  while (true) {
    const stream = client.messages.stream(
      { model: "claude-opus-5", max_tokens: 64000, system, tools, messages },
      { signal },
    );
    stream.on("text", (delta) => emit({ type: "message_delta", text: delta }));
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      emit({ type: "error", code: "refusal", message: "요청을 처리할 수 없습니다.", retryable: false });
      return;
    }
    if (message.stop_reason === "end_turn") return message;
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }

    const toolUses = message.content.filter((b) => b.type === "tool_use");
    messages.push({ role: "assistant", content: message.content });

    const results = [];
    for (const tu of toolUses) {                       // 병렬 실행해도 되지만 결과는 한 user 메시지에 모은다
      const stepId = tu.id;
      emit({ type: "status", step: { id: stepId, label: labelOf(tu.name), state: "running", tool: tu.name } });
      try {
        const { content, detail, state = "done" } = await executeTool(tu.name, tu.input, { emit });
        emit({ type: "status", step: { id: stepId, label: labelOf(tu.name), state, detail } });
        results.push({ type: "tool_result", tool_use_id: tu.id, content });
      } catch (err) {
        emit({ type: "status", step: { id: stepId, label: labelOf(tu.name), state: "error", detail: "도구 실행 실패" } });
        results.push({ type: "tool_result", tool_use_id: tu.id, content: String(err.message), is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
}
```

- `emit`은 공통 필드(`v, run_id, seq, t`)를 채워 SSE로 쓰고, `record`면 배열에도 쌓는다.
- `tool_use.input`은 반드시 객체로 받아 쓴다(문자열 매칭 금지).
- 도구 정의 예시(strict):

```js
{
  name: "aggregate_grids",
  description: "분석 대상 격자를 필터·그룹별로 집계한다. 숫자가 필요하면 반드시 이 도구를 쓴다.",
  strict: true,
  input_schema: {
    type: "object",
    properties: { population: { type: "string", enum: ["analysis_target", "in_daegu", "all"] }, /* … §7 */ },
    required: ["population", "group_by", "measures"],
    additionalProperties: false,
  },
}
```

### 10.4 단계별 종료 조건

- plan: `submit_plan` 도구가 검증을 통과하면 서버가 `plan` 이벤트 → `run_completed`를 보내고 루프를 끝낸다. `end_turn`인데 `submit_plan`이 없으면 "계획을 제출하라"는 user 메시지를 1회 추가, 그래도 없으면 `error(validation)`.
- execute: 사용자가 승인한 `plan.deliverables`를 모두 만들고 `submit_report`로 끝낸다. `decisions`가 `exclude`인 data_need 는 사용하지 않는다.
- **`decisions` 는 `plan.data_needs` 전부가 온다** — `decision_required:false` 인 것도 `default_decision` 값으로 채워져 온다(FE 구현: `web/src/state.js` 의 `AI_EVENT` 에서 plan 수신 시 전량 초기화). 서버는 그래도 **키가 빠지면 `default_decision` 으로 보정**하고, 모르는 `need_id` 나 허용되지 않은 값이면 `error(code:"validation")`.
- **선택 때문에 만들 수 있는 산출물이 없으면 모델을 부르기 전에 중단한다.** 판정 조건: `fit === "unavailable"` 인 data_need 가 `exclude` 되었을 때. 그 need 는 `sources` 가 비어 있고 대체안마저 거부된 것이라 쓸 자료가 0 이다. → `error(code:"validation", retryable:false)` + 사용자용 한국어 메시지. mock 과 같은 문구를 쓴다: `"유동인구 대체 지표를 빼면 분석할 데이터가 남지 않습니다. 대체 지표를 사용하거나 필요한 데이터를 확보한 뒤 다시 요청해 주세요."` (`web/src/ai/client.js` 의 `EXECUTE_BLOCKED_MESSAGE`).
  - 빈 산출물 + 설명 보고서로 끝내지 않는다. 결과가 아닌 것을 보고서 모양으로 주면 안 되고, API 호출 비용·시간도 그냥 나간다. FE는 이 오류를 재시도 버튼 없는 안내로 그리고, 위의 계획 카드에 **"선택 바꿔 다시 실행"** 버튼이 남는다 — 사용자가 바로 되돌릴 수 있다.
  - 이 조건이 나중에 너무 뭉툭해지면(예: 부수적인 `unavailable` need 하나 때문에 막힘) `DataNeed` 에 `blocking: boolean` 을 추가하는 것으로 바꾼다. 지금은 필요 없다.
- **plan 단계의 계산은 "사용자가 선택하는 데 필요한 숫자"까지만 한다.** `compute_axis` 미리보기를 plan 에서 부를지는 여기서 갈린다.
  - 부른다: 대체 축을 쓸지 **사용자가 결정해야 할 때**. 값이 몇 격자에 있는지 모르면 결정할 수 없다 → `새 축 계산` status 로 보여준다(`plan.footfall.json` 의 `s3`).
  - 부르지 않는다: 실행 중 부수적으로 만들 축(보조 축 등)처럼 **사용자 선택과 무관할 때**. `plan.axes[]` 에 예고만 하고 계산은 execute 로 미룬다(`plan.representative.json`). plan 은 짧게 끝나는 편이 시연에 좋다.
- 전체 시간 상한 초과 시 `error(code:"upstream", retryable:true)`. **plan = 360초**(live 실측 47~165초 + 도구 호출 7개로 늘어난 재제출 시나리오에서 240초로는 부족함을 확인해 상향 — `routes/plan.js` `PLAN_TIME_LIMIT_MS`). **execute = 600초** (`routes/execute.js` `EXECUTE_TIME_LIMIT_MS`).
  - 상한은 **경과 시간 기준으로 진행 중인 턴까지 중단**한다(턴 시작 전에만 확인하면 이미 시작된 긴 턴을 못 막는다 — 실측 127초 턴). 중단돼도 그때까지 보낸 `status` 는 화면에 남는다.
  - 시연은 replay 로 하므로 live 의 대기 시간은 시연에 영향이 없다. 다만 녹화용 실행이 상한에 걸리면 다시 돌려야 한다.

---

## 11. 녹화 / 재생 형식

```json
{
  "v": 1,
  "phase": "plan",
  "query": "대구로페이 추가 캐시백을 …",
  "model": "claude-opus-5",
  "recorded_at": "2026-09-20T14:30:12+09:00",
  "request": { "query": "…", "attachments": [] },
  "events": [ { "v": 1, "run_id": "r1", "seq": 0, "t": 0, "type": "run_started", "phase": "plan", "query": "…" } ]
}
```

- 이벤트는 **SSE로 보낸 것과 byte 단위로 같은 객체**를 저장한다.
- 녹화에는 API 키·원문 system prompt를 넣지 않는다.
- `submit_plan` 이 정의 안 된 필드를 자동으로 지우고 통과시킨 경우(§5 예외), 지운 필드는 최상위 `stripped_fields: [{path, value}]` 에 남는다(없으면 이 키 자체가 없음) — `events` 와는 별개이고 FE 는 이 키를 보지 않는다(§3.1 "replay 는 `.events` 만 읽는다").
- 좋은 실행을 골라 `web/public/ai-recordings/`로 복사하면 FE가 `replay` 모드로 재생한다. 긴 대기는 FE 재생 속도 배율로 줄인다.

---

## 12. 인수 테스트 (녹화 전 필수)

| # | 질문 | 기대 동작 |
|---|---|---|
| 1 | 대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘. | `in_scope`. 진행 상태가 생성 자료 확인 → 보유 자료 확인 순서이고(결제 규모가 `substitute` 라 보유 자료 확인 생략 불가, §9-13) 기존 4축·배분 결과를 재사용. 후보 표는 `ListGridsQuery` 로 833행 전체(자르지 않음). Axis 3·4 tier, Axis 2 정렬(값 없음 84 caution), 결제 규모 `substitute`(가맹 가능 점포 수) + `data_request`. 결과물: 보고서, +5/3/0%p 분포 그래프, 유형별 격자 수 그래프, `rate` 지도, 후보 표(save 없음), 보조 축 2~4개(`axis`, save 포함, `role="descriptive"`, 배분 미사용 — §5.2 기준 ⓐ~ⓓ 로 판정하며 fixture 의 3개와 이름이 같을 필요는 없다) |
| 2 | 캐시백 주면 매출이 얼마나 늘어? | 효과 예측 `out_of_scope`. 가능한 대안(우선 검토 후보) 제안 |
| 3 | 유동인구 많은 상권 보여줘 | 유동인구 `unavailable` + `data_request`(생활인구·유동인구 데이터, 제공처 확인 필요). 새 축 "근무 인구 비중"을 대체안으로 제안(high 경고), 사용자 선택 필요. 실행하면 `axis` artifact(save 포함)·지도·그래프·보고서 |
| 4 | 최근 3년 폐업이 많은 곳은? | `permit_closed_3y` `suitable`, 최근 창이라 좌표 결측 편향 작음(info) |
| 5 | 2018년보다 사업체가 늘어난 곳 | `biz_2018→2024` 새 축(growth_rate) `partial`, C-18 high 경고 |
| 6 | 캐시백 7% 주는 지역 골라줘 | 0/3/5%p 외 율 거절, 기존 0/3/5%p 결과로 안내 |
| 7 | 지하철역 가까운 상권 | 도시철도역 좌표 없음 `unavailable`(C-16) |
| 8 | 군위군만 따로 보여줘 | 시군구 필드 없음 → 행정동 단위 가능 여부 `확인 필요` |
| 9 | 상권 좀 분석해줘 | `assumptions`에 가정을 명시하고 범위를 좁힌 계획 |
| 10 | 공시지가 비싸고 점포 과밀한 곳 | 기존 tier 2(유형 4·8) `suitable`, 새 축 불필요 |

추가 확인: 모든 결과물 숫자가 §8.2 고정 수치와 일치 · 계획/보고서에 `null`을 0으로 말한 곳 없음 · 숫자 신뢰도 점수 없음.

---

## 13. 구현 위치

| 계약 | 구현 |
|---|---|
| 데이터 사전·한계 (§8) | `web/ai/knowledge/data_catalog.json` · `limitations.json` |
| 도구 (§7) | `web/ai/tools/*.js` — 테스트 `web/ai/tests/` (`npm run test:ai`) |
| `/api/ai/plan` · `/api/ai/execute` (§4) | `web/ai/routes/plan.js` · `execute.js`, 등록은 `web/ai/vitePlugin.js` |
| 시스템 프롬프트·에이전트 루프 (§9·§10) | `web/ai/agent/systemPrompt.js` · `loop.js` |
| 녹화 (§11) | `web/ai/recordings/` (저장소 미포함, `.gitignore`) |
| FE 어댑터 (§3) | `web/src/ai/client.js` · mock 픽스처 `web/src/ai/fixtures/` |

계약 변경은 이 문서를 먼저 고친다.

## 14. 현재 정해진 운영 값

- 후속 질문(다중 턴) — 지원하지 않는다.
- 차트 — FE 는 Recharts 로 그린다. artifact 스키마는 라이브러리 중립이다.
- 실행 시간 상한 — plan 360초 · execute 600초 (§10.4).
- 비용 한도 — 정하지 않았다. 참고 실측: system+tools 프리픽스 12,707 토큰이 매 턴 캐시 재사용(테스트 1 input 65,896 중 63,535 캐시 읽기)
