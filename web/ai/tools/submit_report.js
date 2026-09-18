// docs/AI_HANDOFF.md §7 submit_report (execute 단계 마지막).
// facts 구조를 검증하고, markdown 에 등장하는 숫자가 facts 에 없으면 경고한다
// (§6 "facts 에 없는 숫자가 보이면 서버가 status(state:warn)로 알린다 — 간단한 정규식 대조로 충분").
//
// ⚠️ 이 숫자 대조는 정규식 기반 휴리스틱이라 "최근 3년"처럼 facts 와 무관한 숫자(도메인 상수,
// 0/3/5%p, 날짜)도 "미확인"으로 걸릴 수 있다. §6 은 이 경고를 어느 status step 에 붙일지
// (새 step인지 submit_report 자신의 step을 done→warn 으로 되돌리는지) 명시하지 않았다 — 그건
// 이 도구가 아니라 호출부(agent/loop.js, 아직 구현 전)가 정할 문제로 남겨둔다. 여기서는
// warnings 배열만 돌려준다.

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

function extractNumbers(markdown) {
  return (markdown.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => m.replace(/,/g, ''))
}

export function submitReport(input) {
  const { title, markdown, facts } = input ?? {}
  const errors = []
  if (!isString(title)) errors.push('title 이 없음')
  if (!isString(markdown)) errors.push('markdown 이 없음')
  if (!isArray(facts)) errors.push('facts 는 배열이어야 함')
  else facts.forEach((f, i) => checkFact(f, i, errors))

  if (errors.length) return { ok: false, errors }

  const factNumbers = new Set(
    facts
      .map((f) => f.value)
      .filter((v) => v !== null)
      .map((v) => String(v)),
  )
  const unmatched = [...new Set(extractNumbers(markdown))].filter(
    (n) => !factNumbers.has(n) && !factNumbers.has(String(Number(n))),
  )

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
