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

// markdown 의 숫자가 퍼센트 서식(예: "4.5%")이고 facts 어딘가에 그 절대값과 같은 비율(예:
// -0.0447 → |−0.0447|*100 = 4.47 ≈ 4.5)이 있으면 같은 값으로 본다 — 반올림 오차 0.05 까지 허용.
function matchesAsPercentOfSomeFact(numStr, factValues) {
  const asPercent = Number(numStr)
  if (!Number.isFinite(asPercent)) return false
  return factValues.some((fv) => {
    const num = Number(fv)
    return Number.isFinite(num) && Math.abs(Math.abs(num) * 100 - asPercent) < 0.05
  })
}

export function submitReport(input) {
  const { title, markdown, facts } = input ?? {}
  const errors = []
  if (!isString(title)) errors.push('title 이 없음')
  if (!isString(markdown)) errors.push('markdown 이 없음')
  if (!isArray(facts)) errors.push('facts 는 배열이어야 함')
  else facts.forEach((f, i) => checkFact(f, i, errors))

  if (errors.length) return { ok: false, errors }

  const factValues = facts.map((f) => f.value).filter((v) => v !== null)
  const factNumbers = new Set(factValues.map((v) => String(v)))
  const candidates = [...new Set(extractNumbers(stripStructuralPhrases(markdown)))]
  const unmatched = candidates.filter((n) => {
    if (factNumbers.has(n) || factNumbers.has(String(Number(n)))) return false
    if (looksLikeDataYear(n)) return false
    if (matchesAsPercentOfSomeFact(n, factValues)) return false
    return true
  })

  return {
    ok: true,
    warnings: unmatched.length ? [`markdown 에 facts 로 확인되지 않는 숫자: ${unmatched.join(', ')}`] : [],
    // §1(2026-09-19) 실측 버그: warnings 는 항상 메시지 문자열 0~1개짜리 배열이라(숫자가
    // 몇 개든 한 문장에 다 묶는다), definitions.js 가 warnings.length 를 "몇 개 숫자가
    // 안 맞았는지"로 쓰면 실제로 몇 개든 전부 "1개"로 나온다 — live execute 2차 시도에서
    // 실제로 이 문제를 발견했다(진짜 미확인 숫자 21개인데 status 에는 "1개"로 찍힘). 정확한
    // 개수가 필요한 호출부를 위해 따로 돌려준다.
    unmatchedCount: unmatched.length,
  }
}
