// docs/AI_HANDOFF.md §7 submit_report (execute 단계 마지막).
// facts 구조를 검증하고, markdown 에 등장하는 숫자가 facts 에 없으면 경고한다
// (§6 "facts 에 없는 숫자가 보이면 서버가 status(state:warn)로 알린다 — 간단한 정규식 대조로 충분").
//
// ⚠️ 이 숫자 대조는 정규식 기반 휴리스틱이라 "최근 3년"처럼 facts 와 무관한 숫자(도메인 상수,
// 0/3/5%p, 날짜)도 "미확인"으로 걸릴 수 있다. §6 은 이 경고를 어느 status step 에 붙일지
// (새 step인지 submit_report 자신의 step을 done→warn 으로 되돌리는지) 명시하지 않았다 — 그건
// 이 도구가 아니라 호출부(agent/loop.js, 아직 구현 전)가 정할 문제로 남겨둔다. 여기서는
// warnings 배열만 돌려준다.
//
// §1(2026-09-19) live execute 2차 보고서 실측: 21개가 걸렸는데 진짜 불일치는 6개뿐이었다.
// 나머지 15개는 세 가지 원인으로 갈렸고, 전부 §6 문서가 이미 "제외한다"고 적어둔 범주(연도·
// 분위수 표기·도메인 상수)인데 구현이 안 돼 있었다 — 이번에 §6 문구 그대로 구현했다.
// 1. 분위수 라벨(p25/p75)의 숫자가 값으로 오인됨 — extractNumbers 에서 글자 바로 뒤에 붙은
//    숫자는 애초에 추출하지 않는다(§6 "분위수 표기는 제외한다").
// 2. 이 시스템의 고정 구조 상수(격자 크기·축 번호·등급 라벨·유형 수·정책 기준선)가 값으로
//    오인됨 — STRUCTURAL_PHRASE_PATTERNS 로 그 문구 자체를 대조 전에 지운다. **값이 아니라
//    문구로 제한한 좁은 허용 목록이다** — "등급 2" 라벨은 지우지만 그 뒤에 오는 실제 값
//    ("등급 0: 121"의 121)은 안 건드린다. 833·56 같은 데이터 계산값은 이 목록에 없다.
// 3. 서식 차이 — facts 는 원값 비율(예: -0.0447)인데 markdown 은 퍼센트 1자리(예: "4.5%")로
//    쓴 경우 — 절대값 기준 반올림 비교로 같은 값임을 인식한다(부호는 마크다운의 유니코드
//    마이너스(−)가 정규식에 안 잡혀 애초에 비교 대상이 아니다).

const isString = (v) => typeof v === 'string'
const isArray = (v) => Array.isArray(v)

function checkFact(fact, i, errors) {
  const path = `facts[${i}]`
  if (!isString(fact?.id)) errors.push(`${path}.id 가 없음`)
  if (!isString(fact?.label)) errors.push(`${path}.label 이 없음`)
  if (!('value' in (fact ?? {}))) errors.push(`${path}.value 가 없음`)
  else if (fact.value !== null && typeof fact.value !== 'number' && typeof fact.value !== 'string') {
    errors.push(`${path}.value 는 number|string|null 이어야 함`)
  }
  if (!isString(fact?.source_call_id)) errors.push(`${path}.source_call_id 가 없음`)
}

