# 대구정Check — AI 파트 작업 현황

> 작성 시점: 3단계(plan 엔드포인트) 마무리 중, 4단계(execute) 착수 전
> 담당: Suvin · 브랜치 `feat/ai-agent` (base: `origin/feat/web`)
> 계약 문서: `docs/AI_HANDOFF.md` (FE 담당 작성, 여러 차례 개정됨 — 항상 최신판 기준)

---

## 0. 한 장 요약

정책 담당자가 자연어로 질문 → AI가 **"이 데이터로 이렇게 분석하겠습니다"** 계획서 제출
→ 사람이 승인 → 실행해서 보고서·그래프·지도·표 생성.

화면(`web/src/**`)은 FE 담당이 이미 완성했고, **AI 서버(`web/ai/**`)가 내 담당**이다.
FE는 mock 이벤트로 화면을 만들어 뒀으므로, 내 서버가 같은 형태의 이벤트를 뱉으면
환경변수 `VITE_AI_MODE`를 `mock` → `live`로 바꾸는 것만으로 연결된다.

**핵심 설계 원칙**: AI는 판단·계획·설명만 하고 **숫자를 직접 쓰지 않는다.**
화면의 모든 수치는 서버 도구가 실제 JSON을 읽어 계산한다.

---

## 1. 진행 단계

| 단계 | 내용 | 상태 |
|---|---|---|
| 0 | 계약 파악 · FE 질문 정리 | 완료 |
| 1 | 지식 파일 2종 (`data_catalog.json` 51필드 / `limitations.json` 15항목) | 완료 · FE 검토 통과 |
| 2 | 도구 10종 + 단위 테스트 | 완료 (테스트 64개) |
| 3 | `/api/ai/plan` — 에이전트 루프 · SSE 스트리밍 | **거의 완료, 미결 2건** |
| 4 | `/api/ai/execute` — artifact 생성 | **다음** |
| 5 | 녹화 (시연 안전장치) | 미착수 |
| 6 | 인수 테스트 4~10 + 프롬프트 다듬기 | 미착수 |

---

## 2. 만든 파일

```
web/ai/
├── knowledge/
│   ├── data_catalog.json      51필드 — 필드별 의미·단위·null 의미·주의사항
│   └── limitations.json       15항목 — 데이터 한계, evidence는 DATA_INVENTORY C번호
├── tools/
│   ├── _shared.js             filterByPopulation / matchesFilter (공유)
│   ├── aggregate_grids.js     격자 집계
│   ├── list_grids.js          격자 목록 (ListGridsQuery)
│   ├── compute_axis.js        새 축 계산
│   ├── build_chart.js / build_map.js / build_table.js
│   ├── get_data_inventory.js / get_field_catalog.js / get_data_limitations.js
│   ├── submit_plan.js / submit_report.js
│   └── definitions.js         Claude 도구 스키마 + 상태 라벨 + 실행 디스패처
├── agent/
│   ├── loop.js                수동 스트리밍 루프 (§10.3)
│   ├── sse.js                 SSE 프레이밍 · 15초 ping · abort
│   └── systemPrompt.js        약 10,100자 (섹션 5개)
├── schema/plan.schema.json
├── data/load.js               public/data/*.json 캐시 + grid_cd 조인
├── routes/plan.js
├── vitePlugin.js
├── tests/                     64개 통과
└── recordings/                (.gitignore)

web/vite.config.js             jungcheckAi() 한 줄 등록 (FE 공유 파일 — 승인받음)
docs/AI_HANDOFF.md             계약서 (FE 작성)
```

---

## 3. systemPrompt 구성

10,100자, 5개 섹션으로 분리해 부분 수정이 가능하게 했다.

| 섹션 | 내용 |
|---|---|
| ROLE | 판단·계획만, plan 단계 build_* 금지, 한국어, 첨부파일 미사용 |
| DATA_FACTS | 기준 단위, §8.2 고정 수치, 결측 함정 3가지 (정성적 규칙만) |
| JUDGMENT_CRITERIA | fit 4단계 절차, warning level, 보조 축 기준, 모호한 질문 처리 |
| OUTPUT_RULES | 표현 규칙 |
| PROHIBITIONS | 금지 사항 |

