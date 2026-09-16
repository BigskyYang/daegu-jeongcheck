// docs/AI_HANDOFF.md §7 submit_plan (plan 단계 마지막). §5 Plan 타입의 필수 필드만 구조 검증한다.
//
// 이것은 web/ai/schema/plan.schema.json (아직 작성되지 않음) 을 대신하는 임시 검증이 아니라,
// 그 스키마가 생기기 전까지 쓸 가벼운 필드 존재·타입 검사다. ajv 기반 완전한 JSON Schema 검증으로
// 나중에 교체해도 이 함수의 반환 모양({ok, errors})은 그대로 맞는다.
// 실패해도 예외를 던지지 않는다 — §10.4 "실패하면 모델에 오류를 돌려 재제출시킨다"를 서버가
// 판단하려면 오류 목록이 그대로 필요하다.

const FIT_VALUES = new Set(['suitable', 'partial', 'substitute', 'unavailable'])
const DECISION_VALUES = new Set(['accept', 'use_substitute', 'exclude'])
const AXIS_STATUS = new Set(['existing', 'new'])
const AXIS_ROLE = new Set(['priority_tier', 'within_type_sort', 'typology', 'descriptive'])
const DELIVERABLE_KIND = new Set(['report', 'chart', 'map', 'table', 'axis'])
const WARNING_LEVEL = new Set(['info', 'caution', 'high'])

const isString = (v) => typeof v === 'string'
const isArray = (v) => Array.isArray(v)
const isBool = (v) => typeof v === 'boolean'

function checkWarnings(warnings, path, errors) {
  if (!isArray(warnings)) {
    errors.push(`${path}.warnings 는 배열이어야 함`)
    return
  }
  warnings.forEach((w, i) => {
    if (!WARNING_LEVEL.has(w?.level)) errors.push(`${path}.warnings[${i}].level 값이 올바르지 않음: ${w?.level}`)
    if (!isString(w?.text)) errors.push(`${path}.warnings[${i}].text 는 문자열이어야 함`)
    if (!isString(w?.evidence)) errors.push(`${path}.warnings[${i}].evidence 는 문자열이어야 함 ("확인 필요" 허용)`)
  })
}

function checkDataNeed(need, i, errors) {
  const path = `data_needs[${i}]`
  if (!isString(need?.id)) errors.push(`${path}.id 가 없음`)
  if (!isString(need?.need)) errors.push(`${path}.need 가 없음`)
  if (!FIT_VALUES.has(need?.fit)) errors.push(`${path}.fit 값이 올바르지 않음: ${need?.fit}`)
  if (!isArray(need?.sources)) errors.push(`${path}.sources 는 배열이어야 함`)
  if (!isString(need?.reason)) errors.push(`${path}.reason 이 없음`)
  checkWarnings(need?.warnings, path, errors)
  if (!isBool(need?.decision_required)) errors.push(`${path}.decision_required 는 boolean 이어야 함`)
  if (!DECISION_VALUES.has(need?.default_decision)) {
    errors.push(`${path}.default_decision 값이 올바르지 않음: ${need?.default_decision}`)
  }
  // §5.1 "적합한 데이터가 없으면(partial·substitute·unavailable) data_request 를 반드시 제시"
  if (need?.fit && need.fit !== 'suitable' && !need?.data_request) {
    errors.push(`${path}.data_request 가 필요함 (fit="${need.fit}")`)
  }
  if (need?.data_request) {
    const dr = need.data_request
    ;['data', 'granularity', 'enables', 'where_to_find'].forEach((k) => {
      if (!isString(dr[k])) errors.push(`${path}.data_request.${k} 가 없음`)
    })
  }
}

function checkAxis(axis, i, errors) {
  const path = `axes[${i}]`
  if (!isString(axis?.id)) errors.push(`${path}.id 가 없음`)
  if (!isString(axis?.name)) errors.push(`${path}.name 이 없음`)
  if (!AXIS_STATUS.has(axis?.status)) errors.push(`${path}.status 값이 올바르지 않음: ${axis?.status}`)
  if (!AXIS_ROLE.has(axis?.role)) errors.push(`${path}.role 값이 올바르지 않음: ${axis?.role}`)
  if (!isString(axis?.formula_display)) errors.push(`${path}.formula_display 가 없음`)
  if (!isString(axis?.null_rule)) errors.push(`${path}.null_rule 이 없음`)
  if (axis?.status === 'new' && !axis?.spec) errors.push(`${path}.spec 가 필요함 (status="new")`)
}

function checkDeliverable(d, i, errors) {
  const path = `deliverables[${i}]`
  if (!isString(d?.id)) errors.push(`${path}.id 가 없음`)
  if (!DELIVERABLE_KIND.has(d?.kind)) errors.push(`${path}.kind 값이 올바르지 않음: ${d?.kind}`)
  if (!isString(d?.title)) errors.push(`${path}.title 이 없음`)
  if (!isString(d?.purpose)) errors.push(`${path}.purpose 가 없음`)
}

export function submitPlan(input) {
  const plan = input?.plan
  const errors = []
  if (!plan) return { ok: false, errors: ['plan 이 없음'] }

  if (plan.schema_version !== 'plan.v1') errors.push(`schema_version 은 "plan.v1" 이어야 함: ${plan.schema_version}`)
  if (!isString(plan.query)) errors.push('query 가 없음')
  if (!isBool(plan.in_scope)) errors.push('in_scope 는 boolean 이어야 함')

  const u = plan.understanding
  ;['summary', 'goal', 'region', 'spatial_unit', 'target_rule', 'time_basis'].forEach((k) => {
    if (!isString(u?.[k])) errors.push(`understanding.${k} 가 없음`)
  })

  if (!isArray(plan.assumptions)) errors.push('assumptions 는 배열이어야 함')
  if (!isArray(plan.data_needs)) errors.push('data_needs 는 배열이어야 함')
  else plan.data_needs.forEach((n, i) => checkDataNeed(n, i, errors))

  if (!isArray(plan.axes)) errors.push('axes 는 배열이어야 함')
  else plan.axes.forEach((a, i) => checkAxis(a, i, errors))

  if (!isArray(plan.deliverables)) errors.push('deliverables 는 배열이어야 함')
  else plan.deliverables.forEach((d, i) => checkDeliverable(d, i, errors))

  if (!isArray(plan.new_assets)) errors.push('new_assets 는 배열이어야 함')
  if (!isArray(plan.out_of_scope)) errors.push('out_of_scope 는 배열이어야 함')
  if (!isArray(plan.execution_steps)) errors.push('execution_steps 는 배열이어야 함')
  if (!isString(plan.caveat_summary)) errors.push('caveat_summary 가 없음')

  // in_scope=false 인데 out_of_scope 가 비어 있으면 왜 범위 밖인지 기록이 없다는 뜻.
  if (plan.in_scope === false && isArray(plan.out_of_scope) && plan.out_of_scope.length === 0) {
    errors.push('in_scope=false 인데 out_of_scope 가 비어 있음')
  }

  return errors.length ? { ok: false, errors } : { ok: true }
}
