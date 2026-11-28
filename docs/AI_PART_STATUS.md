# 대구정Check — AI 파트 작업 현황

> **읽는 법**: 이 문서는 AI 서버를 만들면서 쌓은 **날짜순 작업 기록**이다. 앞부분의 "작성 시점"·미결 항목은 당시 상태이며,
> 뒤 절에서 해결 경과가 이어진다. **현재 계약과 구현 위치는 `docs/AI_HANDOFF.md`** 를 본다.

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
│   ├── systemPrompt.js        약 10,100자 (섹션 5개)
│   └── fakeClient.js          §7[C] 진단 전용 — AI_FAKE_MODEL=1 일 때만 씀, 실제 API 미호출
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
- ~~질문당 대략 50~130원~~ (3단계 초기 추정, 아래 실측으로 교체)
- **실측(2026-09-18 16:12~16:18 KST, 테스트 1 live 1회, 재제출 1회 포함) = $1.15** —
  `input_tokens` 81,486(`cache_read` 42,930·`cache_creation` 14,310 포함) ·
  `output_tokens` 25,390, 총 333.4초. Console 잔액 $5 이상
- **소요 시간 113~348초** (①②③ 조치 전후 여러 회 실측 범위 — §7 각 항목 참고)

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

### ③ `message_delta` 0건 → 화면 말풍선이 빈다 — 조치 완료·live 로 확인 (2026-09-18 후속 세션)

`systemPrompt.js`의 `OUTPUT_RULES`에 "submit_plan / submit_report 를 호출하는 턴에는 도구 호출
전에 사용자에게 보여줄 설명을 2~4문장 쓴다. 질문을 어떻게 이해했고 무엇을 하려는지를 말한다.
수치는 쓰지 않는다"를 추가했다(톤·길이는 `fixtures/plan.representative.json` 참고). 타이밍
규칙("마지막 턴에만 말한다")은 이미 `ROLE` 섹션에 있어 중복 안 함.

**단위 테스트**: `agent/fakeClient.js`에 `createScriptedFakeClient(turns)`를 추가(실제 API 미호출
— §7[C]의 `AI_FAKE_MODEL` 스텁 확장). "중간 조사 턴(텍스트 있음) → 도구 호출" 다음
"제출 턴(텍스트 있음) → submit_plan" 순서를 그대로 재생해, `agent_loop.test.js`에서 **마지막
턴의 텍스트만 `message_delta` 로 나가고 중간 턴의 텍스트는 전혀 안 나가는지** 고정했다 — 통과.

**live 1회로 확인(테스트 1, 2026-09-18 16:12~16:18 KST, 녹화
`web/ai/recordings/plan-2026-09-18T07-18-06-180Z.json`)**: `message_delta` **2건** 발생, 둘 다
submit_plan 을 부르는 턴(1차 제출 턴 t=129.4s, 재제출 턴 t=333.4s)에서만 나왔다 — 0건 문제는
해소됐다. 이 실행은 중간 조사 턴(격자 집계 등)에서 모델이 애초에 텍스트를 안 써서, "중간 턴
텍스트 억제"가 실제로 걸리는 장면 자체는 이번 라이브로는 실증되지 않았다(억제 로직은 단위
테스트로만 확인됨 — 위 참고). 텍스트에 계산된 수치는 없었다(0/3/5%p 는 고정 정책값이라
"수치 금지" 위반 아님, fixture 와 같은 판단).

전문(두 message_delta 를 그대로 이어 붙인 것 — 실제로는 별개 이벤트 2개):
1. (t=129.4s, 1차 제출 턴) "질문을 \"대구로페이 추가 캐시백을 어디에 더 얹을지, 우선 검토할
   격자를 보여 달라\"로 이해했습니다. 이미 확정된 4축·8유형·우선순위 차등 배분(0/3/5%p) 결과를
   그대로 근거로 삼아, 5%p 후보를 먼저 고정하고 그다음 3%p 범위를 보여주는 순서로 정리하겠습니다.
   상권 경계 자료가 없어 500m 격자를 상권 단위로 쓰고, 결제 규모는 실제 결제액이 아니라 가맹
   가능 점포 수 대리지표라는 점을 함께 표시합니다. 후보가 \"왜 이 격자인가\"를 설명할 보조 축
   (최근 변화·폐업 성분)도 함께 만들되, 배분 결과는 바꾸지 않습니다."
2. (t=333.4s, 재제출 턴) "계획 제출 형식 오류를 고쳐 다시 제출합니다. 내용은 동일하며, 확정된
   우선순위 차등 배분 결과를 근거로 5%p·3%p 우선 검토 후보를 보여주는 구성입니다."

**2026-09-19 후속 — 위 2번 문구가 문제였다, 조치 완료**: 재제출 턴의 "계획 제출 형식 오류를
고쳐 다시 제출합니다"는 내부 재시도 사정이 그대로 노출된 것이다. `agent/loop.js`를 고쳐 **제출
도구(submit_plan/submit_report)를 부르는 턴은 그 실행에서 처음 한 번만 텍스트를 내보내고, 이후
재제출 턴의 텍스트는 검증·재시도 로직과 무관하게 버린다**(첫 제출이 거부돼도 첫 턴의 설명은
유지). 도구 호출 없이 끝나는 턴(넛지·`end_turn`)은 이 제한과 무관 — 애초에 재제출 시나리오가
아니다. `systemPrompt.js` `OUTPUT_RULES`에도 "재제출할 때는 설명을 다시 쓰지 않는다"를 추가해
서버 억제를 이중으로 받친다.

**단위 테스트 추가**: `agent_loop.test.js`에 `createScriptedFakeClient`로 "첫 제출 거부(텍스트
있음) → 재제출 통과(텍스트 있음)" 시나리오를 재생해, `message_delta` 가 **첫 턴 텍스트 하나만**
나가고 재제출 턴의 텍스트("다시 제출합니다" 포함)는 어떤 이벤트에도 안 섞이는지 고정 — 통과.
라이브 재확인은 이번 지시로 하지 않았다(다음 live 실행에서 확인).

### ④ 한글 깨짐 (관찰만) — 2026-09-18 live 1회에서는 없음

테스트 2 계획서에 `대십할` `대승하지` `보시견다면` (→ 대체할/대체하지/보시겠다면).
테스트 1에는 없다. 출력량이 줄면 나아질 가능성이 있어 지켜본다.
**심사 화면에 뜨면 곤란하므로 재발하면 별도 처리.**

**2026-09-18 16:12~16:18 KST live 1회**: `message_delta` 2건·`plan` 전체(16,658자)를 훑었으나
깨진 글자 없음(관찰만, 이 항목 자체를 손대진 않았다 — 지시대로).

### ⑤ 멈출 지점

①②를 하고도 1차 통과가 안 되면 **거기서 멈춘다.** 재제출 1회(약 200초)를
감수하고 상한 360초를 유지한다.
시연은 녹화본(replay)으로 하므로 live가 느린 것 자체는 문제가 아니다.
지금 파는 이유는 **녹화본을 안정적으로 만들기 위해서**다.

**2026-09-18 결과**: ①②조치 후 1차 통과 확인(113초, 재시도 0회) — 멈추지 않고 통과.

**2026-09-18 16:12~16:18 KST 결과(③ 조치 후 live 재확인)**: **1차 통과 실패, 재시도 1회 필요
(총 333.4초)** — 지시대로 여기서 멈추고 추가 수정·재실행은 하지 않았다. 원인은 §⑥ 참고
(`decision_note` 라는, `warnings_note` 와는 다른 이름의 미정의 필드가 재발 — §⑥ 말미에서
예상했던 그대로).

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

**2026-09-18 후속 세션 — "떼어내고 통과시키자"는 검토 후 적용 안 함**: 재시도 비용(100초+)을
줄이려고 "정의 안 된 필드만 서버가 제거하고 통과시키는" 방안을 검토했다. **AI_HANDOFF.md §5의
검증 조항과 충돌한다고 판단해 적용하지 않았다.** 근거 문언(§5):
> 서버는 `web/ai/schema/plan.schema.json` 전체로 JSON Schema 검증(ajv)을 하고, 그 위에
> 스키마로 표현하기 어려운 의미 조건... 을 손으로 검사한다. **실패하면 모델에 오류를 돌려
> 재제출시키거나(최대 2회) `error(code:"validation")`를 보낸다.**
> ...여기서 놓친 오류는 execute 에서야 드러나며, 그때는 이미 사용자가 승인한 뒤다.

이 문서는 스키마 위반을 전부 "실패"로 다루고, 서버가 모델 모르게 값을 고쳐 조용히 통과시키는
경로를 두지 않는다. 계약을 바꾸려면 "코드보다 이 문서를 먼저 고치고 FE 담당에게 알린다"(§0)가
원칙이라 이번 세션에서 단독으로 적용하지 않았다. **대신 적용한 것**: 거부는 그대로 유지하되,
"어느 필드가 왜 거부됐는지"에서 한 걸음 더 나아가 **거부된 필드의 실제 값(앞 300자)까지
`rawErrors[].rejectedFieldPreview`(2026-09-18 후속 세션에서 `removedFieldPreview`→
`rejectedFieldPreview`로 개명 — "제거"가 아니라 "거부"라 이름이 오해를 불렀다)로 복구해 서버
콘솔·녹화 파일(`diagnostics.extra_field_sightings`)에 남기도록 `submit_plan.js`·`definitions.js`·
`routes/plan.js`를 고쳤다 — 지난 세션엔 필드 이름만 남고 값은 복구 불가능했던 한계를 해소했다.

**2026-09-18 16:12~16:18 KST live 1회에서 바로 재발·바로 확인됨**: 이번엔 필드 이름이
`decision_note`(`data_needs[3]`, 값 `null`)로, **경고했던 대로 다른 이름으로 또 나왔다.** 이번엔
값까지 복구됐다: 콘솔 로그 `→ 거부된 필드 미리보기: path=data_needs[3].decision_note
name=decision_note value(앞 300자)=null`, 녹화 파일에도
`diagnostics.extra_field_sightings: [{attempt:1, outcome:"rejected", path:"data_needs[3].
decision_note", name:"decision_note", value:"null"}]`로 그대로 남았다 — 진단 개선이 실제로
작동했다. 값이 `null`이라 "필드 자체는 만들되 내용은 못 정함"에 가까워 보인다 — `decision_note`·
`warnings_note` 둘 다 "이 판단에 대한 부가 설명을 붙이고 싶다"는 같은 동기로 보이고, 매번 다른
이름을 짓는 패턴이라 도구 설명의 금지 문구만으로는 근본적으로 안 막힌다(재제출 1회, ~204초
소모). **다음 단계로 고려할 것(이번엔 적용 안 함, 범위 밖)**: `DataNeed`에 정말 "부가 설명"을
위한 선택적 필드(예: `note?: string`)를 스키마에 넣는 것 — 모델이 계속 원하는 자리라면 막지
말고 정의하는 편이 재시도 비용을 줄인다. 다만 이것도 계약 변경이라 FE 합의가 먼저 필요하다.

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

**2026-09-18 후속 — 로깅 추가, live 1회로 확정**: `agent/loop.js`가 매 턴 `message.content`에서
`type:"thinking"` 블록의 글자 수와 `type:"text"` 블록의 글자 수를 세어 `stop_reason`·
`output_tokens`·`tool_use` 개수와 함께 한 줄로 찍는다.

**⚠️ 위 "사고 토큰 때문" 추정은 이번 live 실행에서 틀린 것으로 나왔다.** 테스트 1(2026-09-18
16:12~16:18 KST) 4턴 전부 **사고글자수=0**이었다(아래 표) — 이 실행에서 Opus 5 는 extended
thinking 블록을 한 번도 안 썼다. 그런데도 재제출 턴의 `output_tokens`(15,485)가 1차 제출
턴(7,933)의 약 2배였다 — 사고가 없는데도 늘었으므로, 증가분은 **재제출 시 Plan JSON 을
전체(`strict:false`라 부분 수정 불가) 다시 쓰면서 텍스트·구조가 통째로 더 길어진 것**으로
봐야 한다("나머지 필드는 방금 제출한 값 그대로 유지"라는 지시를 모델이 문자 그대로는 안 지킨
것으로 보인다 — 정확히 어디가 늘었는지는 이번 로그로는 안 갈린다, 도구 입력 JSON 자체를 통째로
찍지 않아서다). `PLAN_MAX_TOKENS=32000`(§①)에는 여유(15,485/32,000)가 있어 이번엔 잘리지
않았다.

턴별 실측(테스트 1, 2026-09-18):

| 턴 | stop_reason | output_tokens | 사고글자수 | 텍스트글자수 | tool_use | 비고 |
|---|---|---:|---:|---:|---:|---|
| 1 | tool_use | 225 | 0 | 0 | 3 | 초기 조사(생성자료확인·필드사전·데이터한계, 병렬 3개) |
| 2 | tool_use | 1,747 | 0 | 0 | 5 | 보유자료확인·격자집계 등 병렬 5개 |
| 3 | tool_use | 7,933 | 0 | 299 | 1 | 1차 submit_plan — 거부(§⑥ `decision_note`) |
| 4 | tool_use | 15,485 | 0 | 88 | 1 | 재제출 submit_plan — 통과 |

(합계 25,390 = `run_completed.usage.output_tokens` 와 정확히 일치 — 대조 검증됨.)

### ⑧ 클라이언트 연결 종료 시 서버 abort — 원인 확정·조치 완료 (2026-09-18 후속 세션)

**Anthropic API 는 호출하지 않고, 가짜 모델 클라이언트(`AI_FAKE_MODEL=1`)로 dev 서버를 띄워
실제 HTTP 요청·curl PID kill 로 재현했다.**

**원인 확정 = 정확히 가설대로("본문 파싱 뒤에 붙이면 늦다")**: `req`(`IncomingMessage`)는
Readable 스트림이다. 요청 본문을 다 읽으면(=`readJsonBody` 가 끝나는 시점) `req`의 `'close'`
가 **거의 즉시(t=0ms) 딱 한 번** 발화한다 — 실제 클라이언트 연결 상태와 무관하게, 스트림
자신이 다 읽혔다는 뜻으로. 그 뒤(=`readJsonBody` 완료 후)에 `req.on('close', ...)`를 붙이면
이미 지나간 이벤트라 다시는 안 불린다. 그래서 클라이언트가 몇 분 뒤에 진짜로 끊어도 서버는
절대 알아채지 못했다 — 1회차에서 두 요청 다 360초 상한으로만 끝난 이유가 이것이다(내 프로세스
관리 실수가 아니라 버그였다).

**재현 방법**: `web/ai/agent/fakeClient.js`(신규, Anthropic API 미호출 확정 — `@anthropic-ai/sdk`
를 import 조차 안 한다)를 만들어 `AI_FAKE_MODEL=1`일 때 `loop.js`가 이 스텁을 쓰게 했다(턴마다
8~25초 지연 후 무해한 도구 호출을 반환). 이 모드로 dev 서버를 띄우고, `req.on('close')`를
두 지점(본문 읽기 전/후)에 임시로 붙여 curl 을 PID 로 직접 죽인 뒤 로그를 비교했다:
```
[FAKE-DIAG] req 'close' (body 읽기 전에 부착) t=0ms   ← 발화함(가짜 이벤트)
                                                         (body 읽은 뒤에 부착한 쪽은 로그 자체가 없음 — 다시는 안 불림)
```
turn=0 은 `finalMessage()`의 8초 타이머가 "정상 완료"로 끝났다 — abort 가 한 번도 안 걸렸다는
뜻. curl 을 죽인 시점과 무관하게 항상 이 패턴이었다.

**조치**: `req.on('close', ...)` 대신 **`res.on('close', ...)` + `!res.writableEnded`** 로
바꿨다(`routes/plan.js`). `res`(`ServerResponse`)는 우리가 계속 쓰는 동안은 스트림이 안
끝난 상태이므로, 응답을 다 안 썼는데(`writableEnded === false`) `'close'`가 뜨면 그게 진짜
연결 종료다.

**조치 검증(같은 방법으로 재확인)**: 같은 스텁·같은 kill 방식으로 재확인 — `turnDelayMs=25000`
으로 늘려 t=8s 에 curl 을 죽이자 **t=8012ms 에 즉시 abort 로 반영**(`stopReason=aborted`,
`clientDisconnected=true`) — 킬 시점과 사실상 동시. 최초 재현 실험(`turnDelayMs=8000`, kill
의도 시점 t≈2.5s)에서는 abort 가 턴 경계(t≈8000ms)에서야 반영됐는데, 이건 "본문 이후 close
불발" 버그가 아니라 그 시점의 실제 kill 이 타이머 완료와 거의 동시에 일어난 우연(툴 호출 간
실제 경과 시간이 의도보다 김)으로 보인다 — 25초 테스트에서 정확히 킬 시점에 반영된 것으로
확인됐다.

**확인 완료 후 dev 서버 종료, 잔여 프로세스 없음 확인함.**

`agent_loop.test.js`의 스텁 기반 단위 테스트(§⑦ 참고)는 "signal 이 실제 abort 되면 루프가
멈춘다"는 이미 고정해 뒀고, 이번 조치로 "그 signal 이 실제로 제때 abort 된다"까지 라이브로
확인했다 — 두 가지가 합쳐져야 완전한 그림이었다.

### ⑨ 수치 금지 규칙을 실제 의도에 맞게 좁힘 (2026-09-19)

§③에서 넣은 "수치는 쓰지 않는다"가 너무 넓었다 — 2026-09-18 live 실행의 message_delta 에 이미
"4축·8유형", "0/3/5%p", "500m" 가 들어갔는데, 전부 데이터에서 계산된 값이 아니라 정책 기준값·
정의라 실제로는 문제가 없었다. `OUTPUT_RULES`를 "**데이터에서 계산되는 값**(격자 수, 비율,
금액, 개수)은 쓰지 않는다. **정책 기준값과 정의**(0/3/5%p, 500m 격자 등)는 써도 된다"로
좁혔다 — 계산된 값과 이미 정해진 규칙을 구분하는 것이 핵심이다.

### ⑩ systemPrompt 정체성·범위 수정 (2026-09-19, 최소 변경)

서비스 정의 변경: 정Check 는 "캐시백 우선순위 분석 시스템"이 아니라 "정책 담당자가 공공데이터로
지역 정책을 검토하는 서비스"이고, 대구로페이 추가 캐시백 우선 검토는 첫 적용 사례다.
`systemPrompt.js` `ROLE` **첫 문단만** 이 취지로 바꿨다(나머지 `ROLE` 내용·`DATA_FACTS`·
`JUDGMENT_CRITERIA`는 그대로 — 정본은 한 섹션에만 두는 파일 원칙 유지):
- 정Check 는 담당자의 자연어 정책 질문에 데이터 적합도(fit)·한계를 밝힌 분석 계획을 세우고,
  담당자가 승인한 계획만 도구로 실행하는 서비스라고 명시.