// 글자 바로 뒤에 붙은 숫자는 추출하지 않는다 — "p25"·"p75" 같은 분위수 라벨(§8 quantiles
// p10/p25/p50/p75/p90)의 숫자가 값으로 오인되는 걸 막는다(§6 "분위수 표기는 제외한다").
function extractNumbers(markdown) {
  return (markdown.match(/(?<![a-zA-Z])\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => m.replace(/,/g, ''))
}

// 이 시스템의 고정 구조 상수가 나오는 "문구"를 대조 전에 지운다 — 문구 단위라 값 단위보다
// 좁다(예: "121" 은 아무 목록에도 없어 그대로 걸린다).
const STRUCTURAL_PHRASE_PATTERNS = [
  /\d+m\s*격자/g, // 격자 크기 정의(500m)
  /점포\s*\d+개\s*이상/g, // 분석 대상 정의(store_cnt>=10)
  /Axis\s*\d/g, // 축 번호 라벨(Axis 1~4)
  /\d+축/g, // "기존 4축" 같은 구조 상수 언급(축 개수)
  /등급\s*\d/g, // 압박 등급 라벨(0/1/2) — 라벨만 지운다, 뒤따르는 값은 안 건드림
  /\d+유형/g, // 8유형 분류 체계 언급
  /\d+%p/g, // 추가 캐시백 구간 라벨(0/3/5%p)
  /기준(?:선)?이?\s*이미\s*\d+%/g, // 국가 정책 기준선 언급(예: "기준선이 이미 15%")
  // 행정동 이름에 포함된 숫자(예: "내당4동"·"산격2동") — 지명 고유번호일 뿐 데이터 값이
  // 아니다. live execute 2차 실측에서 발견(§1 2026-09-19) — 원래 21개 목록엔 "4"·"2"·"1"
  // 이 Axis 라벨 때문에 가려져 있다가, 그 라벨을 지우고 나서야 드러났다.
  /[가-힣]+\d+동(?![가-힣])/g,
]

function stripStructuralPhrases(markdown) {
  return STRUCTURAL_PHRASE_PATTERNS.reduce((text, re) => text.replace(re, ''), markdown)
}

// §6 "연도(2018·2024 등)... 제외한다" — 이 시스템이 실제로 다루는 데이터 연도 범위로 좁힌다
// (data_catalog.json 의 pop_2018~pop_2024 등과 일치). 임의의 4자리 정수를 전부 "연도 같으면
// 제외"하지 않는다 — 격자 수 같은 4자리 계산값과 헷갈리지 않게.
const DATA_YEAR_MIN = 2018
const DATA_YEAR_MAX = 2024
function looksLikeDataYear(numStr) {
  const v = Number(numStr)
  return Number.isInteger(v) && v >= DATA_YEAR_MIN && v <= DATA_YEAR_MAX
}

// markdown 의 숫자가 퍼센트 서식(예: "4.5%")이고 후보 값 목록 어딘가에 그 절대값과 같은 비율
// (예: -0.0447 → |−0.0447|*100 = 4.47 ≈ 4.5)이 있으면 같은 값으로 본다 — 반올림 오차 0.05 까지
// 허용. facts 값뿐 아니라 §2(F) 의 보조 숫자 풀(도구 결과·기준 수치)에도 같은 함수를 쓴다.
function matchesAsPercentOfSome(numStr, values) {
  const asPercent = Number(numStr)
  if (!Number.isFinite(asPercent)) return false
  return values.some((fv) => {
    const num = Number(fv)
    return Number.isFinite(num) && Math.abs(Math.abs(num) * 100 - asPercent) < 0.05
  })
}

// §2(F)(2026-09-20): "보고서 숫자는 도구 결과에서만"이 원칙인데, 그 "도구 결과"를 모델이 제출한
// facts(화면에 보이는 근거 수치 카드)로만 좁혀 놨던 게 §1(2026-09-19)에서 못 잡은 9건의 진짜
// 원인이었다 — 121(aggregate_grids 그룹 집계)·각 지명(동)의 "각 2격자"(build_table 행 카운트)·
// p25/p75(compute_axis quantiles)는 전부 도구가 실제로 반환한 값인데 facts 에는 안 옮겨 적혔을
// 뿐이고, 84는 systemPrompt.js DATA_FACTS 의 "확인 기준 수치", 10%·1~2개는 get_field_catalog
// caution 문구 안의 숫자였다(실측 확인: aggregate_grids({group_by:['rate_c','tier']}) 결과에
// {rate_c:0,tier:0,n:121}이 실제로 있다, data_catalog.json axis2_value caution 에 "1~2"가
// 있다, axis1_class/axis3_class/axis4_class caution 에 "±10%"가 있다 — docs/AI_PART_STATUS.md
// §7[F] 참고). 그래서 허용 목록(STRUCTURAL_PHRASE_PATTERNS 류)을 늘리는 대신, **대조 후보
// 풀 자체를 이 실행에서 실제로 호출된 모든 도구 결과 + DATA_FACTS 텍스트로 넓힌다** — "도구
// 결과가 아닌 숫자는 여전히 걸린다"는 원칙은 그대로 지킨다.
//
// 화면에 보이는 submit_report artifact.facts(근거 수치 카드)는 이 넓힌 풀과 무관하다 — 모델이
// 제출한 facts 그대로 나간다. 여기서 만드는 auxFacts 는 오직 수치 대조(이 함수 안)에만 쓰이고
// 밖으로 안 나간다(SSE·artifact 어디에도 안 실림) — "대조용 facts"와 "표시용 facts"를 분리한
// 구현이다.
function collectAuxFacts(toolResultLog, dataFactsText) {
  const auxFacts = [] // [{ value: string, source: string }] — source 는 서버 로그·디버그용
  for (const { tool, call_id, content } of toolResultLog ?? []) {
    const nums = extractNumbers(stripStructuralPhrases(String(content ?? '')))
    for (const n of nums) auxFacts.push({ value: n, source: `tool:${tool}#${call_id}` })
  }
  if (dataFactsText) {
    const nums = extractNumbers(stripStructuralPhrases(dataFactsText))
    for (const n of nums) auxFacts.push({ value: n, source: '기준 수치' })
  }
  return auxFacts
}

// ctx.toolResultLog: [{tool, call_id, content}] — 이 실행에서 실제로 호출된 모든 도구의 결과
// (definitions.js 의 executeTool 래퍼가 채운다, 조사용 도구 포함). ctx.dataFactsText:
// systemPrompt.js 의 DATA_FACTS(§2(F) "확인 기준 수치"). 둘 다 없으면(예: 기존 테스트, plan
// 단계 없음) §1(2026-09-19) 이전과 동일하게 동작한다 — 하위 호환.
export function submitReport(input, ctx = {}) {
  const { title, markdown, facts } = input ?? {}
  const errors = []
  if (!isString(title)) errors.push('title 이 없음')
  if (!isString(markdown)) errors.push('markdown 이 없음')
  if (!isArray(facts)) errors.push('facts 는 배열이어야 함')
  else facts.forEach((f, i) => checkFact(f, i, errors))

  if (errors.length) return { ok: false, errors }

  const factValues = facts.map((f) => f.value).filter((v) => v !== null)
  const factNumbers = new Set(factValues.map((v) => String(v)))

  const auxFacts = collectAuxFacts(ctx.toolResultLog, ctx.dataFactsText)

  // §2(F): candidate 하나가 어디서(무엇으로) 매치됐는지 남긴다 — facts(화면 카드)에서 왔는지,
  // 도구 결과·기준 수치(auxFacts, 화면에 안 보임)에서 왔는지 구분해 서버 로그로만 남긴다
  // (definitions.js 가 diagnostics 를 console.log 로만 찍는다, SSE·artifact 에는 안 실음).
  function matchSource(n) {
    if (factNumbers.has(n) || factNumbers.has(String(Number(n)))) return 'facts'
    if (looksLikeDataYear(n)) return 'year'
    if (matchesAsPercentOfSome(n, factValues)) return 'facts(%)'
    const auxHit = auxFacts.find((f) => f.value === n || f.value === String(Number(n)))
    if (auxHit) return `aux:${auxHit.source}`
    const auxPercentHit = auxFacts.find((f) => matchesAsPercentOfSome(n, [f.value]))
    if (auxPercentHit) return `aux(%):${auxPercentHit.source}`
    return null // 매치 안 됨 = unmatched
  }

  const candidates = [...new Set(extractNumbers(stripStructuralPhrases(markdown)))]
  const matchLog = candidates.map((n) => ({ value: n, source: matchSource(n) }))
  const unmatched = matchLog.filter((m) => m.source === null).map((m) => m.value)
  const matchedFromAux = matchLog.filter((m) => m.source?.startsWith('aux'))

  return {
    ok: true,
    warnings: unmatched.length ? [`markdown 에 facts 로 확인되지 않는 숫자: ${unmatched.join(', ')}`] : [],
    // §1(2026-09-19) 실측 버그: warnings 는 항상 메시지 문자열 0~1개짜리 배열이라(숫자가
    // 몇 개든 한 문장에 다 묶는다), definitions.js 가 warnings.length 를 "몇 개 숫자가
    // 안 맞았는지"로 쓰면 실제로 몇 개든 전부 "1개"로 나온다 — live execute 2차 시도에서
    // 실제로 이 문제를 발견했다(진짜 미확인 숫자 21개인데 status 에는 "1개"로 찍힘). 정확한
    // 개수가 필요한 호출부를 위해 따로 돌려준다.
    unmatchedCount: unmatched.length,
    // §2(F): 서버 로그·디버그용(SSE 로는 안 나감) — 몇 개가 auxFacts(도구 결과·기준 수치)로
    // 해소됐고 그 출처가 뭔지.
    matchedFromAux,
  }
}
