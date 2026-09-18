// §7 [D](2026-09-19): compute_axis 로 만드는 새 축의 format(percent|number)을 op·필드 단위로
// 기계적으로 정한다. 이전엔 "op!=='difference' 면 percent"라는 한 줄짜리 추정이었다 —
// growth_rate 와 ratio 를 구분하지 않고 뭉뚱그렸다.
//
// 규칙(지시 그대로):
// - growth_rate → 항상 percent (증가율은 정의상 비율 변화다, 단위 비교 불필요).
// - difference → 항상 number (두 값의 차는 원래 단위를 그대로 가진 양이지 비율이 아니다).
// - ratio → a.fields 와 b.fields 각각의 web/ai/knowledge/data_catalog.json 상 unit 이 (각 그룹
//   내에서) 전부 같아야 판정할 수 있다. 그 전제가 서면: 두 그룹의 unit 문자열이 같으면 percent
//   (예: 명/명, 개/개), 다르면 number(예: 개/명 — "점포 수 ÷ 인구"는 밀도이지 비율이 아니다).
//
// **단위 비교는 문자열 완전일치다** — "원/㎡"와 "원 (KRW)"처럼 의미상 가까워도 문자열이 다르면
// 다른 단위로 본다(단위 파싱·정규화를 하지 않는다 — 잘못 합칠 위험이 그 반대보다 크다).
// 단위 정보가 없거나(카탈로그에 필드 자체가 없음) 한 그룹 안에서 unit 이 갈리면(예: 드물지만
// a.fields 에 서로 다른 단위가 섞인 경우) **기계적으로 판정할 수 없다** — 이때는 판정하지 않고
// missingUnitFields 로 그 필드를 그대로 보고한다(추정해서 채우지 않는다, CLAUDE.md 절대 원칙 3).

export function determineAxisFormat(spec, catalog) {
  const { op, a, b } = spec ?? {}
  if (op === 'growth_rate') return { format: 'percent', reason: 'growth_rate 는 항상 percent' }
  if (op === 'difference') return { format: 'number', reason: 'difference 는 항상 number' }
  if (op !== 'ratio') {
    return { format: null, reason: `알 수 없는 op: ${op}`, missingUnitFields: [] }
  }

  const unitOf = (f) => catalog.fields?.[f]?.unit ?? null
  const aFields = a?.fields ?? []
  const bFields = b?.fields ?? []
  const missing = [...aFields, ...bFields].filter((f) => unitOf(f) == null)
  const aUnits = new Set(aFields.map(unitOf))
  const bUnits = new Set(bFields.map(unitOf))

  if (missing.length > 0 || aUnits.size !== 1 || bUnits.size !== 1) {
    return {
      format: null,
      reason: missing.length
        ? `단위 정보가 없는 필드: ${missing.join(', ')}`
        : `분자 또는 분모 필드 그룹 안에서 단위가 갈림(분자: ${[...aUnits].join(' / ')}, 분모: ${[...bUnits].join(' / ')})`,
      missingUnitFields: missing,
    }
  }

  const aUnit = [...aUnits][0]
  const bUnit = [...bUnits][0]
  return aUnit === bUnit
    ? { format: 'percent', reason: `분자·분모 단위 일치(${aUnit})` }
    : { format: 'number', reason: `분자 단위(${aUnit}) ≠ 분모 단위(${bUnit})` }
}