**설계 원칙**: `data_catalog` / `limitations` 내용을 프롬프트에 **복사하지 않고**
도구 조회(`get_field_catalog`, `get_data_limitations`)로 둔다.
→ 지식 파일만 고치면 모델 판단도 따라 바뀐다. FE도 이 설계를 확인해 줬다.

**fit 판정 절차** (예시 흉내가 아니라 절차로 구성):
1. 요청 개념 자체를 재는 필드가 있는가 → `suitable`
2. 지금 이 자료로 계산 자체가 되는가 → 안 되면 `unavailable`
3. 확정 산출물이 이미 대리지표로 써 온 것인가 → `substitute`
4. 계산은 되지만 결측·편향이 결론에 영향 → `partial`

`decision_required` 기준은 판정 결과가 아니라 **"사용자가 선택하는 데 그 숫자가
필요한가"** (FE 확정, §10.4).

---

## 4. 데이터 관련 발견 — 팀 전체에 영향

작업 중 **문서와 실제 데이터가 다른 지점 4가지**를 발견했고, FE가 전부 실측 확인 후
문서를 고쳤다. 전부 자동 테스트로 고정했다.

### ① `rate_c` — "0"이 두 가지 뜻

| 격자 | `rate_c` |
|---|---|
| 대구 밖 2,718 | `null` |
| 대구 안·비대상 5,141 | **`0.0` (실제 값)** |
| 분석 대상 833 | 0 / 0.03 / 0.05 |

`population` 필터 없이 `rate_c == 0`을 세면 **5,267** (정답 **126**). 40배 차이가
**에러 없이 조용히** 난다. `pay_weight`, `pay_amount_krw`도 동일.

### ② `tier`는 반대 방향
비대상 격자에 값 대신 `null` (7,864격자 null). 같은 파일의 두 필드가 반대로 처리돼 있다.

### ③ `axis*_class`의 null ≠ 축 값 없음
8유형 분류 실패를 뜻한다. 세 축 중 하나라도 결측이면 세 class가 함께 null이 된다.
공시지가 값이 있는데 등급이 없는 격자가 **5개**. 값 유무는 `*_value`로 봐야 한다.

### ④ 4축 임계값의 모집단 = 세 축 모두 유효한 828격자
축별 유효 격자 수가 다르다(axis1 828 / axis3 **829** / axis4 **833**).
axis3을 829로 계산하면 `0.032982` ≠ `0.032929`.
axis1은 우연히 828과 같아 지금까지 안 드러났다.
**도구는 임계값을 재계산하지 말고 `meta.json`을 읽어 쓴다.**

> 역방향 테스트까지 넣었다 — "axis3을 829로 계산하면 어긋나야 정상".
> 나중에 누가 "이거 안 맞네" 하고 고치려 들면 테스트가 막는다.

### 추가 발견
- **인허가 데이터가 4종 있다.** 문서에는 일반음식점 하나뿐이라고 적혀 있었으나
  드라이브에 휴게음식점·미용업·세탁업이 더 있다 (표본 1.55배).

---

## 5. FE와 합의한 계약 변경