- 현재 데이터 = 대구광역시 500m 격자 상권 데이터, 첫 적용 사례 = 대구로페이 추가 캐시백 우선
  검토, 정책 C·0/3/5%p 규칙 = 그 사례의 확정 산출물이라고 구분.
- 캐시백 외 정책 질문도 데이터가 답할 수 있는 범위에서 계획하고, 안 되는 부분은 fit 판정·
  data_request 로 드러낸다고 명시.

`PROHIBITIONS`의 "캐시백의 매출·소비 이동 효과를 예측하거나 주장하지 않는다"를 "정책의
효과(매출 증가, 소비 이동 등)를 예측하거나 주장하지 않는다"로 일반화했다.

파일 상단의 "⚠️ 아직 서버에 연결되지 않았다" 주석은 2026-09-16 연결 완료 이후로도 안 고쳐져
있던 오기라 정정했다.

**손대지 않고 남긴 것(참고용)**: `ROLE`의 "사용자에게 하는 설명은 계획을 제출하는 **마지막
턴**에서만 한다"는 문구는 §③⑨(재제출 턴은 **첫** 제출 턴에서만 말한다)와 엄밀히는 어긋난다 —
흔한 경우(1차 통과)엔 "마지막"과 "첫"이 같은 턴이라 안 갈리지만, 재제출이 생기면 실제 마지막
턴은 말하지 않는 턴이 된다. 이번 지시는 `OUTPUT_RULES`에만 재제출 규칙을 추가하라고 했고
`ROLE` 이 문구는 범위 밖이라 그대로 뒀다 — 다음에 `ROLE`을 다시 볼 때 "제출 턴에서만"처럼
더 정확한 표현으로 다듬을 것.

### ⑪ `decision_note` 대응 보강 (2026-09-19)

`submit_plan` 도구 설명의 `data_needs[]` 항목에 **허용 필드를 전부 나열**했다: `id, need, fit,
sources, reason, warnings, decision_required, default_decision, (해당 시) substitute,
data_request`. 금지 문구만으로는 이름을 바꿔가며(`warnings_note` → `decision_note`) 재발하는
것을 §7⑥ 2026-09-18 live 에서 이미 확인했다 — 목록을 명시하면 "이 필드들 중에 없으면 안 된다"는
경계가 "이 이름만은 쓰지 마라"보다 명확하다.

**판단(요청받은 대로)**: 모델이 "선택지에 대한 설명"을 넣을 자리가 없어서 지어낸 것인지 —
`decision_note`는 이름상 `default_decision`(어떤 선택을 골랐는지)에 대한 부연으로 보이고,
`warnings_note`는 `warnings[]`에 대한 종합 메모로 보인다. 둘 다 **이미 있는 `reason` 필드**
(판정 이유, 자유 텍스트, 길이 제한 없음)로 충분히 담을 수 있는 내용이다 — 구조적으로 자리가
없는 게 아니라, 모델이 `reason`을 "fit 판정 이유"로만 좁게 해석하고 "왜 이 선택지를 default 로
골랐는지"는 별도로 적어야 한다고 판단한 것으로 보인다. 그래서 도구 설명에 "결정
(`default_decision`)을 고른 이유도 `reason`에 함께 쓴다"를 명시했다(위 목록 다음 문장). 새
필드를 스키마에 추가하지 않았다 — 기존 필드로 충분하다는 판단이고, 새 필드 추가는 계약 변경이라
더 근본적인 재발이면 다음에 FE 와 논의할 사안이다.

### ⑫ 2026-09-18 녹화 파일 확인 (읽기 전용, 2026-09-19)

`web/ai/recordings/plan-2026-09-18T07-18-06-180Z.json`에서 확인(코드 변경 없음):

- **결제 규모 data_need**(`dn_payment`): `fit: "substitute"`, `decision_required: true`,
  `default_decision: "use_substitute"` — §5.1 기준(이미 배분 로직에 확정돼 쓰이는 대리지표)과
  일치, `decision_required: true`도 §10.4 기준(실제 다른 선택지가 있음)과 일치.
- **도구 호출 순서**: 생성 자료 확인(4.5s) → 데이터 사전 확인·데이터 한계 확인(같은 턴, 4.6s,
  병렬) → 보유 자료 확인·격자 집계(같은 턴, 26.6s, 병렬) → 계획 정리(1차 129.4s, 재제출
  333.4s). §9-13("생성 자료 확인 → 보유 자료 확인 순서")과 일치.
- **`plan.axes`의 보조 축 3개**: `aux_biz_growth`(사업체 증가율, `(biz_2024−biz_2020)/biz_2020`,
  `status:"new"`, `role:"descriptive"`) · `aux_close_3y`(최근 3년 폐업 압력,
  `permit_closed_3y/store_cnt`) · `aux_emp_growth`(종사자 증가율,
  `(emp_2024−emp_2020)/emp_2020`) — §5.2 조건(2~4개, 변화축·분해축, descriptive, 기간 근거
  있음)과 일치. 기존 4축(`axis1~4`)도 함께 예고됨(`status:"existing"`).

### ⑬ ROLE·OUTPUT_RULES 의 "언제 말하는가" 정본 정리 (2026-09-19)

§7⑩에서 남겨뒀던 모순(재제출 시나리오에서 `ROLE`의 "마지막 턴"과 새 규칙 "첫 턴"이 어긋남)을
정리했다. `ROLE`의 문구를 "**제출 도구를 처음 부르는 턴에서만** 한다... 재제출 턴에는 말하지
않는다"로 고치고, `OUTPUT_RULES`에 있던 "재제출할 때는 설명을 다시 쓰지 않는다" 단락은 삭제했다
(같은 규칙이 두 섹션에 있던 것 — 이제 `ROLE`에만 있다). `OUTPUT_RULES`에는 내용 규칙(2~4문장·
계산값 금지)만 남기고 "제출 도구를 처음 부르는 턴에" 라는 범위 표시는 `ROLE`을 가리키는 참조로
바꿨다.

### ⑭ 보조 축 "최근 3년 폐업 압력"의 분모 불일치 — 근본 원인은 데이터 갭 (2026-09-19)

