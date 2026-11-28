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

// §7 [D-2](2026-09-19, FE 피드백 — "format 이 없으면 범례가 소수로 나온다"): 기존 축(axis1~4)은
// axis_formula.js 의 EXISTING_AXIS_FORMULAS 와 같은 방식으로 **서버 고정값**을 쓴다 — 아래
// determineAxisFormat(단위 비교 규칙)을 타지 않는다. 이 네 값은 typology 빌드 스크립트가 이미
// 확정한 표시 방식이지 이 파일의 판정 로직이 새로 정하는 게 아니다: axis2 는 비율((open−closed)/
// store_cnt_food)로 percent, axis3 는 "점포 수 ÷ 활동인구"(밀도, 개 ≠ 명)라 number, axis4 는
// 원/㎡ 금액이라 number.
//
// §4(2026-09-20, FE 합의): axis1(수요 구조)은 percent 에서 number 로 바꿨다 — §7[D-2] 실측에서
// axis1 값이 233.2(percent 로 표시하면 23,320%)까지 가는 극단값 문제가 드러났고(§7[D-2]·§8
// FE 질문 참고), FE 는 이걸 "종사자 수가 거주인구의 몇 배"라는 number + unit("배") 표시로
// 바꾸기로 했다. §7[D] 분류표(단위 비교 규칙을 적용했다면 emp/pop 이 명÷명이라 percent)와
// 어긋나는 값이지만, 이 표는 기존 축엔 애초에 적용되지 않는다(바로 위 주석 — 단위 비교 로직
// 자체를 안 탄다) — 그러니 이 값은 그 규칙을 어기는 게 아니라 규칙이 안 미치는 자리에 FE 가
// 직접 정한 표시 방식이다.
export const EXISTING_AXIS_FORMATS = {
  axis1: 'number',
  axis2: 'percent',
  axis3: 'number',
  axis4: 'number',
}

// §4(2026-09-20): axis1 에만 unit("배")을 붙인다 — "다른 축은 unit 을 보내지 마"(FE 표시
// 규칙이 소수 첫째 자리라 원/㎡·비율 같은 값엔 안 맞는다). 새 축(status:"new")은 이 함수가
// 아예 안 불린다 — unit 은 기존 축 전용 선택 필드다.
export const EXISTING_AXIS_UNITS = {
  axis1: '배',
}

export function resolveAxisUnit(axisPlanEntry) {
  if (axisPlanEntry?.status !== 'existing') return undefined
  return EXISTING_AXIS_UNITS[axisPlanEntry.id]
}

// compute_axis 의 실행 결과 하나에 쓸 format 을 최종적으로 정한다. axisPlanEntry 가
// status:"existing" 이면(§7[E] resolveFormulaDisplay 와 같은 전제 — plan 제출 시점에 이미
// axis1~4 인지 검증됐다) 고정값을, 아니면 determineAxisFormat 의 단위 비교 결과를 쓰되 **판정이
// 안 되면(null) number 로 대체한다**(FE 요청 — 범례가 비어 소수로 나오는 것을 막는다). 판정
// 불가로 number 를 대체했을 때는 onFallback 콜백으로 사유를 알려준다(호출부가 서버 콘솔에만
// 남기고 SSE·화면에는 안 보이게 하기 위해 — 값 자체(number)는 유효하므로 사용자에게 "문제
// 있음"으로 보일 경고를 낼 필요는 없다는 판단, §7 D-2).
export function resolveAxisFormat(axisPlanEntry, spec, catalog, onFallback) {
  const status = axisPlanEntry?.status
  const id = axisPlanEntry?.id ?? spec?.id
  if (status === 'existing') {
    const fixed = EXISTING_AXIS_FORMATS[id]
    if (!fixed) throw new Error(`알 수 없는 기존 축 id="${id}" — EXISTING_AXIS_FORMATS 에 없음`)
    return fixed
  }
  const result = determineAxisFormat(spec, catalog)
  if (result.format) return result.format
  onFallback?.(result.reason)
  return 'number'
}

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
