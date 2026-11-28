// §7 [E](2026-09-19): formula_display(축의 한글 식 표시)를 서버가 생성한다 — 모델이 쓴 값은
// 신뢰하지 않고 항상 이 파일의 결과로 덮어쓴다(web/ai/tools/submit_plan.js 의 주입 지점 참고).
// plan 조립과 execute artifact 조립이 **같은 함수**(resolveFormulaDisplay)를 쓴다 — 계획서에
// 보여준 식과 실행 결과의 식이 서로 다른 문구로 어긋나는 일이 구조적으로 불가능하다.
//
// - status:"existing"(axis1~4) → 아래 고정 한글 문자열. meta.axis_definitions(field 이름 식,
//   예: "store_cnt / (pop_2024 + emp_2024)")를 그대로 쓰지 않는다 — 그건 필드명 표기지 한글
//   설명이 아니다(지시대로 서버에 별도로 고정한다).
// - status:"new" → AxisSpec(op·a.fields·b.fields)에서 생성한다. 필드 라벨은
//   web/ai/knowledge/data_catalog.json 의 fields[].label 을 쓴다(§7 [E], 51개 필드 전부에
//   붙어 있다 — 애매해서 못 붙인 필드는 없었다, docs/AI_PART_STATUS.md §7[E] 참고). 카탈로그에
//   없는 필드명이 오면(모델이 존재하지 않는 필드를 썼을 가능성) 라벨 대신 필드명 원문을 그대로
//   쓴다 — 이건 계산 자체를 막을 정도의 문제가 아니라 표시 문구만의 문제라 결과를 만드는 걸
//   막지 않는다(compute_axis 자신도 필드 존재를 강제하지 않는다).

// §7 [1]/[3](2026-09-20): data_catalog.json 의 새 라벨(거주인구·음식점 개/폐업 수)과 표현을
// 맞췄다 — pop_* 라벨이 "OOOO년 인구"에서 "OOOO년 거주인구"로 바뀌어 유동인구와 구분되고,
// permit_open_3y/closed_3y 라벨도 "최근 N년 개업/폐업 수"에서 업종 범위를 드러낸
// "최근 N년 음식점 개업/폐업 수"로 바뀌었다(다른 인허가 업종과 혼동 방지).
// §2(2026-09-20): axis2 의 분모(store_cnt_food)는 "최근 3년" 값이 아니다 — 상가정보 '음식'
// 대분류 점포 수(가맹 제외 필터 적용, 현재 시점 스냅샷)다(TYPOLOGY.md §5.3). 분자(개업·폐업
// 수)만 "최근 3년" 창이고 분모는 그 창과 무관한 현재 시점 값이라, 분모에 "최근 3년"을 붙이면
// 틀린 서술이었다 — 뺐다.
export const EXISTING_AXIS_FORMULAS = {
  axis1: '수요 구조 = 2024년 종사자 수 ÷ 2024년 거주인구',
  axis2: '개·폐업 흐름 = (최근 3년 음식점 개업 수 − 최근 3년 음식점 폐업 수) ÷ 음식 점포 수',
  axis3: '경쟁 압력 = 점포 수(유흥·도박·마사지 등 제외) ÷ (2024년 거주인구 + 2024년 종사자 수)',
  axis4: '고정비 부담 = 격자 내 개별공시지가 필지 중앙값(원/㎡)',
}

function labelOf(field, catalog) {
  return catalog?.fields?.[field]?.label ?? field
}

function groupExpr(fields, catalog) {
  const labels = (fields ?? []).map((f) => labelOf(f, catalog))
  return labels.length > 1 ? `(${labels.join(' + ')})` : (labels[0] ?? '?')
}

// AxisSpec(op/a/b) 하나에서 한글 식 문자열을 만든다. compute_axis.js 의 실제 계산 정의와
// 표현을 맞춘다: ratio = a÷b, difference = a−b, growth_rate = (a−b)÷b(=a 를 b 대비 증가율로).
export function generateAxisFormula(spec, catalog) {
  const { op, a, b } = spec ?? {}
  const aExpr = groupExpr(a?.fields, catalog)
  const bExpr = groupExpr(b?.fields, catalog)
  if (op === 'ratio') return `${aExpr} ÷ ${bExpr}`
  if (op === 'difference') return `${aExpr} − ${bExpr}`
  if (op === 'growth_rate') return `(${aExpr} − ${bExpr}) ÷ ${bExpr} (증가율)`
  throw new Error(`generateAxisFormula: 알 수 없는 op: ${op}`)
}

// plan.axes[] 항목 하나(id·status·spec)에서 formula_display 를 정한다 — submit_plan.js(plan
// 제출·재검증 시 항상 주입)와 definitions.js 의 compute_axis case(execute artifact 조립)가
// 둘 다 이 함수를 부른다.
export function resolveFormulaDisplay(axisPlanEntry, catalog) {
  const { id, status, spec } = axisPlanEntry ?? {}
  if (status === 'new') {
    if (!spec) throw new Error(`status="new" 인데 spec 이 없음(id=${id ?? '?'})`)
    return generateAxisFormula(spec, catalog)
  }
  if (status === 'existing') {
    const formula = EXISTING_AXIS_FORMULAS[id]
    if (!formula) throw new Error(`알 수 없는 기존 축 id="${id}" — axis1~4 만 허용됨`)
    return formula
  }
  throw new Error(`알 수 없는 axis.status="${status}"(id=${id ?? '?'})`)
}