2026-09-18 녹화에서 `permit_closed_3y / store_cnt`로 정의된 이 축은, 확정 Axis 2
(`(permit_open_3y−permit_closed_3y) / store_cnt_food`)가 상쇄한 폐업 성분의 분해라고 소개됐는데
분모가 다르다(업종 범위: 음식점만 vs 전체 점포). **조사 결과 이건 모델의 부주의가 아니라 진짜
데이터 갭이다** — `store_cnt_food`는 `metrics.json`(웹 데이터 3개 파일 중 하나)에 **아예 없는
필드**다(확인: `python3 -c "json.load(open('metrics.json'))['records'][0].keys()"` → `store_cnt`·
`store_cnt_raw`만 있고 `store_cnt_food`는 없음). `axis2_value`의 기존 캐치 항목이 이미 이걸
문서화하고 있었다(`data_catalog.json`, "store_cnt_food 자체는 typology/metrics/allocation.json
어디에도 없는 필드다"). Axis 2 자체는 마스터 테이블 단계에서 미리 계산돼 `typology.json`에
결과값(`axis2_value`)만 실려 있고, 입력 필드는 도구가 못 본다 — 그래서 새 축을 만들 때
`compute_axis`로 `store_cnt_food`를 참조하는 것 자체가 애초에 불가능하다.

**조치**:
- `data_catalog.json`의 `permit_open_3y`·`permit_closed_3y` `caution`에 "이 필드로 새 비율 축을
  만들 때 `store_cnt`를 분모로 쓰면 Axis 2(분모 `store_cnt_food`, 음식 업종만)와 업종 범위가
  달라진다"는 주의와 `axis2_value` 항목 참조를 추가.
- `systemPrompt.js` §5.2 조건 1(겹치지 않음/분해)에 "성분을 분해할 때는 원래 축의 분모를 그대로
  쓴다. 원래 분모가 metrics.json 에 없어 그대로 못 쓰면 이 축은 만들지 않거나, 분모가 다르다는
  것을 caveat 에 명시한다 — 조용히 다른 분모로 바꿔 쓰지 않는다"를 추가. **무조건 "분모를
  똑같이 맞춰라"로 쓰지 않았다** — `store_cnt_food`는 애초에 접근 불가능해 그 규칙 자체가
  이행 불가능하기 때문. 대신 "못 맞추면 만들지 말거나 밝혀라"로 현실적인 선택지를 줬다.

**`store_cnt_food`가 0/null 인 격자 수(analysis_target 기준) — 확인 불가로 보고**: 이 필드는
마스터 테이블(`data_processed/master.parquet`)에만 있는데, 이 값은 `.gitignore`
(`/data_processed/*`, `ordinance_rules.json` 만 예외)로 이 체크아웃에 없고 원본 재생성에 필요한
`pyarrow`도 미설치다(`ModuleNotFoundError: No module named 'pyarrow'`). 그럴듯한 값을 추정하지
않고 "확인 필요"로 남긴다 — 마스터 테이블을 만든 세션·환경에서만 확인 가능하다.

### ⑮ execute(4단계) 착수 준비 상태 — 아직 시작 전, 무엇이 비어 있는지 (2026-09-19, 보고만)

**있는 것**: 도구 구현 자체(`build_chart.js`·`build_map.js`·`build_table.js`·`submit_report.js`)
와 그 단위 테스트(`build_artifacts.test.js` 등), `executeTool()` 디스패처의 해당 `case`들, plan/
execute 겸용 도구(`get_field_catalog`·`aggregate_grids`·`compute_axis`)도 이미 동작한다.

**없는 것(전부 미착수)**:
1. `web/ai/routes/execute.js` 자체가 없다.
2. `vitePlugin.js`에 `/api/ai/execute` 라우트 등록이 없다(주석에만 "언급"돼 있음).
3. `definitions.js`에 execute 단계 전용 도구 목록(`PLAN_TOOL_DEFINITIONS`에 대응하는
   execute 버전 — `get_field_catalog`·`aggregate_grids`·`compute_axis`·`build_chart`·
   `build_map`·`build_table`·`submit_report`)이 없다.
4. **`artifact` SSE 이벤트를 실제로 내보내는 코드가 없다** — `executeTool()`은 `ctx.artifacts`에
   push만 하고 아무도 emit 하지 않는다. `loop.js`도 `artifact` 타입을 모른다.
5. §10.4 "execute 차단"(`fit==="unavailable"`인 data_need 가 `exclude` 되면 모델 호출 전에
   `error(code:"validation", retryable:false)`) 로직이 없다.
6. §4.1 "서버는 무상태 — execute 는 FE 가 보낸 plan 을 다시 스키마 검증"하는 로직이 없다.
7. §6 "보고서 수치 대조"의 별도 step(`<submit_report id>_facts`) 방출 규칙이 없다 —
   `submit_report.js`는 `warnings` 배열만 돌려주고, 자기 파일 상단 주석에 "이걸 어느 step 에
   붙일지는 호출부(아직 구현 전)가 정할 문제"라고 이미 명시돼 있다.
8. execute 전용 시간 상한 상수가 없다(§10.4 "4단계 실측 후 정함" — 예정된 공백).
9. `decisions`(FE 가 보내는 `{data_need_id: "accept"|"use_substitute"|"exclude"}`)를 받아
   실행에 반영하는 경로 자체가 없다(라우트가 없으니 당연히 없음).
10. `web/ai/schema/artifact.schema.json` 이 없다 — plan 처럼 ajv 로 구조 검증하는 스키마 파일
    자체가 아직 없다(§6 artifact.v1 타입은 문서에만 있음).

**녹화 plan 을 입력으로 AI_FAKE_MODEL execute 흐름을 끝까지 돌릴 수 있는가 → 아니오.**
`/api/ai/execute` 엔드포인트 자체가 없어 curl 을 보낼 대상이 없다. 최소 1·2·3·4 가 있어야
"도구 호출 → artifact → submit_report" 까지는 흉내 낼 수 있고, 5·6·7 은 §10.4/§6 계약을
정확히 지키려면 필요하다(없어도 "끝까지 돌아는 간다"는 의미로는 필수는 아니다).

### ⑯ 계획서 "분석 축" 표의 정의 문자열 출처 (확인만, 2026-09-19)

`plan.axes[].formula_display`(예: `"store_cnt / (pop_2024 + emp_2024)"`)는 **모델이 직접 쓰는
텍스트 필드**다 — `plan.schema.json`·`definitions.js` 양쪽에서 `{ type: "string" }` 로 선언돼
있을 뿐, FE 가 `spec`(`AxisSpec`)에서 포맷해서 만드는 것이 아니다(`AI_HANDOFF.md` §5 의 타입
주석도 `formula_display: string; // "store_cnt / (pop_2024 + emp_2024)"` 로 예시를 들어 직접
쓰는 자유 텍스트임을 보여준다). 기존 축은 metrics.json 필드명을 그대로 수식처럼 쓰고, 새 축도
같은 스타일을 따른다.

`data_catalog.json` 필드에는 **짧은 한글 라벨이 따로 없다** — 각 필드는 `file, meaning, unit,
null_meaning, caution, source` 만 갖고 있고, `meaning`은 라벨이 아니라 완전한 설명 문장이다(예:
`store_cnt` 의 `meaning` = "소상공인 상가(상권)정보 점포 수 — 가맹 제외 업종..."). 그래서
`formula_display`에 원본 필드명이 그대로 나오는 것은 지금 있는 자료로는 자연스러운 결과다 —
한글 라벨을 쓰려면 모델이 `meaning`에서 직접 줄여 써야 한다.

**2026-09-19 재확인(더 강한 근거) — execute 구현하며 확인**: 문서에 "모델이 쓴다"는 명시적
문장은 끝내 없었지만, **스키마 구조 자체가 서버·FE 유도를 구조적으로 불가능하게 만든다**는
근거를 찾았다. `AxisPlan.spec`은 `status:"new"`일 때만 필수고 `status:"existing"`인 축(기존
4축)엔 아예 없다 — 그런데도 `formula_display`는 **모든 축에 필수**다. 실제로 녹화 plan 의
`axis4`(`status:"existing"`)는 `spec` 없이 `formula_display: "격자 내 개별공시지가 필지
중앙값(원/㎡)"`을 갖고 있다 — `AxisSpec`(op/a/b) 으로는 표현조차 안 되는 순수 서술문이다.
`spec`이 없는 축에서도 `formula_display`가 나온다는 것 자체가, 이 필드가 `spec`에서 기계적으로
유도되는 게 아니라 모델이 직접 쓴다는 확정적 증거다. execute artifact 조립(§⑲②)도 이 결론을
그대로 따른다 — 서버가 재포맷하지 않고 plan 에 이미 있는 문자열을 그대로 가져다 쓴다.

### ⑰ 녹화 plan 의 "군위군 기준선 확인 필요" (확인만, 2026-09-19)

`plan.data_needs[0]`(`dn_tier`, "압박 등급... 우선순위를 가른다")의 `warnings[]`에 실려 있고,
근거는 `evidence: "데이터 한계 gunwi_status"` — `limitations.json`의 `gunwi_status` 항목과
정확히 일치한다(`statement`: "군위군의 행정안전부 인구감소지역 지정 여부를 `data/` 안에서 확인할
수 없다", `warning_level: "caution"`).

**이 질문(대표 질문)의 결론에 영향을 주는가 → 지금 당장은 아니다.** `gunwi_status`의
`plan_handling`이 정확히 이렇게 적어뒀다: "지정 대상으로 확인되면 군위군 소재 격자의 기준선이
이미 15%라는 뜻이 되어 배분을 다시 계산해야 하지만, **현재 배분은 이를 반영하지 않았다**." 즉
지금 화면에 나가는 `rate_c`/`tier`/`budget_c_krw` 는 군위군 여부와 무관하게 이미 확정된 값이고,
이 caution 은 "그 확정값이 완전한 정책 근거를 갖췄는지"에 대한 미해결 질문이지 "숫자가 달라질 수
있다"는 경고가 아니다 — 모델이 `caution`(아니라 `high`)으로 매긴 것도 이 판단과 일치한다.

### ⑱ 보조 축 조건 1 단일화 + `web/public/ai-recordings/` gitignore (2026-09-19)

§7⑭에서 "만들지 않거나 caveat 에 명시"로 남겨뒀던 두 선택지가 실행마다 결과를 다르게 만든다는
지적에 따라 **"분모를 못 맞추면 만들지 않는다"로 단일화**했다(`systemPrompt.js` 조건 1,
`data_catalog.json`의 `permit_closed_3y` caution 도 같은 문구로 정정). caveat 를 달고 만드는
선택지는 지웠다.

`web/public/ai-recordings/`(FE 담당이 replay 확인용으로 로컬에 띄운 것)를 루트 `.gitignore`에
추가했다 — `web/.gitignore`의 `ai/recordings/`(원본 녹화)와는 다른 디렉터리라 별도로 추가가
필요했다.

### ⑲ execute(4단계) ①②③④ 구현 완료 (2026-09-19)

`docs/AI_HANDOFF.md` §4.1·§6·§7·§10.4 를 다시 읽고 순서대로 구현했다. **라이브 API·실
`/api/ai/*` 호출은 전혀 없이** 진행했다 — `AI_FAKE_MODEL` 스크립트 스텁 + 실제 네트워크 소켓
없는 fake req/res(`ai/tests/_http_mocks.js`)로만 검증했다.

**① `routes/execute.js` + `/api/ai/execute` 등록 + execute 전용 도구 목록 + §10.4 실행 차단**
- `web/ai/routes/_shared.js`(신규)로 `readJsonBody`·`makeRunId`·`saveRecording`·
  `wireAbortOnDisconnect`(§7[C]의 `res.on('close')` 배선)를 뽑아 `plan.js`·`execute.js` 둘 다
  이걸 쓴다 — 복사하지 않았다. `plan.js`는 동작 변경 없는 리팩터(§⑧에서 고친 abort 배선을
  그대로 재사용하게 됨).
- `EXECUTE_TOOL_DEFINITIONS`(신규): `get_field_catalog`·`aggregate_grids`·`compute_axis`·
  `build_chart`·`build_map`·`build_table`·`submit_report` — §7 표에서 plan 전용인
  `get_data_inventory`·`get_data_limitations`·`submit_plan`만 뺐다.
- §4.1 "서버는 plan 을 다시 스키마 검증한다"는 `submit_plan.js`의 `submitPlan()`을 그대로
  재사용했다(새로 안 짬) — 검증 실패 시 `error(code:"validation", retryable:false)`.
- §10.4 `decisions` 검증(모르는 `need_id`·허용 안 된 값 → validation 오류, 빠진 키는
  `default_decision`으로 보정)과 **실행 차단**(`fit==="unavailable"`인 need 가 `exclude`되면
  모델 호출 전에 즉시 `error`)을 구현 — 둘 다 `runAgent` 호출보다 먼저라 API 비용이 안 나간다.
  차단 메시지는 실제로 막힌 need 의 이름을 넣어 일반화했다(아래 모호점 참고).

**② artifact 조립·검증·방출** — 이전에 없던 진짜 빈 구멍이었다: `executeTool`의
`build_chart`/`build_map`/`build_table` 케이스는 `ctx.artifacts`에 쌓기만 하고 **아무도
`artifact` SSE 이벤트를 emit 하지 않았다**(§7⑮에서 이미 지적한 gap). 이번에 고쳤다:
- `web/ai/schema/artifact.schema.json`(신규) — §6 `Artifact` 타입 5종(report/chart/map/table/
  axis)의 JSON Schema. `web/ai/tools/validate_artifact.js`(신규)가 이걸로 검증한다.
- 검증 실패는 **재제출 대상이 아니라 서버 버그**로 취급해 바로 던진다(artifact 는 모델이 아니라
  서버가 만든다, §6). 실제로 개발 중 두 개의 진짜 버그를 이 방식으로 바로 잡았다: `compute_axis`
  의 `stats`에 artifact 스키마에 없는 `axis_id`가 새고 있었고, `build_chart`의 `source.call_id`가
  통째로 비어 있었다(§6 필수 필드인데 `build_chart.js` 자체는 `tool_use.id`를 모른다 — dispatcher
  가 채워야 했다).
- `compute_axis`(execute 모드)는 `AxisSpec.id`를 그대로 artifact id 로 쓴다(`plan.axes[]`/
  `plan.new_assets[]`와 자연히 일치). `formula_display`·`null_rule`·`save`는 `AxisSpec` 자체엔
  없는 필드라, 같은 id 로 **이미 승인된 plan**(`ctx.plan`, execute 라우트가 채워 넣는다)에서
  찾아 채운다.
- `emitArtifact()`가 emit 직전에 `JSON.parse(JSON.stringify(artifact))`로 한 번 왕복시킨다 —
  `build_chart`가 `series` 없이 만들면 `{series: undefined}` 키가 남는데, 실제 전송(SSE
  `JSON.stringify`)에서는 사라질 값이라 검증도 실제로 나갈 모양 그대로 해야 했다.

**③ `submit_report` + §6 수치 대조 별도 step** — `submit_report.js`는 이미 `warnings`(facts 에
없는 숫자)를 돌려주고 있었지만, 그 파일 자신의 주석이 "이걸 어느 step 에 붙일지는 호출부(아직
구현 전)가 정할 문제"라고 명시해둔 상태였다(§7⑮). `outcome.extraStatus`라는 일반 메커니즘을
추가했다(`{suffix, label, state, detail}`) — `loop.js`가 이걸 보면 `${tool_use.id}${suffix}`
id 로 별도 status 를 낸다. `submit_report` 전용 분기를 `loop.js`에 심지 않고, 다른 도구도 같은
방식을 쓸 수 있게 일반화했다. 문제없으면 `extraStatus`를 안 채우므로 자동으로 침묵한다.

**④ 통합 테스트** — `web/ai/tests/routes_execute_integration.test.js`(신규). 2026-09-18 live 로
받은 실제 승인 계획(`plan-2026-09-18T07-18-06-180Z.json`)을 그대로 읽어, `plan.deliverables`
6개(표 2·차트 1·지도 1·보조 축 3종·보고서 1)를 정확히 만드는 4턴짜리 스크립트를
`createScriptedFakeClient`로 짜서 `handleExecute()` 전체(라우트 → `runAgent` → 실제 도구 구현)를
끝까지 돌렸다 — 통과. artifact 8개(표 2+차트 1+지도 1+**축 3개**(§5.2 "deliverable 과 artifact
가 여기서만 1:N")+보고서 1), `message_delta` 1개(제출 턴에서만, §1 규칙이 execute 에도 그대로
적용됨 — `loop.js` 공용이라 당연하지만 실제로 확인함), 수치 대조 통과(침묵) 까지 전부 확인했다.

**plan 쪽에서 이미 해결한 것들이 execute 에도 그대로 적용되는지 확인**(재사용 여부):
| 항목 | 재사용 여부 |
|---|---|
| abort = `res.on('close')`(§⑧) | ✅ `routes/_shared.js`의 `wireAbortOnDisconnect` 공용 |
| 제출 턴 텍스트만 emit(§③, §7⑩) | ✅ `loop.js`가 phase 를 모르므로 자동으로 적용됨(위 통합 테스트로 확인) |
| `max_tokens` 절단 디스패치 전 분기(§7⑦) | ✅ `loop.js` 공용 로직, execute 도 그대로 받음 |
| `rejectedFieldPreview` 로깅(§7⑥) | submit_plan 전용이라 execute 에는 해당 없음(execute 에 재제출 루프가 있는 도구는 없다) |

**계약이 모호해서 임의로 정한 것들(보고)**:
1. **execute 시간 상한** — §10.4 "4단계 실측 후 정한다"만 있고 실측이 없다(이번 세션도 라이브
   금지). `EXECUTE_TIME_LIMIT_MS = 600_000`(10분, plan 의 360초보다 넉넉히)으로 잠정치를 뒀다 —
   plan 보다 도구 호출이 많을 것으로 예상해서다. **다음 라이브 실행에서 실측 후 갱신할 것.**
2. **execute `max_tokens`** — 같은 이유로 실측이 없다. plan 과 같은 `32,000`을 잠정치로 뒀다.
3. **"승인 안 된 plan" 차단** — 지시 문구에 있었지만 §4.1·§10.4 어디에도 "승인 여부"를 나타내는
   필드가 요청 스키마(`{plan, decisions, record}`)에 없다. 승인은 FE 화면에서 사용자가 누른
   뒤에만 이 엔드포인트가 호출되는 것으로 전제돼 있는 것으로 읽었다 — 그래서 별도의 "승인됨"
   플래그 검사는 만들지 않았고, 대신 §4.1 이 명시한 **plan 재검증**(스키마+의미 조건)만으로
   "이 plan 이 유효한 계획인지"를 확인한다. 승인 자체를 서버가 확인해야 한다면 계약에 필드를
   추가하는 논의가 먼저 필요하다.
4. **차단 메시지 문구** — §10.4 "mock 과 같은 문구를 쓴다"의 예시가 유동인구(footfall) 시나리오
   하나뿐이고, FE `client.js`의 `EXECUTE_BLOCKED_MESSAGE`도 시나리오별 맵(`{footfall: "..."}`)이라
   범용 상수가 아니다. 다른 data_need 가 차단 사유일 때 "유동인구"를 그대로 쓰면 틀린 안내가
   되므로, 같은 톤·구조를 유지하되 실제로 막힌 `need.need`를 넣어 일반화했다(대표 시나리오에서는
   문서 예시와 사실상 같은 문장이 나온다).
5. **artifact id (chart/map/table)** — `build_chart`/`build_map`/`build_table`의 입력 스키마에
   id 필드가 없어(§7 표) 모델이 어느 `plan.deliverables[]`에 대응하는 호출인지 알려줄 방법이
   계약에 없다. fixture(`chart_rate`, `table_candidates`)의 사람이 고른 슬러그는 지금 도구
   입력으로 기계적으로 재현할 수 없어, `${kind}_${tool_use.id}`(항상 유일·그 호출로 추적 가능)를
   썼다. **`compute_axis`만 예외** — `AxisSpec.id`가 이미 안정적 식별자라 그대로 썼다(모호하지
   않음).
6. **axis artifact 의 `format`** — §6에 "비율·변화율은 percent"라는 한 줄만 있고 정확한 규칙은
   없다. `op:"difference"` → `number`, 나머지(`ratio`·`growth_rate`) → `percent`로 추정했다.
7. **axis/chart/map artifact 의 `notes`** — 채우는 규칙이 계약에 없다(예: "값 없음 84격자 제외"
   같은 해석 주의를 자동 생성하는 로직은 없음). 지금은 빈 배열 `[]`로 둔다 — 기존
   `build_chart.js`/`build_map.js`도 이미 그랬다(새로 생긴 문제 아님, 손 안 댐).
8. **execute 단계 모델에게 주는 초기 user 메시지 형식** — §4.1·§10.4 어디에도 정확한 문구가
   없다. `"다음 승인된 계획을 실행하고 submit_report 로 마무리하세요.\n\n${JSON.stringify(plan)}"`
   + `decisions`가 accept 가 아닌 need 목록을 직접 지었다 — 다음에 실측하면서 다듬을 여지가 크다.

npm run test:ai **89개** 통과(기존 73 + 신규 16: `execute_artifacts.test.js` 9개,
`routes_execute.test.js` 5개, `routes_execute_integration.test.js` 1개, 기타 +1). 실제
`/api/ai/execute` 서버 호출은 하지 않았다(fake req/res + 스크립트 스텁으로만 검증).

### ⑳ execute 입력용 plan 준비 + 수치 대조 음성/양성 테스트 (2026-09-19)

**[1]** 녹화 plan(`plan-2026-09-18T07-18-06-180Z.json`)에서 "최근 3년 폐업 압력"(`aux_close_3y`)
축을 `plan.axes`·`plan.new_assets`에서 제거하고 `d_axes_aux` deliverable 제목을 "보조 축
3종(...)" → "보조 축 2종(사업체·종사자 증가율)"로 고쳐 `web/ai/fixtures/plan.live-0918-edited.json`
으로 저장했다(§7⑱ "분모 못 맞추면 만들지 않는다" 단일화에 맞춘 것 — `store_cnt_food`가 웹
데이터에 없어 이 축은 애초에 만들면 안 됐다, §7⑭). 다른 내용은 건드리지 않았다(diff 로 확인:
세 자리 외 전부 원본과 동일). `submitPlan()`(ajv+`checkSemantics()`) 통과 확인.

**[2]** `web/ai/tests/execute_facts_check.test.js`(신규) — `createScriptedFakeClient` +
`handleExecute()` 전체로 §6 수치 대조를 양쪽 다 고정했다: facts 에 없는 숫자(999)가 markdown 에
있으면 `status` 이벤트(`id: "<tool_use.id>_facts"`, label "보고서 수치 대조", state "warn",
detail "근거 수치에 없는 숫자 1개")가 뜨고, submit_report 자신의 메인 status 는 `done` 그대로
유지됨(§6 "갱신하지 말고 새 step 으로 낸다") 확인. facts 에 있는 숫자만 쓰면 `_facts` 이벤트
자체가 없음(침묵)도 확인. `npm run test:ai` **91개** 통과.

### ㉑ live execute 1회 — **1차 시도에서 즉시 실패, 진짜 서버 버그 발견 (2026-09-19)**

**2026-09-18 18:03:40 ~ 18:03:47 KST(총 7초)** — 지시된 멈춤 조건("submit_report 까지 못
감")에 해당해 **추가 수정·재실행 없이 멈췄다.** 녹화:
`web/ai/recordings/execute-2026-09-18T09-03-47-159Z.json`.

**원인 — Anthropic API 가 요청 자체를 400 으로 거부함**(모델이 응답을 시작하기도 전, t=756ms):
```
tools.3.custom: For 'object' type, 'additionalProperties' must be explicitly set to false
```
`tools.3` = `EXECUTE_TOOL_DEFINITIONS`의 4번째 도구(0-indexed) = `build_chart`. 원인은
`web/ai/tools/definitions.js`의 `build_chart`(`query`·`x`·`y`·`series`)·`build_map`(`layer`)·
`build_table`(`query`) 입력 스키마가 `{ type: "object" }`만 있고 `additionalProperties: false`가
없다 — Claude strict 도구 호출은 모든 `object` 타입 노드에 이게 있어야 한다(파일 상단 주석이 이미
이 규칙을 알고 있었는데 이 세 도구만 빠뜨렸다). **이 세 도구가 실제 Anthropic API 요청에 실린
건 이번이 처음이다** — `EXECUTE_TOOL_DEFINITIONS`을 이번 세션에 처음 만들었고, 그 전엔
`TOOL_DEFINITIONS` 객체 안에 정의만 있었을 뿐 `PLAN_TOOL_DEFINITIONS`(plan 전용, 이 셋을
포함 안 함)로만 나갔어서 이 버그가 라이브에서 한 번도 걸린 적이 없었다 — 단위 테스트는 도구
스키마의 JSON Schema 자체를 Anthropic 규칙으로 검증하지 않으니 못 잡았다.

**왜 지금 고치지 않았는가**: 지시가 "다음 중 하나라도 해당하면 추가 수정·재실행 없이 멈추고
보고"였고 이번 실행이 정확히 그 조건(`submit_report`까지 못 감)이라 여기서 멈췄다. 고치는 방법
자체는 이미 분명하다(§5[C]/submit_plan 의 선례와 같은 클래스): `query`·`layer`·`x`·`y`·`series`
는 여러 모양의 합집합(`AggregateQuery | {axis_id,...}` 등)이라 strict 스키마로 전부 나열하기
어렵다 — `submit_plan`이 같은 이유로 `strict:false` 예외를 받은 선례가 있다(§7 "다른 도구를
strict 에서 빼려면 같은 근거(재현 기록)가 있어야 한다" — 이번 재현이 그 근거다). 다음 세션에서
`build_chart`·`build_map`·`build_table`을 `strict:false`로 바꾸거나 `query`/`layer` 의 실제
합집합 형태를 strict 스키마로 온전히 표현하는 것 중 하나를 택해 고치고, **처음부터 다시 live
execute 로 재현·검증해야 한다.**

npm run test:ai **91개** 통과(이 버그를 못 잡은 한계 그대로 — 단위 테스트는 도구 함수의 로직만
보고 Anthropic 쪽 strict 스키마 제약은 실제 API 호출로만 드러난다).

### ㉒ build_chart/build_map/build_table strict:false 전환 + count_tokens 사전 점검 + live execute 2차(성공) (2026-09-19)

**[1] 스키마 수정 — strict:false로 감(재현 기록 확보)**: `query`/`layer` 를 `oneOf`(AggregateQuery
| 히스토그램, builtin 레이어 | axis 레이어)로 표현해 `strict:true` 유지를 시도했으나,
`count_tokens` 사전 점검(아래 [3])이 **"Schema type 'oneOf' is not supported"** 로 즉시
거부했다 — Anthropic strict 도구 스키마는 `oneOf` 자체를 지원하지 않는다는 확정 답을 과금 없는
조회로 얻었다. `query`/`layer` 는 진짜 합집합이라 `oneOf` 없이 한 스키마로 표현 불가능하므로,
`submit_plan`과 같은 근거로 이 셋을 `strict:false`로 전환했다. `AGGREGATE_QUERY_SCHEMA`·
`LIST_GRIDS_QUERY_SCHEMA`를 공용 상수로 뽑아 `aggregate_grids`(`strict:true` 유지)와
공유한다(복사 안 함).

`strict:false`로 간 도구는 서버가 ajv 로 검증하는지 확인 → **없어서 추가했다**:
`validate_tool_input.js`(신규)가 `TOOL_DEFINITIONS[name].input_schema`를 그대로 ajv 로 돌리는
범용 함수를 제공하고, `executeTool` 디스패처가 `build_chart`/`build_map`/`build_table` 실행
직전에 검증해 위반 시 던진다(`loop.js`가 잡아 `tool_result`를 `is_error:true`로 모델에
돌려준다 — 다른 `build_*` 오류와 같은 경로). 양성(정상 통과)·음성(위반 시 던짐) 둘 다 테스트로
고정.

**[2] 정적 재발 방지 테스트**: `tool_schemas.test.js`(신규)가 `PLAN_TOOL_DEFINITIONS`·
`EXECUTE_TOOL_DEFINITIONS` 전체를 훑어 `strict:true` 도구는 모든 object 노드(`oneOf`/`anyOf`
가지 포함)에 `additionalProperties:false`가 있는지 검사한다. **"실제 라우트가 보내는 목록과
테스트가 검사하는 목록이 같은 출처인지"**도 확인 — ES 모듈 singleton 이라 참조 수준에서
당연히 같지만, `routes/plan.js`·`routes/execute.js`가 이 이름들을 실제로 import 해서
`client.messages.stream()`에 넘기는지 소스 텍스트로도 대조했다.

**[3] `count_tokens` 사전 점검 스크립트**: `web/scripts/check-tool-schemas.mjs`(신규) —
`system+tools`를 `/v1/messages/count_tokens`에 보내 도구 스키마 오류를 과금 없이 미리 잡는다.
이번에 정확히 그 용도로 두 번 썼다: (a) `oneOf` 시도가 실제로 거부되는지 확인, (b)
`strict:false` 전환 후 통과하는지 확인(`plan input_tokens=15224`, `execute
input_tokens=15278`, 둘 다 ✅). **다음부터 도구 스키마를 바꿀 때마다 live 실행 전에 이 스크립트를
먼저 돌릴 것.**

**[4] live execute 2차 시도 — 성공, submit_report 까지 완주**: **2026-09-18 21:14:38 ~
21:16:24 KST(총 106초, 서버 측 시계로는 98.5초)**. 녹화:
`web/ai/recordings/execute-2026-09-18T12-16-24-314Z.json`. 멈춤 조건(submit_report 까지 못 감
/ 600초 초과 / deliverables 누락) **전부 해당 없음** — 정상 완주.

턴 4개, 전부 `stop_reason=tool_use`, `사고글자수=0`(1차 live 실행과 마찬가지로 이번에도 extended
thinking 을 전혀 안 씀):

| 턴 | output_tokens | tool_use | 내용 |
|---|---:|---:|---|
| 1 | 621 | 3 | `get_field_catalog` + `aggregate_grids`×2(총량·구간별 집계) |
| 2 | 1,216 | 3 | `compute_axis`×2(사업체·종사자 증가율, 2축으로 조정됨 — §⑳[1] 참고) + `aggregate_grids`×1(5%p 유형 분포) |
| 3 | 1,295 | 4 | `build_table`×2 + `build_chart`×1 + `build_map`×1 |
| 4 | 3,807 | 1 | `submit_report`(텍스트 0자 — `message_delta` 0건, 아래 참고) |

(합계 6,939 = `run_completed.usage.output_tokens` 와 정확히 일치 — 대조 검증됨.)

**도구 호출 순서와 artifact**(총 7개 = deliverable 6개, 보조 축만 2:1):
1. `데이터 사전 확인`(get_field_catalog) → `격자 집계`×2
2. `새 축 계산`(compute_axis×2) → artifact `axis` × 2: `aux_biz_growth`(사업체 증가율
   2020→2024) · `aux_emp_growth`(종사자 증가율 2020→2024) — **`aux_close_3y`(폐업 압력)는
   plan 에서 이미 뺐으므로 안 나왔다(§⑳[1] 그대로 반영됨, 확인됨)**
3. `격자 집계`(5%p 유형 분포)
4. `표 생성`(build_table×2) → artifact `table`×2: "5%p 우선 검토 후보 격자 목록 (56격자)" ·
   "3%p 구간 상위 검토 후보 목록 (압박 등급·개폐업 흐름 순, 상위 60격자)"
5. `그래프 생성`(build_chart) → artifact `chart`: "유형별 추가 캐시백 구간(0/3/5%p) 격자 수 분포"
6. `지도 레이어 준비`(build_map, builtin `rate`) → artifact `map`: "격자별 추가 캐시백
   구간(0/3/5%p) 지도"
7. `보고서 작성`(submit_report) → artifact `report`: "대구로페이 추가 캐시백 우선 검토 후보
   (정책 C: 0/3/5%p)"

**deliverables 6개 전부 생성 확인, 빠지거나 추가된 것 없음** — `d_tbl_5p`·`d_tbl_3p`·
`d_chart_type`·`d_map_rate`·`d_axes_aux`(→ axis artifact 2개)·`d_report`.

**`message_delta` — 0건.** 이번 실행에서 모델이 `submit_report`를 부르는 턴에 설명 텍스트를 전혀
안 썼다(§1/§7⑩ 규칙은 "쓰면 처음 한 번만 내보낸다"이지 "반드시 써야 한다"는 강제가 아니다 —
버그는 아니고 관찰 사실로 기록).

**보고서 전문**은 이 세션의 채팅 응답에 그대로 남겼다(마크다운 약 2,500자, facts 18개, 녹화
파일에도 그대로 있음) — 요지: 833격자
중 5%p 56·3%p 651·0%p 126 구간별 근거(압박 등급 조합, 유형 분포, 행정동 분산)를 표로 정리하고,
보조 축 2종(사업체·종사자 증가율, 둘 다 중위값 음수)을 "설명 전용, 배분 불변"으로 명시했으며,
고정비 축 임계값 불안정성·결제 대리지표·상권 경계 부재·군위군 확인 필요·"더 있으면 좋을 자료"
3건까지 §9 도메인 규칙을 빠짐없이 반영했다.

**§6 수치 대조 — 진행 중 새 버그 발견·수정**: live 응답에는 `보고서 수치 대조: 근거 수치에
없는 숫자 1개`로 찍혔다. 재계산해보니 **실제로는 21개**(`500`(500m 격자 표기)·연도(2019·
2020·2024)·퍼센트 소수(4.5·11.7·6.7·2.3·12.4·9.8)·행정동 격자수(1·2·4·6·8)·`84`(전체
미관측 수, facts 에 없음)·`10`·`15`(퍼센트) 등, 대부분 §6 문서가 이미 경고한 "정규식 휴리스틱
오탐"). **원인은 `submit_report.js`의 반환값 설계 버그** — `warnings`는 숫자가 몇 개든 문장
하나에 다 묶은 배열(`length`는 항상 0 또는 1)인데, `definitions.js`가 `warnings.length`를
"안 맞는 숫자 개수"로 썼다(내가 이번 세션에 §1[1]③에서 짠 코드다). `submit_report.js`에
`unmatchedCount`(정확한 개수)를 추가하고 `definitions.js`가 그걸 쓰게 고쳤다. 기존
`execute_facts_check.test.js`의 "1개" 테스트는 **우연히 진짜 1개짜리라 이 버그를 못 잡았다** —
2개 이상인 케이스를 추가해 정확한 개수가 나오는지 고정했다. 정규식 오탐 자체(연도·퍼센트가
걸리는 것)는 §6 문서가 이미 알고 받아들인 한계라 손대지 않았다.

**execute 초기 user 메시지 전문**(다듬을 때 참고): 총 8,037자, 구조는 다음과 같다 —
```
다음 승인된 계획을 실행하고 submit_report 로 마무리하세요.

{"schema_version":"plan.v1", ... plan.live-0918-edited.json 전체를 JSON.stringify 한 것 ...}

사용자 선택(이 실행에서 반드시 반영할 것):
- dn_payment(격자별 결제 규모(추가 캐시백 소요·배분 가중)): use_substitute
- dn_trade_area('상권' 단위로 구분해 보기): use_substitute
```
(`dn_trade_area`는 `decisions`에 명시 안 했지만 `default_decision`이 이미 `use_substitute`라
자동으로 포함됨 — §10.4 "빠진 키는 default_decision 으로 보정" 그대로 동작.)

npm run test:ai **99개** 통과(기존 98 + 신규 1: 수치 대조 개수 정확성). 라이브 API 는
`count_tokens`(과금 없음) 2회 + `execute` 1회(성공) — plan 실호출은 없었다.

### ㉓ 수치 대조 21건 분류·정규화, message_delta 의무 규칙 복원 (2026-09-19, 라이브 호출 없음)

저장된 녹화(`execute-2026-09-18T12-16-24-314Z.json`)와 그 안의 보고서만으로 진행했다.

**[1] 21건 분류 및 정규화 — 9건으로 감소**

| 숫자 | 문맥(±10~15자) | 분류 | 처리 |
|---|---|---|---|
| 500 | "SGIS 500m 격자 중" | ③ 정책 상수 | 구조 문구 제거(`\d+m\s*격자`) |
| 10 | "점포 10개 이상" | ③ 정책 상수(분석 대상 정의) | 구조 문구 제거(`점포\s*\d+개\s*이상`) |
| 4 | "고정비 부담(Axis 4)" | ③ 축 번호 라벨 | 구조 문구 제거(`Axis\s*\d`) |
| 1 | "수요 구조(Axis 1)" | ③ 축 번호 라벨 | 구조 문구 제거(`Axis\s*\d`) |
| 2 | "압박 등급 2(경쟁 압력…" | ③ 등급 라벨 | 구조 문구 제거(`등급\s*\d`) |
| 121 | "등급 0: 121 · 유형 미확정" | **① 진짜 불일치** | 그대로 둠 |
| 8 | "8유형 분류에 실패한" | ③ 유형 수 상수 | 구조 문구 제거(`\d+유형`) |
| 6 | "나머지 6유형에는" | ③ 유형 수 상수 | 구조 문구 제거(`\d+유형`) |
| 84 | "84격자가 미관측이며" | **① 진짜 불일치** | 그대로 둠 |
| 2019 | "2019→2020 계단식" | ② 연도 | 연도 범위(2018–2024) 제외 |
| 2020 | "2019→2020 계단식" | ② 연도 | 연도 범위 제외 |
| 2024 | "증가율(2020→2024)" | ② 연도 | 연도 범위 제외 |
| 4.5 | "중위 −4.5%(p25" | ④ 서식 차이(facts: `f_biz_median=-0.0447`) | 퍼센트-비율 정규화(허용오차 0.05) |
| 25 | "(p25 −11.7%" | ⑤ 분위수 라벨 오인 | 추출 정규식이 문자+숫자 안 잡음(`(?<![a-zA-Z])`) |
| 11.7 | "p25 −11.7% · p75" | **① 진짜 불일치**(p25 값 자체가 facts 에 없음) | 그대로 둠 |
| 75 | "· p75 +6.7%)" | ⑤ 분위수 라벨 오인 | 위와 동일 |
| 6.7 | "p75 +6.7%) -" | **① 진짜 불일치**(p75 값 facts 에 없음) | 그대로 둠 |
| 2.3 | "중위 −2.3%(p25" | ④ 서식 차이(facts: `f_emp_median=-0.0234`) | 퍼센트-비율 정규화 |
| 12.4 | "p25 −12.4% · p75" | **① 진짜 불일치** | 그대로 둠 |
| 9.8 | "p75 +9.8%)  두 축" | **① 진짜 불일치** | 그대로 둠 |
| 15 | "기준선이 이미 15%인지" | ③ 국가 정책 기준선 | 구조 문구 제거(`기준(?:선)?이?\s*이미\s*\d+%`) |

**구조 문구 제거(③)를 적용하고 나서야 드러난 추가 3건**(원래 목록엔 "4"·"2"·"1"이 Axis/등급
라벨 뒤에 가려 안 보였다 — 중복 값은 첫 예시만 보고되는 방식이라):
| 숫자 | 문맥 | 분류 | 처리 |
|---|---|---|---|
| 2 | "만촌1동·고산2동…(각 2격자)" | ⑤ 행정동 이름에 포함된 숫자 | 구조 문구 제거(`[가-힣]+\d+동`) 후에도 "각 2격자" 자체는 남음 → **① 취급** |
| 1 | "점포 수가 1~2개인 격자" | 서술적 범위 표현 | **① 취급**(사실 주장이라기보다 위험 시나리오 설명이지만, 구분 규칙을 더 좁히지 않고 그대로 뒀다) |
| 10 | "임계값이 10% 움직이면" | 서술적 시나리오 수치 | **① 취급**(가정법 문장의 숫자 — 동일 이유) |

지명(내당4동·산격2동·만촌1동·고산2동·안심4동)에 박힌 숫자와 "기존 4축" 언급도 각각
`[가-힣]+\d+동`·`\d+축` 패턴을 추가해 제거했다.

**허용 목록은 "문구" 단위로 좁혔다** — 지시대로 833·56 같은 데이터 계산값은 절대 허용 목록에
없다. `submit_report.js`의 `STRUCTURAL_PHRASE_PATTERNS`(격자 크기·분석 대상 정의·축 번호·
등급 라벨·유형 수·캐시백 구간·정책 기준선·행정동 이름·축 개수 8종)는 전부 **이 시스템의 고정
구조/정책 상수가 나오는 특정 문구**만 지운다 — "121"처럼 그 뒤에 오는 실제 값은 안 건드린다.

**④(서식 차이) 정규화**: `matchesAsPercentOfSomeFact()` — markdown 의 퍼센트 표기(예: "4.5%")가
facts 의 원값 비율(예: `-0.0447`)의 절대값×100과 반올림 오차 0.05 이내로 같으면 매치로 본다.

**②(연도) 정규화**: `looksLikeDataYear()` — 이 시스템이 실제로 다루는 연도 범위(2018–2024)로
좁혔다. "연도처럼 생긴 4자리는 전부 제외" 식의 넓은 규칙이 아니다.

**⑤(분위수 라벨) 정규화**: `extractNumbers()`에 부정 후방탐색(`(?<![a-zA-Z])`)을 추가해 "p25"·
"p75"처럼 글자 바로 뒤에 붙은 숫자는 애초에 추출하지 않는다.

**①은 손대지 않았다** — 지시대로 목록만 보고한다. 9건 중 6건(121·84·11.7·6.7·12.4·9.8)은
"값은 썼지만 facts 로 안 남긴" 명확한 사례고, 3건(각 2격자·1~2개·10%)은 가정법·서술적 위험
설명에 가까워 경계가 더 모호하다 — 둘을 억지로 더 나누지 않고 전부 ①으로 보고한다.

**수정 후 같은 보고서로 재실행 → 9건**(`121, 2, 84, 1, 11.7, 6.7, 12.4, 9.8, 10`). 이
보고서를 `web/ai/fixtures/report.live-0918-execute.json`(신규)으로 고정하고,
`submit_plan_and_report.test.js`에 **정확히 이 9개가 남는지** 고정하는 회귀 테스트를 추가했다.

**FE 전달 경로 확인**: `artifact`(kind:"report") 이벤트와는 별개로, `type:"status"` 이벤트 하나로
간다 — `step: {id: "<submit_report 의 tool_use.id>_facts", label: "보고서 수치 대조",
state: "warn", detail: "근거 수치에 없는 숫자 N개"}`. FE 는 `state:"warn"` 을 `!` 아이콘
(`aria-label="주의"`, `.is-warn` 클래스)으로 그린다(`src/components/workspace/ChatPane.jsx`
확인). 문제없으면 이 이벤트 자체가 안 나간다(침묵).

**[2] message_delta 의무 규칙 — 실제로 빠져 있었다, 복원함**

확인 결과: `ROLE`의 문구는 "**처음 부르는 턴에서만** 한다... 도구를 조사용으로 부르는 중간
턴에는 말하지 않는다"였고, `OUTPUT_RULES`의 문구는 "제출 도구를 처음 부르는 턴에 **쓰는**
설명은 2~4문장이다"였다 — 둘 다 **"쓴다"를 전제로 한 제약(언제·얼마나)일 뿐, "반드시 쓴다"는
의무 자체가 없었다.** 2026-09-18 live execute 2차 시도에서 `message_delta` 0건이 나온 게
바로 이 빈틈 때문으로 보인다(모델이 규칙을 어긴 게 아니라, 애초에 지켜야 할 의무 자체가
프롬프트에 없었다).

`ROLE`의 해당 항목을 지시받은 문구로 고쳤다: **"제출 도구(plan: submit_plan, execute:
submit_report)를 처음 부르는 턴에는 도구 호출 전에 2~4문장 설명을 반드시 쓴다. 도구를
조사용으로 부르는 턴과, 제출이 거부돼 다시 제출하는 턴에는 쓰지 않는다."** — 여기에 execute
내용 지침도 함께 넣었다: "plan 에서는 질문을 어떻게 이해했고 무엇을 하려는지, execute 에서는
무엇을 만들었고 담당자가 어느 결과물부터 보면 되는지." `OUTPUT_RULES`에 있던 같은 취지의
"2~4문장"·"처음 부르는 턴" 재진술은 지웠다 — 정본을 `ROLE` 한 곳에만 남기고, `OUTPUT_RULES`
에는 숫자 표기 규칙(계산값 금지·정책 상수 허용)만 남겼다.

**execute 초기 user 메시지 충돌 확인**: `routes/execute.js`의 `"다음 승인된 계획을 실행하고
submit_report 로 마무리하세요..."` 문구를 다시 봤다 — **충돌하는 문구는 없다**(설명을
쓰지 말라거나 생략해도 된다는 암시가 없음). 다만 이 규칙을 적극적으로 **강화하는 문구도
없다** — system prompt 가 매 요청 캐시로 재사용되므로 원칙적으로는 문제없어야 하지만,
다음에 또 비슷한 문제가 생기면 이 user 메시지에 "먼저 2~4문장으로 설명하세요" 같은 중복
안전장치를 추가하는 걸 고려할 것(이번엔 손대지 않음 — 지시 범위가 "확인"이었다).

**[3] 전문**: execute 초기 user 메시지·submit_report 보고서 전문은 이 응답에 그대로 붙였다
(아래 채팅 참고, 세션 로그에 남는다).

npm run test:ai **100개** 통과(기존 99 + 신규 1: 픽스처 회귀 테스트). 라이브 호출 없음
(저장된 녹화·기존 fixture 만 사용).

### ㉔ [A] submit_plan 정의 안 된 필드 자동 제거 (FE 합의, 2026-09-19, 라이브 호출 없음)

FE 가 조건부로 동의한 대로 구현했다 — 이전(㉓ 이전 세션)에는 "AI_HANDOFF.md §5 실패=재제출
조항과 충돌"을 이유로 적용하지 않았던 것을 이번에 **조건을 엄격히 제한해** 뒤집었다.

- `web/ai/tools/submit_plan.js`: `submitPlan(input, { allowStrip })` — `allowStrip:true` 이고
  ajv 오류가 **전부** `additionalProperties` 일 때만, plan 의 복제본(`structuredClone`)에서 그
  경로만 지우고 재검증(구조 재검증 + 의미 검증 `checkSemantics`)한다. 재검증도 통과해야
  `{ok:true, plan, stripped}` 를 돌려준다 — 지운 뒤 의미 검증에서 걸리면(예: `fit` 값과
  `warnings_note` 가 같이 있는 경우) 스트립을 성공으로 보고하지 않고 지금처럼 거부한다. ajv 의
  전역 `removeAdditional` 은 안 쓴다 — additionalProperties 오류가 지목한 경로만 손으로 지운다.
  형 변환·기본값 채우기 없음. `allowStrip` 기본값은 `false` — **execute 가 FE 의 plan 을
  재검증할 때(`routes/execute.js` 의 `submitPlan({ plan })` 호출)는 옵션을 안 넘기므로 지금처럼
  그대로 거부한다.**
- `web/ai/tools/definitions.js` 의 `submit_plan` case: `submitPlan(input, { allowStrip: true })`
  로 호출. 스트립으로 통과한 경우(`ok && stripped.length > 0`)는 **`ctx.submitPlanAttempts` 를
  증가시키지 않는다** — 진짜 재제출(검증 실패 후 다시 제출)만 시도 횟수에 들어간다. 지운 내용은
  `ctx.strippedFields` 에 쌓고 **서버 콘솔에만** 로그한다 — `executeTool` 이 반환하는
  `content`/`detail`(SSE 로 나가는 값)에는 지운 필드 이름·값을 절대 안 넣는다. `terminate` 의
  `payload.plan` 은 `input.plan` 이 아니라 스트립된 `cleanedPlan` 을 쓴다 — 안 그러면 지운
  필드가 `plan` 이벤트·이후 execute 재검증에 되살아난다.
- `web/ai/routes/_shared.js` 의 `saveRecording()`: `strippedFields` 인자를 받아 **최상위**
  `stripped_fields: [{path, value}]` 로 저장한다(기존 `diagnostics.extra_field_sightings`—거부된
  필드용—와는 다른 키). `web/ai/routes/plan.js` 가 `ctx.strippedFields` 를 넘긴다.
- `web/ai/routes/plan.js` 에 `execute.js` 와 같은 테스트 전용 `{ createClient }` 4번째 인자를
  추가했다(기존엔 execute 만 있었다) — 운영 경로(`vitePlugin.js`)는 이 인자를 안 넘기므로 동작은
  그대로다. §7 [B] 종료 이벤트 테스트에도 이 주입점이 필요해서 같이 처리했다.
- 도구 설명(`submit_plan.description`) 갱신: "정의에 없는 필드만 있으면 서버가 조용히 지우고
  통과시키지만, 다른 오류가 하나라도 섞이면 거부"로 정정하고, "설명을 더 쓰고 싶으면 필드를
  지어내지 말고 `reason`/`warnings[].text`/`substitute.caveat` 에 쓴다"를 명시했다.
- `docs/AI_HANDOFF.md`: §5 에 이 예외 문단 추가(조건·재제출 미포함·로그 위치·execute 미적용을
  전부 명시), §7 예외 설명에 짧게 상호참조 추가, §11 에 `stripped_fields` 키 설명 추가, §10.4·
  §14 의 "plan 240초"를 실제 값 **360초**로 정정(코드는 이미 360초였다 — 문서만 안 고쳐져 있었다).

**테스트**(`web/ai/tests/submit_plan_strip.test.js`, 신규): `submit_plan.js` 단위로
allowStrip true/false 각 분기(스트립 성공·다른 오류 혼입 시 거부·스트립 후 의미 검증 실패 시
거부) 4개, `definitions.js` 의 `executeTool` 디스패치로 시도 횟수 미포함·`ctx.strippedFields`
채움·SSE 로 나가는 content/detail 에 값이 안 새는지 2개, `routes/plan.js` 를 스크립트 스텁으로
실제로 돌려 SSE `plan` 이벤트에 지워진 필드가 없고 지운 값이 이벤트 전체 어디에도 없는지 1개,
`saveRecording()` 이 실제로 파일에 최상위 `stripped_fields` 를 쓰는지(그리고 `.events` 는 그대로
SSE 재생용으로 남는지) 1개 — 총 8개 추가. 기존 `submit_plan_and_report.test.js` 의 §7 A-1 재현
테스트 묶음은 "적용 안 함" 이었던 옛 결정을 설명하던 주석만 최신화했다(동작 자체는 안 바뀜 —
`allowStrip` 기본값이 `false` 라 기존 테스트가 그대로 통과한다).

`npm run test:ai` **108개** 통과(기존 100 + 신규 8). 라이브 호출 없음.

### ㉕ [B] 종료 이벤트 보장 — 감사 결과: 이미 지켜지고 있었다, 테스트로 고정만 함 (2026-09-19, 라이브 호출 없음)

`routes/plan.js`·`routes/execute.js`·`agent/loop.js`·`agent/sse.js` 를 모든 종료 경로 기준으로
다시 읽었다 — **소스 코드 수정은 없었다.** 두 라우트 모두 이미 `try/catch` + `switch(outcome.
stopReason)` 로 모든 갈래를 덮고 있었고, `isClientDisconnected()` 인 경우에만 이벤트 없이
`end()` 하는 게 의도된 예외였다(§7[C] 세션에서 이미 이렇게 짜여 있었다). 이번 지시는 "지켜지고
있는지 fake client 로 검증"이었으므로, 코드가 아니라 **테스트가 없었던 게 진짜 공백**이었다.

- `routes/plan.js`·`routes/execute.js`: `PLAN_TIME_LIMIT_MS`·`EXECUTE_TIME_LIMIT_MS` 를
  `export` 했다(테스트가 실제 상한 값을 가져다 쓰게 하기 위해서 — 값을 테스트에 하드코딩하면
  나중에 상한을 바꿔도 테스트가 안 따라가 거짓으로 통과할 수 있다).
- `routes/plan.js`: `execute.js` 와 같은 테스트 전용 `{ createClient }` 4번째 인자를 추가했다
  (기존엔 execute 만 있었다 — ㉔ [A] 커밋에서 먼저 처리). 운영 경로(`vitePlugin.js`)는 이 인자를
  안 넘기므로 동작은 그대로다.

**새 테스트**(`web/ai/tests/routes_termination.test.js`, 17개) — plan·execute 양쪽에 대해:
- 모델 호출 전 검증 거부(§10.4 차단·plan 재검증 실패 등)는 기존 `routes_execute.test.js` 가
  이미 덮고 있어 재작성하지 않았다.
- `end_turn_without_tool` → `error(validation)` (plan·execute 각 1)
- `stop_reason=max_tokens` 절단 → `error(upstream)` (plan·execute 각 1, loop.js 의 디스패치 전
  차단이 실제로 라우트까지 error 로 이어지는지)
- `stop_reason=refusal` → `error(refusal)` (plan·execute 각 1)
- 클라이언트가 먼저 끊으면(res.simulateClientDisconnect()) **run_completed·error 어느 것도 안
  나가는지**(보낼 대상이 없다는 예외 자체를 확인, plan·execute 각 1) — 영원히 resolve 안 되는
  스텁 클라이언트로 "모델 응답 대기 중 끊김"을 흉내냈다.
- submit_plan 3회 연속 실패(재제출 한도 초과) → `error(validation)`, 정확히 3회만 호출됨(plan)
- 도구가 동기 `throw` 를 던져도(loop.js 가 잡아 `is_error:true` tool_result 로 모델에 되돌림)
  다음 턴에 정상 제출하면 **run_completed 로 끝나는지**(plan: `aggregate_grids` 의 잘못된
  `group_by` 필드, execute: `build_map` 의 존재하지 않는 `axis_id` — 둘 다 실제 도구 코드의
  기존 동기 throw 를 그대로 씀)
- **시간 상한 초과** — `node:test` 의 `t.mock.timers`(`apis:['setTimeout']`)로 가짜 시계를 쓰고,
  signal abort 만 respect 하는(영원히 resolve 안 되는) 스텁 클라이언트로 "모델 응답 대기 중"을
  흉내낸 뒤 시계를 `PLAN_TIME_LIMIT_MS`/`EXECUTE_TIME_LIMIT_MS` 만큼 미는 방식 — 실제로 6분/10분
  기다리지 않고도 진짜 `setTimeout` 콜백이 발화하는 것까지 검증한다.
- 정상 종료 대조군(plan: `plan`→`run_completed` 순서, execute: `run_completed`)
- **15초 ping** — `createSseEmitter` 를 직접(라우트를 거치지 않고) `t.mock.timers`(`apis:
  ['setInterval']`)로 단위 테스트: 15초 전엔 없고, 15초마다 정확히 `: ping\n\n` 이 추가되며,
  `end()` 이후엔 멈추는지.

`npm run test:ai` **125개** 통과(기존 108 + 신규 17). 라이브 호출 없음.

### ㉖ [C] execute 입력 검증·artifact 연결 — 녹화 감사 후 2건 수정 (2026-09-19, 라이브 호출 없음)

지시받은 5개 조건을 지난 execute 녹화(`web/ai/recordings/execute-2026-09-18T12-16-24-314Z.json`)
에서 먼저 직접 조회해 확인했다:

| 조건 | 녹화에서 확인 | 판정 |
|---|---|---|
| axis artifact 의 `save.asset_id` = `plan.new_assets[].id`(고정값, tool_use id 아님) | `aux_biz_growth`/`aux_emp_growth` 둘 다 `save.asset_id === spec.id === new_assets[].id`. tool_use id(`toolu_01...` 형태)와는 전혀 다른 값 | ✅ 이미 지켜짐 |
| map(type:"axis") 의 `layer.axis_id` = 대응 axis artifact 의 `spec.id` | 녹화의 유일한 map artifact 는 `type:"builtin"`(rate 레이어) — **이 조건 자체가 실측되지 않음** | 실측 없음 — 코드로 확인(아래) |
| map 의 `layer.format` = axis 의 `format` | 위와 같은 이유로 실측 없음 | 실측 없음 — 코드로 확인 |
| percent 값은 ×100 안 된 분수 그대로 | `aux_biz_growth` p50=-0.0447, `aux_emp_growth` p50=-0.0234 — 원값 비율 그대로(퍼센트 문자열 아님) | ✅ 이미 지켜짐 |
| `plan.in_scope===false` 면 실행 거부 | 녹화의 `plan.in_scope` 는 `true` — 이 조건 자체가 실측되지 않음, 그리고 **코드에 아예 없었다** | ❌ 미구현 확인 |

실측되지 않은 두 항목은 코드를 직접 읽어 확인했다 — **하나는 버그를 찾았다**:

- `layer.axis_id` = axis `spec.id` 일치는 **구조적으로 보장된다**(버그 아님) — `build_map.js` 가
  `ctx.axisValues.get(layer.axis_id)` 로 찾는데, 그 Map 은 `compute_axis` 가
  `ctx.axisValues.set(input.id, ...)` 로 채운 것이다(`input.id` 가 곧 axis artifact 의
  `spec.id`) — 다른 축을 가리키면 애초에 `axisEntry` 가 없어 `build_map` 이 throw 한다. 일치하지
  않는 경우 자체가 존재할 수 없다.
- **`layer.format` 은 실제로 버그였다.** `definitions.js` 의 `compute_axis` case 가
  `ctx.axisValues.set(input.id, { values: out.artifact.values })` 로 **`format` 을 안 채웠다** —
  `build_map.js` 는 `axisEntry.format` 을 읽는데 항상 `undefined` 였다. axis artifact 자체의
  `format` 필드는 별도로(같은 케이스 안, `if (ctx.emit)` 블록에서) 맞게 계산되고 있었어서
  겉으론 안 드러났다 — `type:"axis"` 인 map 을 실제로 만들 때만 터지는 잠재 버그였다. **수정**:
  `format` 계산을 `ctx.emit` 분기 밖으로 꺼내 `ctx.axisValues.set()` 에도 같이 저장하게 했다
  (`web/ai/tools/definitions.js`).
- `plan.in_scope===false` 검증은 **정말 없었다** — `routes/execute.js` 에 `submitPlan({plan})`
  재검증 직후(모델 호출 전) 추가했다. `in_scope` 는 스키마상 boolean 이면 뭐든 유효해서
  `submitPlan()` 은 이 값 자체로는 안 걸린다(§9 "전부 범위 밖이면 false"는 의미 규칙이지 스키마
  제약이 아니다).

**테스트**(`web/ai/tests/execute_axis_map_link.test.js`, 신규 5개): compute_axis(ratio/
difference) → build_map(axis) 연쇄로 `layer.format`·`layer.axis_id` 가 axis artifact 와
일치하는지, percent 축 값이 `[0,1]` 범위(×100 안 됨)인지, `in_scope:false` plan 이 모델 호출
전에(스트림 자체가 안 불림) `error(validation)` 로 거부되는지, `in_scope:true` 면 이 검사로는
안 막히는지.

`npm run test:ai` **130개** 통과(기존 125 + 신규 5). 라이브 호출 없음(저장된 녹화 조회 + 순수
함수/스크립트 스텁 테스트만 사용).

### ㉗ [D] compute_axis format 판정 규칙 — 기계적 규칙 + 기존 4축·신규 2축 분류표 (2026-09-19, 라이브 호출 없음)

**규칙**(지시대로 구현, `web/ai/tools/axis_format.js`):
- `growth_rate` → 항상 `percent`.
- `difference` → 항상 `number`.
- `ratio` → `a.fields`·`b.fields` 각 그룹의 `data_catalog.json` `unit` 이 **그룹 안에서 전부 같아야**
  판정 가능. 그 전제가 서면 두 그룹의 unit 문자열이 같으면 `percent`, 다르면 `number`.
- 단위 비교는 **문자열 완전일치**다(정규화 안 함) — "원/㎡"와 "원 (KRW)"처럼 의미상 가까워도
  다른 문자열이면 다른 단위로 본다. 잘못 합치는 위험이 반대보다 크다고 판단했다.
- 필드가 카탈로그에 없거나 한 그룹 안에서 단위가 갈리면 **판정하지 않는다** — `format` 필드
  자체를 axis artifact 에서 빼고(`artifact.schema.json` 에서 원래 선택 필드), `compute_axis`
  결과를 `state:"warn"`, `detail` 에 "format 판정 불가(사유)"를 남긴다. 추정해서 채우지 않는다
  (CLAUDE.md 절대 원칙 3).

**단위 정보가 없거나 애매한 필드**(그대로 목록으로 보고, 임의로 안 채움):
- `store_cnt_food` — `axis2_value`(개·폐업 흐름)의 실제 분모지만 **data_catalog.json 에 이
  필드 자체가 없다**(axis2_value 항목이 이미 이렇게 명시: "typology/metrics/allocation.json
  어디에도 없는 필드, 마스터 파이프라인 내부 계산용"). 이 축을 `compute_axis` 의 표준 op 로
  재현하려 해도 분모 단위를 알 수 없다.
- 카탈로그의 25개 필드는 unit 이 범주/불리언/문자열/정수코드(`– (문자열)`·`bool`·`– (범주...)`·
  `– (정수...)`)라 애초에 비율의 분자·분모로 쓸 수 있는 "수량"이 아니다: `grid_cd`, `in_daegu`,
  `analysis_target`, `adm_dong`, `axis1_value`, `axis2_value`, `axis2_undefined_reason`,
  `axis3_value`, `axis1_class`, `axis3_class`, `axis4_class`, `type_id`, `type_label`, `tier`,
  `rate_c`(단위는 있지만 "decimal fraction(0/0.03/0.05만 허용)"이라 비교 대상 수량이 아니다).
  누군가 이런 필드를 `a.fields`/`b.fields` 에 넣으면 unit 자체는 있어도(예: `axis1_class` 는
  범주 문자열) 두 그룹이 우연히 같은 표기로 "일치"해 버릴 수 있다 — 이 규칙은 수치형 필드에만
  쓰는 게 안전하다는 걸 여기 남겨둔다(코드로 막지는 않았다 — compute_axis 자체가 애초에 숫자
  합산이라 범주형 필드를 넣으면 합산 단계에서 NaN 류로 이미 깨진다).
- **문자열 완전일치의 알려진 사각지대**: `store_cnt`(unit `"개"`)와 `pay_weight`(unit
  `"개 (점포 수)"`)는 같은 "점포 수" 의미인데 문자열이 달라 새 규칙에서는 "다른 단위"로
  판정된다. 의도한 보수적 동작이다(§ 위 "잘못 합치는 위험" 참고) — 하지만 실제로 이 둘을 같이
  쓸 일이 생기면 사람이 다시 봐야 한다는 뜻으로 기록해 둔다.

**분류표** — 기존 4축(builtin, `compute_axis` 를 거치지 않음 — 이 축들의 format 자체는 이번
변경으로 코드가 바뀌지 않는다, 아래는 "새 규칙을 그대로 적용했다면" 이라는 가정의 결과)과
지난 execute 녹화(`execute-2026-09-18T12-16-24-314Z.json`)의 신규 축 2개:

| 축 | 공식 | 새 규칙 판정 | 실제값 범위(analysis_target, min · median · max) |
|---|---|---|---|
| axis1(수요 구조) | `emp_2024`[명] / `pop_2024`[명] | ratio, 단위 일치(명=명) → **percent** | 0.0219 · 0.3613 · 233.2 |
| axis2(개·폐업 흐름) | (`permit_open_3y`[개] − `permit_closed_3y`[개]) / `store_cnt_food`[❓] | **판정 불가** — 분모 단위 미상(위 목록) + 분자가 두 필드의 차라 `ratio`/`difference`/`growth_rate` 표준 op 어디에도 정확히 안 맞음 | -1.2857 · -0.0714 · 2.0 |
| axis3(경쟁 압력) | `store_cnt`[개] / (`pop_2024`[명] + `emp_2024`[명]) | ratio, 분자(개) ≠ 분모(명) → **number** | 0.00415 · 0.03298 · 0.3171 |
| axis4(고정비 부담) | 격자 내 공시지가 필지 중앙값(원/㎡, 단일 필드) | `ratio`/`difference`/`growth_rate` 대상 아님(두 필드 조합이 아니라 한 필드의 통계량) | 6,070 · 1,055,000 · 7,109,000 |
| `aux_biz_growth`(신규) | `biz_2024`[개] / `biz_2020`[개], op=`growth_rate` | growth_rate → **percent**(무조건, 단위 비교 자체를 안 함) | -0.6115 · -0.0447 · 57.667 |
| `aux_emp_growth`(신규) | `emp_2024`[명] / `emp_2020`[명], op=`growth_rate` | growth_rate → **percent**(무조건) | -0.8567 · -0.0234 · 38.0 |

**주목할 점**: axis3 은 카탈로그의 `axis3_value` 항목 자체엔 `unit: "비율"`이라고 적혀 있지만
(그 필드가 이미 계산된 값이라는 뜻으로 쓴 느슨한 표현), 새 규칙을 **분자·분모 원시 필드**에
기계적으로 적용하면 `개 ≠ 명`이라 `number` 가 나온다 — "점포 수 ÷ 활동인구"는 밀도이지
퍼센트로 읽을 성질이 아니라는 뜻에서 오히려 새 규칙 쪽이 더 맞다. axis3 은 builtin(FE 가 이미
고정된 방식으로 그림)이라 이 발견이 코드 동작을 바꾸지는 않는다 — 그대로 보고만 한다.
`aux_biz_growth`/`aux_emp_growth` 는 둘 다 이미 `percent` 로 나가고 있었으므로(현재 규칙도
"difference 아니면 percent") 새 규칙으로 바뀌어도 결과가 같다 — 이번 세션의 라이브 녹화 결과
자체는 영향받지 않는다.

**코드**: `web/ai/tools/axis_format.js`(신규) — `determineAxisFormat(spec, catalog)`.
`web/ai/tools/definitions.js` 의 `compute_axis` case 가 이 함수로 교체됐고, `ctx.axisValues` 에도
같은 `format` 을 저장한다(§7 [C] 에서 고친 자리와 같은 곳). `web/ai/tools/get_field_catalog.js`
의 `loadCatalog()` 를 `export` 해서 재사용한다(카탈로그를 두 번 안 읽음).

**테스트**(`web/ai/tests/axis_format.test.js`, 신규 7개): growth_rate/difference 무조건 규칙,
ratio 단위 일치/불일치(Axis 1·Axis 3 패턴 그대로 재현), 그룹 내 단위 갈림·카탈로그에 없는
필드일 때 판정 안 하는지, `definitions.js` 통합으로 판정 불가 시 artifact 에 `format` 키
자체가 없고 `state:warn`·`ctx.axisValues` 에도 `format` 이 없는지.

`npm run test:ai` **137개** 통과(기존 130 + 신규 7). 라이브 호출 없음.

### ㉘ [E] formula_display 서버 생성 (FE 합의, 2026-09-19, 라이브 호출 없음)

**필드 → 한글 이름 사전 위치**: `web/ai/knowledge/data_catalog.json` 의 `fields.<필드명>.label`
(51개 필드 전부에 붙였다, `file`·`meaning` 사이에 넣었다). **애매해서 못 붙인 필드는 없었다** —
51개 전부 기존 `meaning` 문구가 이미 충분히 구체적이어서, 그 문구를 그대로 좁힌 이름을 붙일 수
있었다(예: `pay_weight` → "가맹 가능 점포 수", 필드의 `meaning` 괄호 안 정의를 그대로 씀).
`store_cnt`(라벨 "점포 수")와 `pay_weight`(라벨엔 없지만 unit이 "개 (점포 수)")처럼 뜻은
겹쳐도 unit 문자열이 갈리는 쌍이 있다는 건 §7[D] 항목에 이미 적었다.

**생성 규칙**(`web/ai/tools/axis_formula.js`):
- `EXISTING_AXIS_FORMULAS = {axis1, axis2, axis3, axis4}` — 서버에 고정 문자열로 둔다.
  `meta.axis_definitions`(필드명 식, 예: `"store_cnt / (pop_2024 + emp_2024)"`)를 그대로 쓰지
  않는다 — 지시대로 한글 문장으로 새로 썼다.
- `generateAxisFormula(spec, catalog)` — 새 축(`status:"new"`)은 `AxisSpec` 의 `op`·`a.fields`·
  `b.fields` 에서 생성한다: `ratio` → `"분자 ÷ 분모"`, `difference` → `"분자 − 분모"`,
  `growth_rate` → `"(분자 − 분모) ÷ 분모 (증가율)"`(compute_axis.js 의 실제 계산 정의와 표현을
  맞췄다 — growth_rate 는 `(a−b)/b`). 필드가 여러 개면 `(라벨1 + 라벨2)` 로 묶는다. 카탈로그에
  없는 필드명이 오면(모델이 존재하지 않는 필드를 썼을 가능성) 라벨 대신 필드명 원문을 그대로
  쓴다 — 표시 문구만의 문제라 계산 자체는 막지 않는다.
- `resolveFormulaDisplay(axisPlanEntry, catalog)` — `status` 로 위 둘 중 하나를 고른다. `new` 인데
  `spec` 이 없거나 `existing` 인데 id 가 axis1~4 가 아니면 예외를 던진다(구조적으로 있을 수 없는
  입력 — 서버 콘솔로 안 새고 `submit_plan.js` 가 잡아 검증 오류로 재제출시킨다).

**어디서 덮어쓰는지**: `submit_plan.js` 에 `injectFormulaDisplay(plan)` 를 추가했다 — **ajv 구조
검증보다 먼저** plan 의 복제본에서 `axes[]` 전부를 `resolveFormulaDisplay` 로 다시 계산해
채운다. **submit_plan 도구 호출뿐 아니라 execute 의 plan 재검증(`routes/execute.js` 의
`submitPlan({plan})`)에도 똑같이 적용된다** — execute 는 이제 FE 가 보낸 원본 `plan` 이 아니라
이 재검증이 돌려준(재계산된) `plan` 을 `ctx.plan`·모델에게 보내는 user 메시지·`ctx.artifacts`
조립에 전부 쓴다. `compute_axis` case(`definitions.js`)도 `ctx.plan.axes[]` 에 있는 값을 그냥
믿지 않고 **같은 `resolveFormulaDisplay` 를 다시 부른다** — plan 조립과 artifact 조립이 문자
그대로 같은 함수를 거치므로 "계획서와 결과물이 다른 문구"가 구조적으로 불가능하다(아래 테스트가
이 둘이 실제로 같은 문자열인지 직접 대조한다).

**모델 입력 스키마에서 뺐다**(지시한 "계약상 가능하면"): `definitions.js` 의 `AXIS_PLAN_SCHEMA`
에서 `formula_display` 를 `required`·`properties` 양쪽에서 제거했다 — 모델이 이 필드를 안 써도
된다(출력 토큰 절약). `plan.schema.json`(FE 가 받는 최종 Plan 모양, §5)은 그대로 required 로
남긴다 — 서버 주입이 그 검증보다 먼저 실행되므로 FE 쪽 계약은 안 바뀐다. 두 스키마를 항목별로
자동 대조하는 기존 테스트(`submit_plan_and_report.test.js`)에 이 한 줄만 "의도된 차이"로 허용하는
목록을 추가했다 — 그 밖의 어떤 불일치든 여전히 잡는다. 모델이 그래도 `formula_display` 를 써서
보내면 `additionalProperties` 위반이 되는데, 다른 위반이 안 섞였으면 §7 A-1 의 자동 스트립
경로로 조용히 지워진다(거부되지 않는다) — 두 이번 세션 작업이 우연히 잘 맞물린다.

**생성 예시 3개**:
| 축 | 종류 | 결과 |
|---|---|---|
| axis1(기존) | 고정 문자열 | `수요 구조 = 2024년 종사자 수 ÷ 2024년 인구` |
| `aux_biz_growth`(신규, 지난 녹화) — `op:growth_rate, a:[biz_2024], b:[biz_2020]` | 생성 | `(2024년 사업체 수 − 2020년 사업체 수) ÷ 2020년 사업체 수 (증가율)` |
| `aux_emp_growth`(신규, 지난 녹화) — `op:growth_rate, a:[emp_2024], b:[emp_2020]` | 생성 | `(2024년 종사자 수 − 2020년 종사자 수) ÷ 2020년 종사자 수 (증가율)` |

**`saved_assets` 재사용 판정 확인**: 요청대로 코드를 찾아봤다 — **이 판정을 하는 서버 코드
자체가 없다.** 재사용 여부는 전부 모델 판단이고(§9 "정의가 요청과 같을 때만 재사용"), 서버는
`definition.spec` 이든 `formula_display` 든 아무것도 비교하지 않는다. 그러니 "`formula_display`
문자열이 아니라 `definition.spec` 을 비교하는지"에 대한 답은 "**둘 다 비교 안 함**"이다.
**부수적으로 발견한 것** (지시 범위 밖이라 고치지 않고 보고만 한다): `get_data_inventory.js`
의 `scope:"generated"` 결과가 `savedAssets` 항목을 `{id, kind, name, description,
source:"saved_by_user"}` 로만 내보내고 **`definition` 필드 자체를 빼고 있다**(§9 의 `saved_assets`
계약은 `{id, kind, name, description, definition}` 이다, `docs/AI_HANDOFF.md` §4.1). 즉 모델이
"정의가 같은지" 판단하려 해도 지금은 **비교할 대상 자체를 볼 방법이 없다** — 이름·설명만 보고
판단해야 하는 상태다. [E] 지시 범위(formula_display)는 아니라 고치지 않았다 — FE 확인 필요
(`definition` 을 그대로 노출할지, 토큰을 아끼려면 요약만 줄지는 판단이 필요해 보인다).

**테스트**(`web/ai/tests/axis_formula.test.js`, 신규 11개): `generateAxisFormula` 의 ratio·
difference·growth_rate·다중 필드 묶음·카탈로그에 없는 필드 폴백, `resolveFormulaDisplay` 의
existing/new 분기와 예외 케이스(알 수 없는 기존 축 id, new인데 spec 없음), `submit_plan.js` 가
모델이 쓴 값을 실제로 덮어쓰는지(existing·new 각 1), **plan 의 formula_display 와 execute
artifact 의 formula_display 가 문자 그대로 같은 값인지**(같은 함수 사용의 직접 증거). 기존
테스트 중 `formula_display` 를 모델이 준 값 그대로 신뢰하던 기대값들(예:
`emp_2024/(pop_2024+emp_2024)`)은 새 동작(서버 생성 한글 문자열)에 맞게 갱신했고,
`submitPlan()` 의 반환 형태가 성공 시 항상 `{ok:true, plan}` 이 되도록 바뀐 것에 맞춰
`{ok:true}` 와의 strict deepEqual 단언들도 갱신했다.

`npm run test:ai` **148개** 통과(기존 137 + 신규 11). 라이브 호출 없음.

### ㉙ [D-2] format 을 비우지 않고 항상 확정값으로 (FE 피드백 반영, 2026-09-20, 라이브 호출 없음)

FE 확인: `format` 이 없으면 화면 범례가 소수(0.35 등)로 나온다 — §7[D]에서 "판정 불가면 비운다"로
짠 게 실제로는 문제였다. 두 가지로 고쳤다.

- **기존 축(axis1~4)은 판정 로직을 아예 안 탄다.** `axis_formula.js` 의
  `EXISTING_AXIS_FORMULAS`(formula_display 고정값)와 같은 자리에 `axis_format.js` 의
  `EXISTING_AXIS_FORMATS = { axis1: 'percent', axis2: 'percent', axis3: 'number', axis4: 'number' }`
  를 추가했다. `resolveAxisFormat(axisPlanEntry, spec, catalog, onFallback)` 이 새로 생겨,
  `axisPlanEntry.status === 'existing'` 이면 이 고정값을 즉시 돌려주고 `determineAxisFormat`(단위
  비교)은 아예 호출하지 않는다 — `compute_axis` 를 axis1~4 id 로 부르면서 op 를 이상하게 줘도
  (테스트로 확인: `op:"difference"` 로 axis1 을 불러도) 고정값 `percent` 가 그대로 나온다.
- **새 축은 단위 비교가 안 되면 `number` 로 대체한다.** `determineAxisFormat` 이 `null` 을
  돌려주면(단위 정보 부족·그룹 내 단위 갈림) `resolveAxisFormat` 이 `onFallback(reason)` 콜백을
  부르고 `'number'` 를 반환한다 — `definitions.js` 의 `compute_axis` case 는 이 콜백에서
  `console.warn` 만 찍는다. SSE 로 나가는 `detail`/`state` 에는 이 사실을 전혀 안 보인다(값
  자체는 유효한 `number` 라 "문제 있음"으로 보일 경고를 사용자에게 낼 이유가 없다는 판단) —
  이전엔 `state:'warn'`+`detail`에 "format 판정 불가"가 섞여 나갔는데 이번에 뺐다.
- `ctx.axisValues` 에도 항상 값 있는 `format` 이 저장되므로, `build_map` 의 axis 레이어
  `layer.format` 도 항상 채워진다(§7[C]에서 고친 연결이 이번에도 그대로 유지됨 — 값이 없어서가
  아니라 이제 애초에 없는 경우 자체가 없다).

**분류표 재정리**(한국어, 지시한 열 순서: 축 / 식 / 판정 format / 근거 / 실제 값 범위) —
기존 4축 + 지난 execute 녹화(`execute-2026-09-18T12-16-24-314Z.json`)의 신규 축 2개, 실제 값
범위는 `analysis_target`(833격자) 기준 최소·중앙·최대:

| 축 | 식 | 판정 format | 근거 | 실제 값 범위(최소 · 중앙 · 최대) |
|---|---|---|---|---|
| axis1(수요 구조) | 종사자 수 ÷ 거주인구 (`emp_2024/pop_2024`) | **percent**(서버 고정값) | axis1~4는 단위 비교 로직을 안 타고 고정값을 쓴다. 참고로 단위 비교를 적용해도 명÷명이라 원래도 percent였다 | 0.0219 · 0.3613 · **233.2** |
| axis2(개·폐업 흐름) | (최근 3년 개업−폐업) ÷ 최근 3년 음식점포 수 | **percent**(서버 고정값) | 동일(고정값) | -1.2857 · -0.0714 · 2.0 |
| axis3(경쟁 압력) | 점포 수 ÷ (거주인구+종사자수) | **number**(서버 고정값) | 개(점포)÷명(인구) 밀도라 원래도 number — §7[D] 분류표 결론과 동일 | 0.00415 · 0.03298 · 0.3171 |
| axis4(고정비 부담) | 격자 내 공시지가 필지 중앙값(원/㎡) | **number**(서버 고정값) | 금액/면적 단위라 원래도 number | 6,070 · 1,055,000 · 7,109,000 |
| `aux_biz_growth`(신규) | (2024년 사업체 수−2020년 사업체 수)÷2020년 사업체 수 | **percent**(규칙: growth_rate=항상 percent) | 단위 비교 없이 op 만으로 정해짐 | -0.6115 · -0.0447 · 57.667 |
| `aux_emp_growth`(신규) | (2024년 종사자 수−2020년 종사자 수)÷2020년 종사자 수 | **percent**(규칙: growth_rate=항상 percent) | 동일 | -0.8567 · -0.0234 · 38.0 |

**⚠️ axis1 특이사항(지시대로 따로 확인)**: 최댓값 233.2 는 중앙값 0.3613 의 **약 645배**다.
`data_catalog.json` 의 `axis1_value` 항목이 이미 이 문제를 문서화하고 있다 — "`pop_2024` ≤
50인 격자(56개, 6.7%)에서 SGIS 마스킹 하한 영향으로 값이 노이즈에 지배된다(왜도 7.70)". 즉
거주인구가 극히 적은(마스킹 대상) 격자에서 종사자 수가 정상 범위여도 나누는 값(분모)이 작아
비율이 폭발한다 — 진짜 "종사자가 거주인구의 200배"인 상권이 있다는 뜻이 아니라 분모 쪽 SGIS
소규모값 마스킹(CLAUDE.md 절대 원칙 — 격자 통계 0/마스킹 주의)의 산물일 가능성이 크다. **이
축을 `percent` 로 표시하면 233.2 는 23,320%** 로 나온다 — 화면에서 이런 극단값을 실제로 어떻게
보여줄지(자르기·로그 스케일·상한 클리핑 등)는 FE 판단이 필요해 보여 §8 에 질문으로 남긴다(코드는
안 건드렸다 — 고정값 `percent` 자체는 지시대로 유지).

**테스트**(`web/ai/tests/axis_format.test.js`, 갱신 1 + 신규 2): 기존 "판정 불가 시 format 필드
자체가 없어야 한다"던 테스트를 "number 로 대체되고 SSE detail 에 관련 문구가 없어야 한다"로
갱신, `resolveAxisFormat` 이 existing 4축에 고정값을 돌려주는지(단위가 안 맞는 spec 을 줘도),
`compute_axis` 실행에서 `axisPlan.status:"existing"` 이면 op 를 뭘 줘도 고정값을 쓰는지.

`npm run test:ai` **150개** 통과(기존 148 + 갱신 1 + 신규 2). 라이브 호출 없음.

### ㉚ [E-2] saved_assets 재사용 가능하게 — definition 노출 (2026-09-20, 라이브 호출 없음)

§7㉘([E])에서 발견한 문제를 고쳤다: `get_data_inventory(scope:"generated")` 가 `saved_assets`
항목의 `definition` 을 빼고 `{id, kind, name, description, source}` 만 돌려주고 있었다 —
모델이 "정의가 같을 때만 재사용"을 판단하려 해도 비교할 대상 자체가 없었다.

- `web/ai/tools/get_data_inventory.js`: `savedAssets.map()` 에 `a.definition` 을 그대로
  전달하는 스프레드를 추가했다(`a.definition !== undefined` 일 때만 — FE 가 아직 안 보내는
  구버전이면 필드 자체를 생략, `null` 로 안 채운다). 서버는 이 값을 검증·가공하지 않고 FE 가
  보낸 그대로 통과시킬 뿐이다 — 그 축이 실제로 이 정의대로 계산됐는지는 여전히 "AI 생성·검증
  전" caution 으로 표시한다(안 바뀜).
- `web/ai/agent/systemPrompt.js` 의 "자료를 찾는 순서" — "정의가 요청과 같을 때만 재사용"이라는
  문구가 정확히 뭘 비교하라는 건지 불명확했다. **"definition.spec(AxisSpec: op·a.fields·
  b.fields·population) 을 지금 만들려는 축과 직접 비교한다 — 이름·설명이 비슷해 보여도 spec 이
  하나라도 다르면 새로 계산한다"** 로 구체화했다. 이 문구는 `systemPrompt.js` 안에 한 곳만
  있었다(중복 없음) — 그 한 곳을 정본으로 보강했다. `docs/AI_HANDOFF.md` §4.1·§9 의 같은 취지
  문구는 문서(계약)라 별개로 두되, 내용 자체는 이미 어긋나지 않는다.

**테스트**: `catalog_and_inventory.test.js` 에 `get_data_inventory` 단위 테스트 2개(definition
그대로 통과·definition 없으면 필드 자체가 없음) 추가. 신규
`web/ai/tests/saved_assets_reuse.test.js`(3개) — `handlePlan()` 전체를 스크립트 스텁으로 돌려
(1) `get_data_inventory` 의 실제 tool_result 에 저장된 축의 `definition.spec` 이 실려 있는지,
(2) **시나리오 A(재사용)**: 모델(스크립트)이 저장된 것과 완전히 같은 `spec` 으로 `submit_plan`
을 제출하면 정상 통과하고 `plan.axes[0].spec` 이 저장된 `definition.spec` 과 정확히 같은지,
(3) **시나리오 B(신규 계산)**: 모델이 `compute_axis` 로 다른 `spec`(예: `population` 은 같지만
`op`·`b.fields` 가 다름)을 미리보기 계산한 뒤 그 다른 `spec` 으로 제출해도 정상 통과하고,
`plan.axes[0].spec` 이 저장된 것과 다른지. 재사용 여부 자체는 모델 판단이라 서버가 강제하지
않지만, "비교할 정보가 실제로 전달되고 두 경로 모두 파이프라인이 깨지지 않는다"는 것을 고정한다.

`npm run test:ai` **155개** 통과(기존 150 + 신규 5). 라이브 호출 없음.

### ㉛ [E-3] 보고 — data_catalog.json 필드 한글 이름 51개 표 (2026-09-20, 수정 없음)

지시대로 코드·문서 수정은 없고 보고만 한다. **애매해서 이름을 못 붙인 필드는 없었다**(§7㉘에
이미 적은 것과 동일한 결론 — 51개 전부 기존 `meaning` 문구가 충분히 구체적이었다).

| 필드명 | 한글 이름 | 단위 |
|---|---|---|
| `grid_cd` | 격자 코드 | – (문자열) |
| `in_daegu` | 대구 내부 여부 | bool |
| `analysis_target` | 분석 대상 여부 | bool |
| `adm_dong` | 행정동명 | – (문자열) |
| `axis1_value` | 수요 구조 | 비율 |
| `axis2_value` | 개·폐업 흐름 | 비율 |
| `axis2_undefined_reason` | 개·폐업 흐름 미관측 사유 | – (문자열) |
| `axis3_value` | 경쟁 압력 | 비율 |
| `axis4_value` | 고정비 부담 | 원/㎡ |
| `axis1_class` | 수요 구조 등급 | – (범주: 高/低) |
| `axis3_class` | 경쟁 압력 등급 | – (범주: 高/低) |
| `axis4_class` | 고정비 부담 등급 | – (범주: 高/低) |
| `type_id` | 상권 유형 번호 | – (정수 1~8) |
| `type_label` | 상권 유형명 | – (문자열) |
| `pop_2018`~`pop_2024`(7개) | "OOOO년 인구" | 명 |
| `biz_2018`~`biz_2024`(7개) | "OOOO년 사업체 수" | 개 |
| `emp_2018`~`emp_2024`(7개) | "OOOO년 종사자 수" | 명 |
| `store_cnt` | 점포 수 | 개 |
| `store_cnt_raw` | 점포 수(필터 전) | 개 |
| `permit_open_cnt` | 영업중 음식점 수 | 개 |
| `permit_closed_cnt` | 폐업 음식점 수(전체기간) | 개 |
| `permit_open_1y` | 최근 1년 개업 수 | 개 |
| `permit_closed_1y` | 최근 1년 폐업 수 | 개 |
| `permit_open_3y` | 최근 3년 개업 수 | 개 |
| `permit_closed_3y` | 최근 3년 폐업 수 | 개 |
| `permit_age_median` | 업력 중앙값 | 년 |
| `permit_age_p25` | 업력 25분위 | 년 |
| `permit_age_p75` | 업력 75분위 | 년 |
| `tier` | 압박 등급(2026-09-20 §7㉟[2]에서 "우선순위 등급"→통일) | – (정수 0/1/2) |
| `rate_c` | 추가 캐시백률 | decimal fraction(0/0.03/0.05만 허용) |
| `pay_weight` | 가맹 가능 점포 수 | 개(점포 수) |
| `pay_amount_krw` | 추정 결제액 | 원(KRW) |
| `budget_c_krw` | 캐시백 배정액 | 원(KRW) |

(연도별 반복 3그룹 21개를 각각 한 줄로 요약했다 — 실제 파일에는 21개 행이 각각 따로 있다.
전체 원문은 `web/ai/knowledge/data_catalog.json` 의 `fields.<필드명>.label`/`unit`.)

**§8 에 새로 추가한 FE 질문 전문**(이번 세션, §7㉙[D-2]에서 추가):

> (2026-09-20, §7㉙ [D-2] 확인 중 발견) axis1(수요 구조) 값이 `pop_2024`(거주인구) 마스킹 하한
> 영향으로 최대 233.2(중앙값의 약 645배)까지 간다 — `percent` 로 표시하면 23,320% 짜리 범례가
> 나온다는 뜻이다. 격자 통계 자체의 알려진 한계(CLAUDE.md 절대 원칙, SGIS 소규모값 마스킹)라
> 값을 고치거나 자르는 건 이 파트(데이터 분석) 판단이 아니라고 보고, format 자체(`percent`)도
> 지시대로 그대로 뒀다 — 다만 화면에서 이런 극단값을 어떻게 보여줄지(상한 클리핑·로그 스케일·
> 범례에 "이상치 포함" 안내 등)는 FE 판단이 필요해 보여 질문으로만 남긴다.

(§7㉘[E] 에서 추가했던 `saved_assets.definition` 질문은 이번 §7㉚[E-2]에서 코드로 해결해
질문 목록에서 뺐다 — 위 §8 취소선 참고.)

### ㉜ [F] 보고서 수치 대조 — facts 후보 풀을 도구 결과 전체 + 기준 수치로 확장 (2026-09-20, 라이브 호출 없음)

§1(2026-09-19)에서 남은 9건(121·2·84·1·11.7·6.7·12.4·9.8·10)을 하나씩 실제로 추적했다 — 지시
받은 가설이 전부 맞았다(허용 목록을 늘리지 않고 대조 풀 자체를 넓히는 방향으로 해결).

**실측**(순서대로): `aggregateGrids({group_by:['rate_c','tier']})` 를 실제로 돌리면
`{rate_c:0, tier:0, n:121}` 이 그대로 나온다(등급0=121). `aggregateGrids({filter:{rate_c:[0.05]},
group_by:['adm_dong']})` 를 돌리면 56격자·41개 행정동 그룹이 나오고 `n:2` 인 행정동이 11개다
("각 2격자"의 "2"). `compute_axis` 의 `stats.quantiles`(recording 의 axis artifact 에 이미
있음)에 `p25:-0.1166→11.66%`·`p75:0.0671→6.71%`(사업체), `p25:-0.1244→12.44%`·
`p75:0.0984→9.84%`(종사자) — 전부 markdown 의 11.7/6.7/12.4/9.8 과 반올림 오차 0.05 이내로
일치한다. `systemPrompt.js` 의 `DATA_FACTS`(§2 "확인 기준 수치")에 "Axis 2(개·폐업 흐름) 값
없음 84격자"가 그대로 있다. `get_field_catalog` 로 `axis2_value`/`axis1_class`·`axis3_class`·
`axis4_class` 를 조회하면 그 `caution` 문구에 "1~2"("store_cnt_food 가 1~2인 격자에서 지표가
발산")와 "±10%"("임계값이 ±10% 이동 시 …")가 그대로 있다(지시는 이 값들을 get_data_limitations
결과로 짚었는데, 실측해보니 실제 출처는 get_field_catalog 였다 — 원칙("모든 도구 결과, 조사용
도구 포함")을 그대로 적용하면 어느 도구에서 왔는지와 무관하게 잡히므로 결과는 같다).

**구현**:
- `web/ai/tools/definitions.js`: `executeTool` 을 얇은 래퍼로 만들었다(기존 스위치 로직은
  `executeToolInner` 로 이름만 바꿈) — 매 도구 호출마다 `{tool, call_id, content}` 를
  `ctx.toolResultLog` 에 쌓는다(조사용 도구 포함, 도구가 던지면 그 호출은 실패라 안 쌓는다).
  `submit_report` case 가 이 로그와 `systemPrompt.js` 의 `DATA_FACTS` 를 `submitReport()` 에
  같이 넘긴다.
- `web/ai/tools/submit_report.js`: `submitReport(input, ctx)` 로 시그니처 확장(`ctx` 생략 시
  §1 이전과 동일하게 동작 — 하위 호환). `collectAuxFacts(toolResultLog, dataFactsText)` 가 각
  도구 결과 content 문자열 + `DATA_FACTS` 텍스트에서 숫자를 뽑아(기존 `extractNumbers`/
  `stripStructuralPhrases` 재사용) `{value, source}` 목록(`auxFacts`)을 만든다. 수치 대조는
  이제 `facts`(모델이 낸 값) → `auxFacts`(도구 결과·기준 수치) 순으로 찾고, 그래도 없으면
  unmatched 로 남긴다. **`auxFacts` 는 `submit_report` artifact 의 `facts`(화면 "근거 수치"
  카드)에는 전혀 안 실린다** — 대조에만 쓰고 밖으로 안 나간다는 뜻에서 "대조용 facts"와
  "표시용 facts"를 분리한 것이다.
- 출처 표시: `submitReport()` 가 `matchedFromAux`(대조 성공했는데 `facts` 가 아니라 `auxFacts`
  로 해소된 항목들, `{value, source}`) 를 반환값에 추가로 담는다. `definitions.js` 의
  `submit_report` case 는 이걸 **서버 콘솔에만** `console.log` 로 남긴다(§7 A-1 의
  `stripped_fields` 와 같은 원칙 — SSE·artifact 어디에도 안 나간다).

**재대조 결과**: `report.live-0918-execute.json` 픽스처를, 실제로 `aggregate_grids`×3·
`compute_axis`×2·`get_field_catalog`×1 을 진짜로 실행해서 얻은 `ctx.toolResultLog` +
`DATA_FACTS` 를 넘겨 다시 `submitReport()` 에 태웠다 — **9건 → 0건.** 남는 게 없다(위 실측
그대로 전부 해소됨). ⚠️ 이 재현은 recording(`execute-2026-09-18T12-16-24-314Z.json`)의 SSE
이벤트에 원시 `tool_result`(모델에게 간 값)가 안 남아 있어서(오직 `status.detail` 요약과
`artifact` 만 있다) 그 실행과 **정확히 같은 호출**이라고 주장할 수는 없다 — 다만 각 도구를
실제로 실행해 얻은 진짜 결과이므로, "이 값들이 그 실행의 도구 결과로 나올 수 있었다"는 것 자체는
실측이다(라이브로 다시 돌려 완전히 검증하는 건 이번 지시 범위 밖 — 라이브 금지).

**음성 테스트**(허용 목록을 넓힌 게 아니라는 증거): 위 픽스처의 markdown 에 도구 결과·facts·
기준 수치 어디에도 없는 숫자("458개 점포")를 하나 심으면 여전히 정확히 1건으로 잡힌다.

**테스트**(`web/ai/tests/submit_report_facts_pool.test.js`, 신규 7개): `aggregate_grids`·
`DATA_FACTS` 실측 확인 2개, 9→0 재대조 1개, 음성 테스트 1개, `executeTool` 래퍼가
`ctx.toolResultLog` 를 채우는지/실패 시 안 채우는지 2개.

`npm run test:ai` **162개** 통과(기존 155 + 신규 7). 라이브 호출 없음(저장된 recording·fixture
조회 + 실제 도구 함수의 순수 재실행만 사용, Anthropic API 는 안 부름).

### ㉝ [G] 보고서 문장 규칙 — 내부 용어 금지, OUTPUT_RULES 정본 통합 (2026-09-20, 라이브 호출 없음)

기존 `OUTPUT_RULES`에 "도구 이름·JSON·영문 필드명을 그대로 노출하지 않는다"는 규칙이 이미
있었지만, 실제 `report.live-0918-execute.json`(§7[F]에서 다룬 그 보고서)을 보면 "압박 등급
(tier)은 경쟁 압력(Axis 3)·고정비 부담(Axis 4)의 高/低 조합으로만 정해지며"처럼 한글 뒤에
괄호로 보조는 했지만 `tier`·`Axis 3`·`高/低` 가 그대로 본문에 남아 있었다 — 기존 규칙이
"영문을 아예 안 쓴다"가 아니라 "필요하면 괄호로 보조한다"였을 뿐, 무엇을 "한글 이름"으로
우선해야 하는지 구체 예시가 없어서 모델이 어느 선까지 영문·기호를 써도 되는지 판단할 기준이
약했다.

지시받은 문구를 그대로 반영해 `OUTPUT_RULES` 한 곳에 통합했다 — 기존 "영문 필드명을 그대로
노출하지 않는다"는 문장은 그대로 두고 그 바로 아래에 새 문단을 추가하는 방식으로 합쳤다(정본
한 곳, 중복 없음):
> **보고서(제목·본문)는 한글 이름을 주로 쓴다** — 읽는 사람은 정책 담당자이지 이 시스템을 만든
> 사람이 아니다. 예: "경쟁 압력"(Axis3 아님), "압박 등급"(tier 아님), "하위 25%·상위 25%"
> (p25/p75 아님), "값 없음"(null 아님), "높음/낮음"(高/低 아님). **축 번호·영문 기호가 꼭
> 필요하면 한글 이름 뒤에 괄호로만 보조한다**(예: "경쟁 압력(Axis 3)") — 괄호 보조 없이 영문
> 기호만 단독으로 쓰지 않는다. **제목과 본문에 이 시스템의 팀 내부 명칭(정책 C 등)을 쓰지
> 않는다** — "정책 C(우선순위 차등 배분)" 대신 "우선순위 차등 배분"처럼 그 정책이 실제로
> 하는 일을 풀어 말한다.

지시받은 예시(Axis 3·tier·p25/p75·null·高/低)를 전부 반례로 그대로 썼다 — 모델이 "무엇의 한글
이름을 우선해야 하는지"를 추상적 규칙이 아니라 구체적 전/후 쌍으로 보게 했다. "웹 데이터"는
따로 언급하지 않았다 — 검토해보니 이 표현은 markdown 이 아니라 `caution` 문구(내부 도구 결과)
에서 유래한 것으로 보여, 모델이 그걸 그대로 인용한 사례를 새로 찾지 못했다 — 추가로 고치지
않았다(추정으로 새 규칙을 만들지 않는다).

**테스트**(`web/ai/tests/system_prompt_rules.test.js`, 신규 4개): 핵심 규칙 문구가
`OUTPUT_RULES` 에 있는지, 지시받은 5개 반례(Axis 3·tier·p25/p75·null·高/低)가 전부 구체적으로
언급되는지, "영문 필드명을 그대로 노출하지 않는다" 규칙이 정확히 한 곳에만 있는지(중복 재발
방지), 이 규칙이 실제로 모델이 받는 최종 `SYSTEM_PROMPT` 에 포함되는지.

`npm run test:ai` **166개** 통과(기존 162 + 신규 4). 라이브 호출 없음 — 프롬프트 문구 변경이라
실제로 모델 출력이 이 규칙을 지키는지는 다음 라이브 execute 에서 확인이 필요하다(이번 세션
범위 밖).

### ㉞ [H] 확인만 — FE 어댑터 구조(plan/execute 모드 분리 가능 여부) (2026-09-20, 코드 수정 없음)

지시대로 `web/src/ai/{client.js,useAiRuns.js}`, `web/src/state.js` 를 읽기만 했다 — FE 코드는
전혀 고치지 않았다.

**구조**: `client.js` 의 `AI_MODE = import.meta.env.VITE_AI_MODE ?? 'mock'` 이 모듈 최상위에서
**한 번** 고정되는 전역 상수다. `startPlan()`·`startExecute()` 둘 다 이 같은 `AI_MODE` 값
하나로 `mock`/`replay`/`live` 를 분기하고(`if (AI_MODE === 'live') {...} if (AI_MODE ===
'replay') {...}` else mock), 두 함수 어디에도 "이 호출만 다른 모드로" 오버라이드할 파라미터가
없다.

**① 단계별로 모드를 다르게 줄 수 있는가(plan=replay, execute=live)**: **안 된다.** `AI_MODE`
가 두 함수를 동시에 지배하는 하나의 전역값이라, 지금 구조로는 plan 과 execute 가 항상 같은
모드로 간다.

**② 검토 기록에서 과거 계획을 불러와 "선택 바꿔 다시 실행"으로 execute 만 live 로 보낼 수
있는가**: **부분적으로 이미 된다 — 다만 "혼합 모드"라기보다는 "과거 plan 재사용"에 가깝다.**
실제 흐름을 추적했다: `state.js` 의 `OPEN_HISTORY` 가 `localStorage` 스냅샷(`snap.plan`)을
**스트림 재생 없이 그대로 복원**한다(`plan: {status:'done', ...snap.plan}` — `useAiRuns.js` 는
`run.plan.status==='streaming'` 일 때만 `startPlan` 을 부르므로 여기선 아무 요청도 안 나간다)
→ `REVISE_PLAN` 으로 결정 화면으로 돌아가 선택을 바꾼다 → `APPROVE_PLAN`(또는
`RETRY_EXECUTE`) 이 `execute: newExecute()`(`status:'streaming'`)를 설정 → `useAiRuns.js` 의
`useEffect` 가 이를 감지해 `startExecute({ plan: run.plan.data, decisions, scenario }, ...)` 를
실제로 호출한다. 이 `run.plan.data` 가 바로 복원된 과거 plan 이다 — 즉 **"과거 plan으로
execute 를 다시 돌린다"는 메커니즘 자체는 이미 있다.** 다만 그 `startExecute` 호출이 실제로
`/api/ai/execute` 로 가는지는 여전히 **그 시점 앱 전체의 `AI_MODE`** 에 달려 있다 — plan 이
"replay 였다가 execute 만 live 로 바뀌는" 것이 아니라, plan 은 애초에 재생조차 안 하고(로컬
스냅샷 그대로 복원) execute 만 지금 앱의 `AI_MODE` 를 따라 나간다. 앱이 `VITE_AI_MODE=live`
로 떠 있으면 이 흐름으로 과거 plan 을 진짜 execute 에 태울 수 있다.

**③ 가장 작은 변경으로 가능하게 하려면(참고용 — 코드는 안 고쳤다)**: `startPlan`/`startExecute`
둘째 인자(`{onEvent, signal, speed}`)에 `mode` 를 추가해 `(mode ?? AI_MODE) === 'live'` 식으로
호출부가 전역값을 오버라이드할 수 있게 하는 정도가 가장 작은 변경으로 보인다. 그 다음
`useAiRuns.js` 가 이 `mode` 를 `run` 에 실린 값(예: `RETRY_EXECUTE` 액션에 `live:true` 플래그를
실어 dispatch)에서 읽어 `startExecute` 에 넘기면 "이 실행만 live로" 를 만들 수 있을 것으로
보인다 — 다만 이건 설계 추정이고 실제 구현·검증은 하지 않았다(지시 범위 밖).

### ㉟ [1][2][3][4] 한글 이름 사전 다듬기·용어 통일 (2026-09-20, 라이브 호출 없음)

**[1] data_catalog.json 라벨 수정** (`web/ai/knowledge/data_catalog.json`, 20개 필드/문구):
- `pop_2018`~`pop_2024`(7개): "OOOO년 인구" → **"OOOO년 거주인구"**.
- `permit_open_cnt`: 이미 "영업중 음식점 수"였다(변경 없음, 확인만).
- `permit_closed_cnt`: "폐업 음식점 수(전체기간)" → "폐업 음식점 수(**전체 기간**)"(띄어쓰기만).
- `permit_open_1y`/`permit_closed_1y`/`permit_open_3y`/`permit_closed_3y`: "최근 N년 개업/폐업
  수" → **"최근 N년 음식점 개업/폐업 수"**(업종 범위 명시, 4개).
- `permit_age_median`/`permit_age_p25`/`permit_age_p75`: "업력 중앙값/25분위/75분위" →
  **"음식점 업력 중앙값/하위 25%/상위 25%"**(3개).
- `pay_amount_krw`: "추정 결제액" → **"결제 규모 시나리오값(점포 수 기반)"**.
- `budget_c_krw`: "캐시백 배정액" → **"캐시백 배정액(시나리오)"**(둘 다 CLAUDE.md 배분 확정
  사항의 "절대 금액을 주장하지 말 것" 금지 규칙과 이름을 맞췄다).
- `axis1_class`: "수요 구조 등급" → **"수요 구조 구분"**(수요 구조는 tier/압박 등급 계산에
  안 쓰는 축이라 "등급"이라는 말이 압박 강도처럼 읽히면 오해다 — axis3_class·axis4_class 는
  실제로 압박 등급의 두 입력이라 "등급"을 그대로 뒀다, 지시 범위 그대로).
- `tier`: "우선순위 등급" → **"압박 등급"**([2]에서 통일).

**store_cnt/store_cnt_raw/pay_weight 조사 결과(보고만, 이름은 아직 안 바꿈)**:
- `store_cnt`(현재 라벨 "점포 수")의 `meaning`: "소상공인 상가(상권)정보 점포 수 — **가맹 제외
  업종 키워드 필터 적용(유흥·무도·복권·카지노·마사지·안마)**". `store_cnt_raw`(현재 라벨
  "점포 수(필터 전)")는 이 필터를 안 거친 원본 전량이다(`store_cnt`와 0/>0 교차표가 완전히
  같다 — 필터로 빠진 1,786건 전부 다른 점포가 이미 있는 격자였다는 뜻, `MASTER_TABLE.md §2.2`).
  즉 지금 `store_cnt` 라벨 "점포 수"는 이 필터를 이름에 안 드러낸다.
- `pay_weight`("가맹 가능 점포 수")와의 관계: 실측(`web/public/data/{typology,metrics,
  allocation}.json` 조인, in_daegu 5,974격자)으로 직접 비교했다 — **`store_cnt ≥ pay_weight`
  가 5,974격자 전부에서 성립**하고, 같은 값인 격자가 5,893개(98.6%), `store_cnt`가 더 큰 격자가
  81개(1.4%, `pay_weight`가 더 큰 경우는 0건)다. `pay_weight`의 정의(`store_cnt − n_large −
  n_ssm`, 대형마트·백화점·SSM 제외)와 정확히 일치하는 차이다 — **두 필드는 같은 값이 아니다**
  (81개 격자에서 갈린다).
- 이름 후보(둘 중 정할 수 있게 두 안 제시):
  - `store_cnt`: (A) **"점포 수(유흥·도박·마사지 등 제외)"** — 실제로 뭘 뺐는지 구체적으로
    드러낸다. (B) "가맹 대상 업종 점포 수" — 목적 중심이지만 `pay_weight`("가맹 가능 점포
    수")와 이름이 너무 비슷해져 오히려 헷갈릴 수 있다(→ (A) 쪽을 더 권한다).
  - `store_cnt_raw`: (A) **"점포 수(업종 필터 미적용)"**(현재 라벨 "점포 수(필터 전)"과 뜻은
    같고 "필터"가 뭘 말하는지만 더 구체화) (B) "점포 수(원본 전량)".

**[2] tier 용어 통일 — "압박 등급"으로**. "우선순위 등급"/"우선순위 tier" 두 변형을 리포지토리
전체(코드·프롬프트·지식 파일·FE 코드·문서, `web/ai/recordings/` 의 과거 라이브 녹화 기록은
그 시점 그대로 두는 게 맞아서 제외)에서 찾았다 — 목록:

| 파일 | 기존 표현 | 처리 |
|---|---|---|
| `web/ai/knowledge/data_catalog.json` (`tier.label`) | "우선순위 등급" | → "압박 등급" |
| `web/ai/knowledge/data_catalog.json` (`axis3_class.caution`) | "tier(우선순위 등급)" | → "tier(압박 등급)" |
| `web/ai/knowledge/data_catalog.json` (`axis1_value.caution`) | "우선순위 tier 계산에 쓰지 않는다" | → "압박 등급(tier) 계산에 쓰지 않는다" |
| `web/ai/tools/get_data_inventory.js` (axis1 설명) | "tier(우선순위) 계산에는 쓰지 않음" | → "압박 등급(tier) 계산에는 쓰지 않음" |
| `web/ai/tools/get_data_inventory.js` (axis3·axis4 설명, 2곳) | "우선순위 tier 요인" | → "압박 등급(tier) 요인" |
| `web/ai/agent/systemPrompt.js` (DATA_FACTS) | "우선순위 tier 요인" | → "압박 등급(tier) 요인" |
| `web/ai/fixtures/plan.live-0918-edited.json`(axis1 `null_rule`, 어디서도 안 쓰이는 orphan fixture) | "우선순위 등급 계산에는 쓰지 않음" | → "압박 등급 계산에는 쓰지 않음" |
| `web/src/components/workspace/labels.js` (`ROLE_LABEL.priority_tier`, **화면에 실제로 보이는 FE 라벨**) | "우선순위 등급" | → "압박 등급" |
| `web/src/generatedData.js` (Axis3·4 설명 2곳 + 파생 데이터 파일명 1곳) | "우선순위 등급" | → "압박 등급" |
| `web/src/ai/fixtures/{plan.representative,execute.representative,execute.representative.no-payment}.json`(mock 데모 시나리오, 총 5곳) | "우선순위 등급 집계" | → "압박 등급 집계" |
| `docs/AI_HANDOFF.md` §9 규칙 9 | "우선순위 tier는" | → "압박 등급(tier)은" |
| `docs/DEMO_UX_SPEC.md`(3곳) | "우선순위 tier"·"우선순위 등급" | → "압박 등급(tier)"·"압박 등급" |
| `AGENTS.md` | "우선순위 tier는" | → "압박 등급(tier)은" |
| `docs/AI_PART_STATUS.md`(§7㉛[E-3] 필드 표, 이 문서 자체) | "우선순위 등급" | → "압박 등급"(변경 이력 각주 남김) |

**건드리지 않은 것**(다른 개념이라 지시대로 그대로 둠): "우선순위 차등 배분"(정책 C 자체의
이름), "우선 검토 후보"(추천 문구), `docs/ALLOCATION.md`의 "우선순위 정렬 키"·"우선순위
큐"(같은 tier 안에서 예산을 먼저 받는 순서 — tier 라벨과는 다른 개념), `docs/AI_HANDOFF.md`
§9.2의 "고를 때의 우선순위"(보조 축 후보를 고르는 기준의 우선순위, tier 와 무관).
`docs/DEMO_UX_SPEC.md`의 "우선순위 산정"(회전 배너의 기능 이름, "우선순위 차등 배분" 활동을
가리킴)도 그대로 뒀다.

`docs/DEMO_UX_SPEC.md`·`AGENTS.md`는 원래 FE 소관 문서이지만, `web/src/generatedData.js`·
`labels.js`(FE 코드)를 이미 고쳤는데 그 코드가 따르는 스펙 문서를 그대로 두면 코드와 스펙이
서로 다른 용어를 쓰게 되는 게 더 나쁘다고 판단해 같이 고쳤다 — 순수 용어 치환이라 동작 변경은
없다. FE 쪽에서 되돌리길 원하면 알려달라.

**[3] axis1 고정 formula_display**: `web/ai/tools/axis_formula.js` 의 `EXISTING_AXIS_FORMULAS`
를 [1]의 새 라벨과 맞춰 전부 대조했다:
- `axis1`: `수요 구조 = 2024년 종사자 수 ÷ 2024년 인구` → **`수요 구조 = 2024년 종사자 수 ÷
  2024년 거주인구`**(지시받은 문구 그대로).
- `axis2`: `(최근 3년 개업 수 − 최근 3년 폐업 수) ÷ 최근 3년 음식점포 수` → **`(최근 3년
  음식점 개업 수 − 최근 3년 음식점 폐업 수) ÷ 최근 3년 음식점포 수`**(permit_open_3y/
  closed_3y 새 라벨과 맞춤 — 분모 "최근 3년 음식점포 수"는 store_cnt_food 를 가리키는데 그
  필드 자체가 카탈로그에 없어 원래부터 라벨이 아니라 손으로 쓴 설명이다, 그대로 둠).
- `axis3`: `점포 수 ÷ (2024년 인구 + 2024년 종사자 수)` → **`점포 수 ÷ (2024년 거주인구 +
  2024년 종사자 수)`**.
- `axis4`: `격자 내 개별공시지가 필지 중앙값(원/㎡)` — pop_* 참조가 없어 변경 없음.

이 문자열들을 참조하는 테스트(`axis_formula.test.js`·`submit_plan_and_report.test.js`·
`execute_artifacts.test.js`)의 하드코딩된 기댓값도 함께 갱신했다.

**[4] §8 FE 질문 일반화 + p95·p99 표**: axis1 만이 아니라 **분모가 작은 비율·증가율 전반**의
문제라는 지시대로, 질문을 "지도 범례·그래프 축에서 극단값을 어떻게 보여줄지(분위수 기반 범례,
상한 클리핑+이상치 안내 등)"로 넓혔다(§8 참고). `analysis_target` 기준으로 6개 축 전부(기존
4축 + 지난 녹화의 신규 2축)를 실제로 계산해 분위수를 뽑았다 — `p90`부터 이미 놀라울 정도로
크다는 게 이번에 새로 드러난 사실이다(axis1 은 p90 자체가 이미 679%):

| 축 | format | p50 | p90 | p95 | p99 | max |
|---|---|---|---|---|---|---|
| axis1(수요 구조) | percent | 36.1% | **679%** | **2,206%** | **8,614%** | 23,320% |
| axis2(개·폐업 흐름) | percent | −7.1% | 11.1% | 20% | 50% | 200% |
| axis3(경쟁 압력) | number | 0.033 | 0.084 | 0.117 | 0.204 | 0.317 |
| axis4(고정비 부담, 원/㎡) | number | 1,055,000 | 1,840,600 | 2,303,000 | 3,330,640 | 7,109,000 |
| `aux_biz_growth`(사업체 증가율) | percent | −4.5% | 23.4% | 42.6% | **152.5%** | 5,766.7% |
| `aux_emp_growth`(종사자 증가율) | percent | −2.3% | 32.3% | 59.3% | **257.9%** | 3,800.0% |

axis3·axis4(number, 단위가 있는 값)는 상대적으로 완만하다 — 문제는 **percent 축 넷 다**
(axis1·axis2·aux_biz_growth·aux_emp_growth) p95~p99 구간에서 이미 세 자리 %를 넘는다는
것이다. 계산 스크립트는 `web/ai/data/load.js`(axis1~4, `typology.json` 실측)와
`web/ai/tools/compute_axis.js`(신규 축, 실제 재계산)를 그대로 썼다 — 라이브 호출 없음.

### ㊱ [1]~[5] store_cnt 라벨 확정·axis2 분모 정정·store_cnt_food 노출 조사·axis1 number+단위·histogram 이상치 처리 (2026-09-20, 라이브 호출 없음)

**[1] store_cnt/store_cnt_raw 라벨 확정**: 지시받은 대로 확정했다 —
`store_cnt`: "점포 수" → **"점포 수(유흥·도박·마사지 등 제외)"**, `store_cnt_raw`: "점포 수(필터 전)"
→ **"점포 수(업종 필터 미적용)"**(`web/ai/knowledge/data_catalog.json`).

**[2] axis2 고정 formula_display 분모 정정**: `store_cnt_food` 는 "최근 3년" 값이 아니라 상가정보
'음식' 대분류 점포 수(가맹 제외 필터 적용, **현재 시점** 스냅샷)다(`TYPOLOGY.md §5.3` 재확인) —
분자(개업·폐업 수)만 최근 3년 창이고 분모는 그 창과 무관하다. `web/ai/tools/axis_formula.js` 의
`EXISTING_AXIS_FORMULAS.axis2` 를 `(최근 3년 음식점 개업 수 − 최근 3년 음식점 폐업 수) ÷ 음식
점포 수`로 고쳤다(분모에서 "최근 3년" 뗌). `axis3` 의 고정 문구도 [1]에서 바뀐 `store_cnt`
라벨과 맞춰 "점포 수(유흥·도박·마사지 등 제외)"로 같이 갱신했다(관련 테스트 기댓값도 갱신).
`data_catalog.json` 의 `axis2_value.meaning`("...최근 3년 음식점포 대비 순증률")은 문장
구조가 애매해서(수식하는 대상이 "순증"인지 "음식점포"인지) 건드리지 않았다 — 지시 범위가
`formula_display` 였다.

**[3] store_cnt_food 노출 가능 여부 — 확인 결과: 없다.** `docs/ALLOCATION.md §6.1`과
`docs/TYPOLOGY.md §6.6`이 말하는 "재현·검증용 원자료" 표는 **`data_processed/allocation.parquet`
(내부 Python 파이프라인 산출물, 40열)** 을 가리키는 것이었다 — 이 파일은 `web/public/data/`
에 없다. 실제로 AI 에이전트가 읽는 세 웹 데이터 파일(`typology.json`·`metrics.json`·
`allocation.json`, `web/ai/data/load.js` 가 읽는 파일 그대로)의 실제 키를 전부 확인했다 —
**`store_cnt_food` 는 셋 중 어디에도 없다.** 즉 `data_catalog.json` 의 기존 서술("store_cnt_food
자체는 typology/metrics/allocation.json 어디에도 없는 필드다")이 이미 맞았다 — 새로 노출할
방법이 없어 지시대로 **보고만 하고 코드는 안 건드렸다**(라벨·caution 추가, permit_* 주의 문구
갱신 전부 취소 — 가리킬 필드 자체가 없다). 보조 축 조건 1(분모 못 맞추면 만들지 않는다)도
그대로 둔다.

**[4] 수요 구조(axis1) format → number + unit "배"(FE 합의)**:
- `web/ai/tools/axis_format.js` 의 `EXISTING_AXIS_FORMATS.axis1` 을 `'percent'` → **`'number'`**
  로 바꿨다(§7[D-2] 에서 확인한 axis1 의 극단값 문제 — percent 로 보면 233.2 가 23,320%로
  나온다 — 에 대한 FE 쪽 해법).
- `EXISTING_AXIS_UNITS = { axis1: '배' }` + `resolveAxisUnit(axisPlanEntry)` 를 새로 추가했다 —
  `status:"existing"` 이고 `id==='axis1'` 일 때만 `'배'` 를 돌려주고, 나머지(axis2~4, 모든 새
  축)는 `undefined` 다(지시대로 "다른 축은 unit 을 보내지 마").
  `definitions.js` 의 `compute_axis` case 와 `build_map.js` 가 `format` 과 같은 자리에서
  `unit` 을 조건부로(`unit` 이 있을 때만) artifact·`ctx.axisValues`·map layer 에 채운다 —
  없으면 `unit` 키 자체가 안 생긴다(undefined 로 채우지 않음, 다른 필드들과 같은 원칙).
- `web/ai/schema/artifact.schema.json` 의 `AxisArtifact` 와 `MapArtifact` 의 axis 레이어
  변형에 선택 필드 `unit: {"type":"string"}` 을 추가했다(`TableArtifact.columns[].unit` 과
  같은 패턴 — 선택, 문자열).
- `docs/AI_HANDOFF.md` §6 계약에 `unit?: string` 한 줄씩 추가하고, "있으면 소수 첫째 자리 +
  단위로 표시, 대부분의 축엔 없다(원/㎡ 등엔 이 표시 규칙이 안 맞는다)"를 명시했다.

**[5] build_chart 히스토그램 양 끝 묶기(FE 요청)**: `web/ai/tools/build_chart.js` 의
`histogram()` 을 다시 짰다 — 이전엔 min~max 를 등간격으로 나눠서, 분모가 작은 비율·증가율
축(§7[D-2]·[4]에서 이미 확인한 극단값 문제)에서 거의 모든 격자가 첫 칸에 몰리는 문제가 있었다.
이제 하위 1%(p1)~상위 1%(p99) 구간만 등간격으로 나누고, 그 밖의 값은 "하위 1% (N격자)"·
"상위 1% (N격자)" 두 칸으로 묶는다. 해당 값이 없으면(예: 이상치가 아예 없는 축) 그 칸 자체를
안 만든다. null 은 그대로 제외한다(변경 없음 — 그 카운트는 `compute_axis` 의 axis artifact
`stats.n_null` 이 이미 따로 낸다). 모든 칸(가운데·양 끝)에 공통으로 `label` 문자열을 넣었다 —
가운데 칸은 숫자 구간("12.3~34.5"), 양 끝은 한글 문구라 형태가 다르므로, `build_chart` 의
tool description 에 "히스토그램은 `x.field:"label"` 을 쓴다"는 규칙을 추가했다(가운데 칸에만
있는 `bin_start`/`bin_end` 로 x축을 잡으면 양 끝 칸이 빈값이 된다). `N`(`below_p1_count`/
`above_p99_count`)은 `result`(모델이 보는 tool_result)에 그대로 낸다 — §7[F]에서 만든 facts
대조 풀(이 실행의 모든 도구 결과)이 이 값을 자동으로 알게 된다(새 코드 불필요, 이미 있는
`ctx.toolResultLog` 메커니즘에 그대로 올라탄다).

**전후 비교**(지시대로 수요 구조·사업체 증가율로, `histogram_bins:10`, `analysis_target` 기준
실측):

| 축 | 이전(min~max 10칸) | 이후(p1~p99 10칸 + 이상치 2칸) |
|---|---|---|
| axis1(수요 구조) | `[788, 23, 7, 6, 2, 1, 0, 0, 0, 1]` — 95.2%가 첫 칸에 몰림 | 하위 1%(9) · `[741,28,14,11,6,3,2,4,1,0]` · 상위 1%(9) — 가운데 칸 대부분(9개 중 8개)에 값이 남는다 |
| `aux_biz_growth`(사업체 증가율) | `[828, 1, 0, 0, 0, 0, 0, 0, 0, 1]` — 99.8%가 첫 칸에 몰려 사실상 그래프가 안 보인다 | 하위 1%(9) · `[31,331,308,86,36,9,3,3,2,3]` · 상위 1%(9) — 10칸 전부 값이 있고 분포 모양이 실제로 보인다 |

axis1은 여전히 첫 칸에 89%가 몰린다(원래 분포 자체가 그만큼 왜도가 크다, §7[D-2]) — 완전히
평평해지진 않지만 "그래프가 사실상 안 보이던" 상태(95~99.8%가 한 칸)에서는 벗어난다.

**테스트**: `web/ai/tools/get_data_inventory.js` 의 axis1/axis3/axis4 설명(§2 tier 문구와는
무관, [3] 조사 중 발견한 것 아님 — 그대로 둠), `axis_format.test.js`(갱신 2 + 신규 3),
`execute_axis_map_link.test.js`(신규 2, unit 이 map artifact 까지 전달되는지),
`build_artifacts.test.js`(갱신 1, 히스토그램 칸 수), 신규 `build_chart_histogram.test.js`(5개
— 이상치 없음/있음/null 제외/result 계약/실제 axis1 패턴).

`npm run test:ai` **176개** 통과(기존 166 + 신규 10). 라이브 호출 없음.

## 8. FE에 아직 답을 못 받은 것

- §7 정렬 문언 중 "4자리에서 0이 되는 축은 표 열 대신 지도·분위수로"를
  코드로 강제할지 — 현재는 systemPrompt 판단 영역에 두었고 검증은 넣지 않음
- ~~(2026-09-19, §7㉘ [E] 확인 중 발견) `get_data_inventory(scope:"generated")` 가 `saved_assets`
  의 `definition` 필드를 빼고 있다~~ → **§7㉚ [E-2](2026-09-20)에서 고침** — `definition` 을
  그대로 통과시키도록 수정했다(질문 종료, 아래 §7㉚ 참고).
- ~~(2026-09-20, §7㉙ [D-2] 확인 중 발견) axis1(수요 구조) 값이 최대 233.2(중앙값의 약 645배)
  까지 간다~~ → **§7㉟ [4](2026-09-20)에서 일반화, §7㊱ [4]·[5]에서 axis1·히스토그램 부분은
  처리함**. axis1 자체는 `number`+`unit:"배"` 로(§7㊱[4], FE 합의 반영), `build_chart` 의
  히스토그램은 하위/상위 1% 를 별도 칸으로 묶어 극단값이 그래프를 다 눌러버리는 문제를
  줄였다(§7㊱[5]). **아직 안 정해진 것**: `build_map`(지도) 의 연속값 choropleth 범례는
  이번엔 안 건드렸다 — bins(분위수 25/50/75%) 는 이미 있지만, 그 분위수 자체가 §7㉟ 표처럼
  p95~p99 구간에서 왜곡되는 축(axis2·`aux_biz_growth`·`aux_emp_growth`, 전부 percent)은
  지도 범례를 어떻게 보여줄지 여전히 FE 판단 필요.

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