| 항목 | 결정 |
|---|---|
| 후보 목록 표 | `ListGridsQuery` 신설. 상위 N 자르지 않음, 서버 하드 상한 5,000행. 모델에는 `{artifact_id, n_rows}` 요약만 |
| 표 정렬 | **행 생성 시 실수 열을 소수 4자리 반올림하고 그 값으로 정렬**. axis2 특례 아님, 모든 실수 열에 적용 |
| 보조 축 선정 | §5.2 조건 5개. **인수 기준은 이름이 아니라 성질** — fixture와 글자가 달라도 됨. 조건 만족하는 축 없으면 `new_assets: []` |
| status 묶음 | 기본 도구 1개 = status 1줄. 같은 턴에서 같은 도구 여러 번 = 한 줄로 묶고 `step.id`는 첫 `tool_use.id` |
| `message_delta` | **마지막 제출 턴에서만** 내보낸다. 서버가 턴마다 버퍼링 |
| "보유 자료 확인" | `fit`이 `suitable`이 아닌 need가 하나라도 있으면 **필수** 호출 |
| execute 차단 | `fit === "unavailable"`인 need가 `exclude`되면 **모델 부르기 전에** 중단. `error(code:"validation", retryable:false)` + `client.js`의 `EXECUTE_BLOCKED_MESSAGE` |
| `decisions` | 전부 온다. 빠진 키는 `default_decision`으로 보정, 모르는 id·값은 validation 오류 |
| facts 대조 | 새 step (`<id>_facts`). 끝난 `submit_report`를 warn으로 되돌리지 않음. 문제없으면 침묵 |
| `health` | `{ok, mode:"live", model, has_key}`. 키 값은 절대 넣지 않음. **키 없어도 dev 서버는 떠야 함** |
| 시간 상한 | plan 240초 합의 → 현재 360초로 임시 상향. execute는 4단계 실측 후 |
| `submit_plan` strict | **`strict:false`** — strict:true면 API가 `"The compiled grammar is too large"` 400. 검증은 서버 ajv가 담당 (§7에 예외로 명시됨) |
| 반올림 0 경고 | 원값이 0이 아닌데 반올림하면 0이 되는 열은 막지 말고 `warnings: [{column, n_rounded_to_zero, n_nonnull}]`로 모델에 전달 |

---

## 6. 3단계 결과

### 인수 테스트 (§12)

| # | 질문 | 결과 |
|---|---|---|
| 1 | 대표 질문 (차등 캐시백 우선 검토) | 통과. data_needs 4개, deliverables 6개, 보조 축 2개 |
| 2 | 효과 예측 | 통과. `in_scope:false`, 거절 사유가 계약상 사유(§9-3 + 실제 결제 데이터 부재) 그대로 |
| 3 | 유동인구 | 통과. `unavailable` + `substitute` + high 경고 |
| 4~10 | — | 6단계에서 |

### 비용·시간

- system+tools 프리픽스 **12,707 토큰**이 매 턴 캐시로 재사용 (90% 할인)
- 테스트 1 기준 input 65,896 중 63,535가 캐시 읽기
- 질문당 대략 50~130원. Console 잔액 $5 이상
- **소요 시간 192~348초**

### 해결한 문제

**시간 상한이 작동하지 않았다.** 상한을 "턴 시작 전"에만 확인해서, 이미 시작된
127초짜리 턴을 못 막았다. 경과 시간 기준 `AbortController`로 바꾸고, 상한 8초로
낮춰 강제 재현해 8.02초에 정확히 중단되는 것을 확인했다.

**도구 중복 호출을 없앴다.** `get_field_catalog` 2회 / `aggregate_grids` 2회 →
프롬프트에 "필드는 전체 목록을 한 번에, 집계는 병렬로, 같은 도구 재호출 금지"를
넣어 해결. 현재 도구 호출 전부가 **23초**에 끝난다.

**스키마 계약 불일치를 찾아 고쳤다.** ← 3단계 최대 버그

같은 도구에 대해 두 스키마가 다른 말을 하고 있었다.

| | `substitute` / `data_request` / `spec` |
|---|---|
| 모델이 보는 스키마 (`definitions.js`) | `required` + `null` 허용 |
| 실제 검증기 (`plan.schema.json`) | `required` 아님, `null` **불허** |

모델은 받은 스키마대로 "해당 없음"을 `null`로 채웠는데 검증기가 거부했다.
원인: `required` + `nullable`은 **strict:true 전용 관례**인데, `submit_plan`을
`strict:false`로 돌릴 때 되돌리지 않았다.

