// 축 값 표시 규칙 — axis 결과물과 map 의 axis 레이어가 같이 쓴다(docs/AI_HANDOFF.md §6 format·unit).
// unit 이 있으면 소수 첫째 자리 + 단위(예: 수요 구조 "1.2배"), 없으면 percent 는 %, number 는 그대로.

export function formatAxisValue(value, { format, unit } = {}, digits = 1) {
  if (value == null) return '값 없음'
  if (unit) return `${value.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit}`
  if (format === 'percent') return `${Math.round(value * 1000) / 10}%`
  return value.toLocaleString('ko-KR', { maximumFractionDigits: 4 })
}

// 서로 다른 경계값이 소수 첫째 자리에서 같아지면(작은 값에 분위수가 몰린 축) 구분될 때까지 자릿수를 늘린다.
export function distinctDigits(values, maxDigits = 3) {
  const distinct = [...new Set(values.filter((v) => v != null))]
  for (let digits = 1; digits < maxDigits; digits += 1) {
    if (new Set(distinct.map((v) => v.toFixed(digits))).size === distinct.length) return digits
  }
  return maxDigits
}