조치: `definitions.js`를 `plan.schema.json`과 일치시키고, 전수 확인,
상단 주석에 경고 추가, **두 스키마 일치를 자동 검증하는 테스트 2개** 추가.

---

## 7. 미결 — 4단계 전에 처리

### ① `(root) must be object` — 원인 확정, 조치 완료 (2026-09-18)

`web/ai/tools/definitions.js`의 `submit_plan` 케이스에 구조 검증 실패 시 진단 로깅
(`logSubmitPlanStructureFailure`: `typeof input.plan`, `Array.isArray`, `input` 최상위 키,
문자열이면 앞뒤 200자, 그 턴의 `stop_reason`·`output_tokens`)을 추가하고 `loop.js`→
`routes/plan.js`로 턴 메타를 배선했다. 테스트 1을 두 차례 돌려 확인했다(아래 "부작용" 참고 —
결과적으로 같은 질문에 대해 독립된 실행 2개를 동시에 관측한 셈이 됐다).

**확정된 원인 = 가설 2 (`max_tokens` 절단), 두 실행 모두 재현·동일**:
- 재제출 턴에서 `turn.stop_reason === "max_tokens"`, `turn.output_tokens === 16000`(=상한 그대로),
  `input.plan === undefined`, `input` 최상위 키 `[]`(완전히 빔) — 두 실행 모두 정확히 같은 패턴.
- **기존 가정이 틀렸다는 것도 확인**: "잘리면 도구 호출 자체가 없어 `end_turn_without_tool`로
  드러난다"고 적어뒀었는데, 실제로는 `content_block_start`가 이미 나간 `tool_use` 블록은 잘려도
  `message.content`에 남아 `loop.js`의 `toolUses`에 걸린다. 그래서 `submit_plan`이 정상 호출된
  것처럼 실행되고, 안에서 빈 `input`이 "plan 이 없음" 구조 오류로 걸린다 — SSE로는 "검증 오류"로만
  나가 사용자 쪽에서는 `end_turn_without_tool`과 구분되지 않았던 것.
- 재제출 턴은 이전 오류를 고치는 사고(thinking) 토큰까지 `max_tokens` 예산을 같이 쓰므로,
  Plan JSON(7,600자 ≈ 2,000토큰) 을 쓸 자리가 없어져 버린다.

**조치**: `web/ai/routes/plan.js`의 `PLAN_MAX_TOKENS`를 16,000 → **32,000**으로 올림(64,000까지
되돌리지 않음 — 정상 산출물은 최대 ~3천 토큰이라 32,000이면 사고 토큰을 감안해도 충분). 조치 후
재실행(단일 요청, 깨끗한 환경)에서 **1차 제출 통과, 113초, 재시도 0회**로 확인.

**부작용(내 실수, 기록용)**: 첫 실행 중 curl 클라이언트를 죽였는데 서버 쪽 요청이 실제로는
중단되지 않고 계속 진행돼, 같은 질문에 대해 동일 dev 서버 프로세스에서 두 개의 `/api/ai/plan`
요청이 동시에 돌았다(`web/ai/recordings/plan-2026-09-18T03-18-{17,32}Z.json`, 둘 다 360초 상한으로
종료). API 비용이 의도치 않게 2배 나갔다 — 앞으로는 클라이언트를 끊기 전에 서버 로그로 실제 중단을
확인할 것.

### ② `fit != suitable` → `data_request` 필수 규칙 누락 — 조치 완료 (2026-09-18)

systemPrompt.js에는 이미 이 규칙이 있었다(변경 없음). 없었던 곳:
- `web/ai/tools/definitions.js`의 `submit_plan` 도구 `description`에 "fit≠suitable 이면
  data_request 필수, 제출 전 훑어 확인" 문구 추가.
- 같은 파일 `DATA_NEED_SCHEMA`의 `fit`·`data_request` 필드에 같은 조건을 `description`으로 추가.
- `plan.schema.json`에는 이미 이 조건의 `if/then`이 `DataNeed.allOf`에 있었지만, 구조 검증에서는
  의도적으로 제거되고(`stripAllOf`) `submit_plan.js`의 `checkSemantics()`가 사람이 읽을 오류
  문장으로 대신 강제하는 기존 설계가 맞다고 판단 — 스키마 쪽은 손대지 않았다.

2026-09-18 재실행(§①의 조치 후)에서 `data_needs` 5개 전부 `fit=suitable`이 아닌 4개 모두
`data_request` 포함, 1차 제출 통과로 확인.

### ③ `message_delta` 0건 → 화면 말풍선이 빈다

버퍼링 로직은 정상이고, 모델이 마지막 턴에 텍스트를 아예 안 쓴다.
mock 화면에는 "…요청으로 이해했습니다" 3~4문장이 있는데 live에는 없다.

**다음 작업**: systemPrompt에 "submit_plan / submit_report를 부르는 턴에는
사용자용 설명을 한두 문장 반드시 남긴다" 추가. 톤·길이는
`fixtures/plan.representative.json`의 `message_delta` 참고.

### ④ 한글 깨짐 (관찰만)

테스트 2 계획서에 `대십할` `대승하지` `보시견다면` (→ 대체할/대체하지/보시겠다면).
테스트 1에는 없다. 출력량이 줄면 나아질 가능성이 있어 지켜본다.
**심사 화면에 뜨면 곤란하므로 재발하면 별도 처리.**

### ⑤ 멈출 지점

①②를 하고도 1차 통과가 안 되면 **거기서 멈춘다.** 재제출 1회(약 200초)를
감수하고 상한 360초를 유지한다.
시연은 녹화본(replay)으로 하므로 live가 느린 것 자체는 문제가 아니다.
지금 파는 이유는 **녹화본을 안정적으로 만들기 위해서**다.

**2026-09-18 결과**: ①②조치 후 1차 통과 확인(113초, 재시도 0회) — 멈추지 않고 통과.

### ⑥ `data_needs[].warnings_note` — 스키마에 없는 필드를 모델이 추가 — 조치 완료 (2026-09-18, 후속 세션)

**이번 세션은 라이브 호출·dev 서버 호출 없이, 기존 로그·녹화 파일·단위 테스트만으로 진행했다**
(지시 사항). 3회 중 2회 발생(재시도 1회, 100초+ 소모)해 범위 밖으로 두지 않고 처리했다.

**로그에서 확인 가능한 내용의 한계**: `warnings_note`에 실제로 어떤 텍스트가 들어갔는지는
**복구할 수 없다.** ajv `additionalProperties` 오류의 `rawErrors`는 필드 *이름*만 담고(`params:
{additionalProperty:"warnings_note"}`), 값은 담지 않는다. SSE·녹화 파일에도 없다 —
`tool_use.input`은 검증을 통과한 뒤에만 `plan` 이벤트로 나가므로, 실패한 시도의 원본 값은
애초에 어디에도 저장되지 않았다. (참고: 이 경험 자체가 診단 로깅의 다음 개선점이다 — 구조
실패 시 거부된 필드의 값도 로깅했다면 이번에 바로 볼 수 있었다. 이번 작업 범위 밖이라 로깅은
추가하지 않았다.)

**스키마 일치 확인**: `definitions.js`의 `DATA_NEED_SCHEMA`와 `plan.schema.json`의
`DataNeed`는 **둘 다 `additionalProperties: false`로 이미 일치**했다 — 불일치가 원인이 아니다.
그런데도 실패 전에 걸러지지 않은 이유는 정확히 예상대로였다: `submit_plan`이 `strict:false`라
Claude 쪽 제약 디코딩이 스키마를 강제하지 않고, 서버의 사후 ajv 검증(`plan.schema.json`)에서만
걸러진다 — 검증 자체는 정확히 설계대로 동작했고(거부 후 재시도로 복구), 비용은 재시도 1회분.

**기존 파일 일치 테스트의 사각지대 발견 및 보강**: `submit_plan_and_report.test.js`의 스키마
일치 테스트(`compareSchemaTrees`)는 `required`·`null` 허용 범위만 비교하고 `additionalProperties`
자체는 비교하지 않았다 — 두 파일이 "함께" 느슨해져도 못 잡는 사각지대였다(이번 건은 둘 다
맞았기 때문에 우연히 안 걸렸을 뿐). 세 가지를 추가했다:
1. `compareSchemaTrees`에 `additionalProperties` 값 비교 추가.
2. `definitions.js`·`plan.schema.json` 각각에 대해 "모든 object 필드가
   `additionalProperties:false`로 잠겨 있다"는 독립 불변 조건 테스트 2개(같이 틀리는 경우 대비).
3. **[검증] 재현 테스트**: 정확한 원본 입력은 복구 불가하므로, 로그가 알려주는 모양(`data_needs[]`
   항목에 스키마에 없는 필드가 붙음)대로 최소 재구성해 `warnings_note`가 있으면 거부·없으면
   통과함을 고정(`submit_plan_and_report.test.js`).

**조치**: `submit_plan` 도구 `description`에 "정의된 필드 외 추가 금지 + 못다 한 설명은 기존
필드(`reason`/`warnings[]`/`substitute.caveat`)에 쓸 것"을 명시.
**기존 필드로 충분한가 판단**: `reason`(판정 이유)과 `warnings[].text`/`evidence`(항목별 경고,
배열이라 필요하면 항목 추가 가능)가 이미 자유 텍스트라 통상적인 설명 필요는 커버된다. 다만
`warnings_note`가 정확히 무슨 내용이었는지 복구 못 했으므로, "여러 경고를 종합하는 메모"처럼
`warnings[]`의 개별 항목 구조로 담기 애매한 내용이었을 가능성은 배제 못 한다 — **금지 문구만으로
재발할 수 있다는 전제하에, 다음에 다른 이름(예: `note`, `summary_note`)으로 또 나타나는지
지켜볼 것.**

### ⑦ (신규, A-2) `max_tokens` 절단 턴은 디스패치 전에 걸러낸다 — 조치 완료 (2026-09-18)

①에서 확인된 재발 방지책. `agent/loop.js`에서 `message.stop_reason === "max_tokens"`이면
`toolUses`를 실행하지 않고 즉시 `{stopReason:"max_tokens"}`로 종료한다(`routes/plan.js`가 이를
받아 `error(code:"upstream", retryable:true)`로 사용자에게 알린다) — 잘린 `tool_use.input`이
스키마 오류로 모델에게 재시도 피드백되어, 모델이 진짜 원인(예산 부족)을 유추 못 하고 사고
토큰을 더 쓰다 또 잘리는 악순환을 막는다. `loop.js`에 `createClient` 주입점을 추가해 실제 API
없이 스텁으로 검증하는 단위 테스트 3개(`agent_loop.test.js`) 작성 — abort 즉시 종료, 도구
실행 중 abort 시 다음 턴 미시작, `max_tokens` 턴 도구 미실행.

**1차 턴과 재시도 턴의 사고 토큰 비교 (로그 기반 추정)**: 실측(①)에서 1차 시도는
`output_tokens` 7,884/7,025로 16,000 상한에 여유가 있었는데, 재시도 시도는 두 실행 모두
정확히 16,000(=상한)에서 잘렸다. `submit_plan`이 `strict:false`라 부분 수정이 불가능해 매
시도 Plan 전체(7,600자 ≈ 2,000토큰)를 처음부터 다시 써야 하는 것은 1차·재시도 공통이다 —
그런데도 재시도만 두 배 이상(7천→16천+) 늘어난 것은, 재시도 턴에는 **직전 ajv 오류 메시지를
읽고 "무엇이 틀렸는지" 추론하는 사고(thinking) 토큰이 추가로 들어가기 때문**으로 보인다(Opus 5
adaptive thinking은 `max_tokens` 예산을 텍스트·도구 입력과 공유한다, §10.1). 정확한 사고
토큰량 자체는 로그에 분리돼 있지 않아(`output_tokens`만 합산 기록) 추정이다.

### ⑧ (신규, C) 클라이언트 연결 종료 시 서버 abort — 배선은 맞으나 실패 재현은 미확정 (2026-09-18)

1회차에서 curl을 죽였는데 서버 요청이 끊기지 않은 것(§①의 "부작용")이 내 프로세스 관리
실수가 아니라 **버그일 가능성**을 코드 정적 검토 + 단위 테스트로 확인했다(라이브 재호출 없이).

**코드 배선 자체는 맞다**:
- `routes/plan.js`: `req.on('close', () => { clientDisconnected = true; controller.abort() })`,
  `controller.signal`을 `runAgent`에 전달.
- `agent/loop.js`: 매 턴 `client.messages.stream({...}, { signal })`로 그대로 전달, 루프 최상단에서
  `if (signal.aborted) return {stopReason:'aborted', usage}`, `catch`에서 `AbortError`도 처리.
- `@anthropic-ai/sdk`의 `MessageStream._createMessage`(node_modules 코드 확인)도 전달받은
  `signal`에 `abort` 리스너를 걸어 내부 `this.controller`로 전파하고, 그 컨트롤러의 signal을
  실제 `messages.create(...)` 호출에 넘긴다 — SDK 쪽 배선도 표준적인 패턴으로 맞다.
- `vitePlugin.js`의 `server.middlewares.use(...)`는 Vite(connect) 미들웨어가 Node 표준
  `http.IncomingMessage`/`ServerResponse`를 그대로 넘기는 구조라, `req`를 감싸거나 가로채는
  코드는 없다.

**단위 테스트로 고정**: `agent_loop.test.js`에 Anthropic 클라이언트를 흉내 내는 스텁을 붙여
"도구 실행 중 signal 이 abort 되면 `loop.js`가 다음 턴(=다음 `stream()` 호출)을 시작하지
않는다"를 검증 — 통과. **즉, 우리 코드 쪽 로직은 signal 이 실제로 aborted 되기만 하면 올바르게
멈춘다.**

**그런데도 실측에서 안 끊긴 이유는 확정하지 못했다** — 라이브 재현이 이번 지시로 금지돼 있다.
녹화 파일(`plan-2026-09-18T03-18-{17,32}Z.json`)은 둘 다 `req.on('close')`가 아니라 서버의
360초 타임아웃으로 끝났다는 것만 보여주고, `req`의 `close` 이벤트 발화 여부 자체는 로그에
남지 않는다(찍는 코드가 없다). 가능한 원인(우선순위 순, 전부 라이브 확인 필요):
1. Vite dev 서버가 SSE처럼 오래 열어두는 청크 응답에서 `req`의 `close` 이벤트를 예상만큼
   즉시 전파하지 않을 가능성 — Node 자체 동작이라기보다 dev 서버 환경 특유의 지연/미발화 가능성.
2. curl 프로세스를 죽인 시점이 예상보다 늦어(툴 호출 간 실제 경과 시간이 수 초 이상), 이미
   Anthropic 쪽 첫 응답을 기다리는 중이었을 수는 있지만, 그렇더라도 `close`가 발화됐다면 그
   시점 이후 즉시 멈췄어야 한다 — 350초 넘게 계속 진행된 것은 이 가설만으로는 설명되지 않는다.
3. (배제) 두 요청이 진짜 동시에 있었다는 것 자체는 ctx.submitPlanAttempts 로그(1/3·1/3·2/3·2/3
   패턴)로 이미 확정 — 이는 abort 실패의 원인이 아니라 결과다.

**다음에 확인할 것(라이브 필요, 이번엔 하지 않음)**: `req.on('close', ...)` 콜백 맨 앞에 임시로
`console.error('[debug] req closed')` 를 찍고 curl 을 죽여, 이 로그가 뜨는지·언제 뜨는지부터
본다. 안 뜨면 (1)이 원인, 뜨는데도 계속 진행되면 signal 전파 이후 어딘가(SDK 내부 fetch 취소
동작)가 원인.

---

## 8. FE에 아직 답을 못 받은 것

- §7 정렬 문언 중 "4자리에서 0이 되는 축은 표 열 대신 지도·분위수로"를
  코드로 강제할지 — 현재는 systemPrompt 판단 영역에 두었고 검증은 넣지 않음

## 9. 팀 공유 문서에서 고쳐야 할 것 (FE 지적, 내 오류)

- "환각을 구조적으로 불가능하게 만들었다" → 과장.
  보고서 숫자는 경고만 뜨고 계획 설명문 숫자는 검사하지 않는다.
  → "근거 없는 숫자를 자동으로 잡아낸다" 정도로
- "군위군을 아무도 안 물었는데 스스로 짚어냄" → `limitations.json`에 이미 있는 항목이다.
  → "데이터 한계 목록을 읽고 계획에 반영했다". **심사 때 그대로 말하면 곤란**
- "828유형" → "유형 확정 828격자", 테스트 수 갱신
- "후보 표 정렬은 원값으로 두었다" 항목 삭제 (반올림 기준으로 확정됨)

---

## 10. 작업 규약

- **건드리지 않는 것**: `web/src/**`, `web/public/data/*.json` (읽기 전용, FE 소유)
- `web/vite.config.js`는 공유 파일 — 수정 전 FE에 알림 (플러그인 등록은 승인받음)
- 원본 CSV는 `data/raw/` 아래, `.gitignore` 대상. 공유 드라이브로 주고받음
- 커밋: `feat(ai): …` / `fix(ai): …` / `docs(ai): …` / `chore(ai): …`
- PR 본문에 **입력 데이터 / 산출물 경로 / 확인한 것 / 확인하지 못한 것**
- 긴 작업은 `caffeinate -i` 로 실행 (슬립 중 API 끊김 방지)
- `.env.local`은 커밋 금지 (API 키)

---

## 11. 검증 스니펫

```bash
# 정책 C 분포 — 126 / 651 / 56 이어야 함
python3 -c "
import json
from collections import Counter
d=json.load(open('web/public/data/allocation.json'))['records']
t=[r for r in d if r.get('analysis_target')]
print('분석 대상:', len(t))
print(Counter(r.get('rate_c') for r in t))
print('필터 없이 rate_c==0:', sum(1 for r in d if r.get('rate_c')==0))  # 5267 (함정)
"

# 녹화 파일 타임라인
python3 -c "
import json,sys
d=json.load(open(sys.argv[1]))
for e in d['events']:
    if e['type']=='status':
        s=e['step']; print(f\"{e['t']/1000:6.1f}s {s.get('state'):8s} {s.get('label')} | {s.get('detail')}\")
    else: print(f\"{e['t']/1000:6.1f}s [{e['type']}]\")
" web/ai/recordings/plan-XXXX.json

npm run test:ai    # 64개
```

---

## 12. 별도 트랙 (보류)

경진대회 초반에 별도로 진행한 **점포 단위 생존모형**이 있다.
LOCALDATA 인허가 4종 150,794건 → 점포-연도 988,739행, 시점분할 검증 통과
(AUC 0.6149 vs 베이스라인 0.5269, 95% CI [+0.077, +0.100]).

주요 결론: **격자 고유 효과는 없다** (+0.003). 폐업 위험은 입지가 아니라
그 자리에 있는 점포들의 구성(업력·업종·규모)에서 온다.

현 계약상 `web/public/data/*.json`은 읽기 전용이라 바로 투입할 수 없다.
§12 인수테스트 1번의 "보조 축" 슬롯에 합류 가능한지는 FE 확인 사항.
브랜치 `feat/risk-index`에 보존.
