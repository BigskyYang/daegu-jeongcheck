// docs/AI_HANDOFF.md §7 submit_plan (plan 단계 마지막), §5 검증 규칙.
//
// 검증은 두 단계다:
// 1. 구조 검증 — web/ai/schema/plan.schema.json 전체를 ajv 로 검증한다. sources[]·substitute·
//    axes[].spec(AxisSpec 의 op/a.fields/b.fields)·out_of_scope[]·execution_steps[]·new_assets[]
//    까지 항목 형태를 전부 본다. 서버 쪽 검증이라 Claude 의 strict 도구 호출과 달리 문법 크기
//    제한을 받지 않는다(submit_plan 자체가 strict:false 인 이유는 web/ai/tools/definitions.js
//    상단 주석 참고).
// 2. 의미 검증 — 스키마로 표현은 되지만(실제로 plan.schema.json 의 allOf 에도 있다) 여기서는
//    일부러 스키마가 아니라 손으로 짠다: data_request 필수 조건처럼 "왜 필요한지"를 에러 메시지에
//    직접 담아야 모델이 재제출 시 정확히 뭘 고칠지 알 수 있다. ajv 의 if/then 위반 메시지는
//    이런 맥락을 못 담는다. 그래서 구조 검증에 쓰는 스키마에서는 allOf(의미 조건)를 지우고
//    ajv 에 넘긴다 — 같은 문제를 두 군데서 다른 말로 보고하는 걸 피하기 위해서다.
//
// 실패해도 예외를 던지지 않는다 — §10.4 "실패하면 모델에 오류를 돌려 재제출시킨다"를 서버가
// 판단하려면 오류 목록이 그대로 필요하다.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import Ajv from 'ajv'
import { loadCatalog } from './get_field_catalog.js'
import { resolveFormulaDisplay } from './axis_formula.js'

const SCHEMA_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'plan.schema.json')

// plan.schema.json 의 allOf(의미 조건)를 재귀적으로 제거해 순수 구조 스키마만 남긴다.
function stripAllOf(node) {
  if (Array.isArray(node)) return node.map(stripAllOf)
  if (node && typeof node === 'object') {
    const out = {}
    for (const [key, value] of Object.entries(node)) {
      if (key === 'allOf') continue
      out[key] = stripAllOf(value)
    }
    return out
  }
  return node
}

let validateStructure = null
function getValidator() {
  if (validateStructure) return validateStructure
  const planSchema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf-8'))
  // verbose: true 로 e.data(실제로 보낸 값)를 받는다 — "값 'X'는 허용되지 않음" 같은 메시지에 쓴다.
  const ajv = new Ajv({ allErrors: true, strict: false, verbose: true })
  validateStructure = ajv.compile(stripAllOf(planSchema))
  return validateStructure
}

// ajv 의 instancePath("/axes/0/spec/op")를 모델이 Plan 을 쓸 때 보는 표기("axes[0].spec.op")로
// 바꾼다 — 같은 표기가 아니면 모델이 지적된 자리를 못 찾고 전체를 다시 쓰는 쪽으로 간다.
function humanizePath(instancePath) {
  if (!instancePath) return '(plan 최상위)'
  return instancePath
    .split('/')
    .filter(Boolean)
    .map((seg) => (/^\d+$/.test(seg) ? `[${seg}]` : `.${seg}`))
    .join('')
    .replace(/^\./, '')
}

// ajv 에러 하나를 "무엇이 왜 틀렸는지"가 바로 보이는 한 문장으로 바꾼다. keyword 별로 실제로
// 고칠 방법이 드러나게 만든다 — 일반 ajv message("must be equal to one of the allowed values")는
// 허용값 목록도 실제로 보낸 값도 안 보여줘서 모델이 다시 스키마 전체를 훑게 만든다.
function humanizeAjvError(e) {
  const path = humanizePath(e.instancePath)
  const sentValue = JSON.stringify(e.data)
  switch (e.keyword) {
    case 'enum':
      return `${path} 의 값 ${sentValue} 는 허용되지 않음. 허용값: ${(e.params.allowedValues ?? []).map((v) => JSON.stringify(v)).join(', ')}`
    case 'const':
      return `${path} 의 값 ${sentValue} 는 ${JSON.stringify(e.params.allowedValue)} 이어야 함`
    case 'type':
      return `${path} 는 ${e.params.type} 이어야 함 (보낸 값: ${sentValue})`
    case 'required':
      return `${path}${path === '(plan 최상위)' ? '' : '.'}${e.params.missingProperty} 가 없음 (필수 필드)`
    case 'additionalProperties':
      return `${path} 에 스키마에 없는 필드 ${JSON.stringify(e.params.additionalProperty)} 가 있음 — 그 필드를 지울 것`
    case 'minItems':
      return `${path} 는 최소 ${e.params.limit}개 항목이 필요함 (보낸 값: ${sentValue})`
    default:
      return `${path} ${e.message}`.trim()
  }
}

// ajv 원본 에러(instancePath·schemaPath·message·params)는 그대로 rawErrors 로 돌려준다 —
// 서버 콘솔 로깅용(web/ai/tools/definitions.js 의 submit_plan 케이스가 찍는다). 모델에게 돌려주는
// errors(문자열)는 사람이 읽을 수 있게 humanizeAjvError 로 바꾼 것이다.
function formatAjvErrors(errors) {
  return (errors ?? []).map(humanizeAjvError)
}

// instancePath("/data_needs/1")를 따라 plan 안의 실제 값을 찾는다. additionalProperties 오류의
// 값 미리보기(아래)에 쓴다 — ajv 는 필드 "이름"만 params.additionalProperty 로 주고 값은 안 준다.
function getAtPath(obj, instancePath) {
  if (!instancePath) return obj
  return instancePath
    .split('/')
    .filter(Boolean)
    .reduce((acc, key) => (acc == null ? acc : acc[/^\d+$/.test(key) ? Number(key) : key]), obj)
}

// §7 A-1(2026-09-19 후속, FE 합의로 방침 변경 — AI_HANDOFF.md §5 예외 참고): ajv 오류가 전부
// additionalProperties 면(submitPlan 의 allowStrip 옵션이 켜져 있을 때만, 아래 stripAdditional
// 참고) 그 필드들을 지우고 조용히 통과시킨다. 그 경로가 아닐 때(다른 오류가 섞였거나 allowStrip
// 이 꺼져 있을 때)는 여전히 거부한다 — "무슨 값이 왜 거부됐는지"는 2026-09-18 warnings_note
// 사고(필드 이름만 로그에 남고 값은 없었다) 이후로 값(앞 300자)까지 rawErrors 에 얹는다. 모델에게
// 보내는 errors(문자열)에는 넣지 않는다(재제출 지시가 길어질 뿐 모델이 이 값을 볼 필요는 없다),
// 서버 콘솔·녹화 파일 진단용.
function rawAjvErrors(errors, plan) {
  return (errors ?? []).map((e) => {
    const base = {
      instancePath: e.instancePath || '(root)',
      schemaPath: e.schemaPath ?? null,
      message: e.message ?? '',
      params: e.params ?? {},
    }
    if (e.keyword === 'additionalProperties' && e.params?.additionalProperty) {
      const parent = getAtPath(plan, e.instancePath)
      const value = parent && typeof parent === 'object' ? parent[e.params.additionalProperty] : undefined
      base.rejectedFieldPreview = { path: `${humanizePath(e.instancePath)}.${e.params.additionalProperty}`, name: e.params.additionalProperty, value: JSON.stringify(value).slice(0, 300) }
    }
    return base
  })
}

// §7 A-1: ajv 에러가 전부 additionalProperties 일 때, plan 의 복제본에서 그 필드들을 지운다.
// - 원본 plan 은 건드리지 않는다(복제본에서만 지운다) — 실패해도 호출부의 input.plan 은 그대로다.
// - ajv 의 전역 removeAdditional 옵션은 쓰지 않는다 — additionalProperties 오류로 지목된 그
//   경로만, 그 필드만 지운다(형 변환·기본값 채우기 없음).
// - 지운 뒤 구조 검증이 다시 실패하면(이론상 없어야 하지만 방어적으로) 스트립을 포기하고 null.
function stripAdditionalProperties(plan, errors, validate) {
  const cleaned = structuredClone(plan)
  const stripped = []
  for (const e of errors) {
    const key = e.params?.additionalProperty
    if (key == null) continue
    const parent = getAtPath(cleaned, e.instancePath)
    if (parent && typeof parent === 'object' && Object.prototype.hasOwnProperty.call(parent, key)) {
      stripped.push({ path: `${humanizePath(e.instancePath)}.${key}`, value: JSON.stringify(parent[key]).slice(0, 300) })
      delete parent[key]
    }
  }
  if (!validate(cleaned)) return null // 방어적 — 지운 뒤에도 구조가 깨지면 스트립 포기
  return { cleaned, stripped }
}

// §7 [E](2026-09-19): formula_display 는 모델이 뭘 쓰든 서버가 덮어쓴다 — 검증(ajv·의미 검사)
// 보다 먼저, plan 의 복제본에서 axes[] 전부를 axis_formula.js 의 resolveFormulaDisplay 로
// 다시 계산해 채운다. plan.schema.json 은 formula_display 를 여전히 required 로 둔다(FE 가
// 받는 최종 Plan 모양은 안 바뀐다) — 모델 쪽 입력 스키마(definitions.js 의 AXIS_PLAN_SCHEMA)
// 에서만 이 필드를 뺐다(§7 [E], 모델이 안 써도 되게). 이 주입은 submit_plan 도구 호출뿐
// 아니라 execute 의 plan 재검증(allowStrip:false 경로)에도 똑같이 적용된다 — "계획서와
// 결과물이 같은 함수를 쓴다"를 모델이 준 원본 plan 을 그대로 믿지 않고 항상 재계산해서
// 구조적으로 보장한다.
//
// axis.status="new" 인데 spec 이 없거나, status="existing" 인데 axis1~4 가 아닌 id 면 formula
// 자체를 계산할 수 없다 — 이때는 예외를 던지지 않고(파일 상단 "실패해도 예외를 던지지 않는다"
// 원칙) 구조 오류로 보고해 재제출시킨다. checkSemantics 의 "new_axis_spec_required" 와 사유가
// 겹칠 수 있는데(새 축에 spec 없음), 이 주입이 검증보다 먼저 실행되므로 보통 여기서 먼저 잡힌다
// — 메시지 문구를 맞춰 뒀다.
function injectFormulaDisplay(plan) {
  if (!Array.isArray(plan?.axes)) return { ok: true, plan } // axes 자체가 배열이 아니면 ajv 가 잡게 둔다
  const catalog = loadCatalog()
  const cloned = structuredClone(plan)
  for (const axis of cloned.axes) {
    if (!axis || typeof axis !== 'object') continue // 항목 타입 오류는 ajv 가 잡게 둔다
    try {
      axis.formula_display = resolveFormulaDisplay(axis, catalog)
    } catch (err) {
      return { ok: false, message: err.message }
    }
  }
  return { ok: true, plan: cloned }
}

const FIT_VALUES = new Set(['suitable', 'partial', 'substitute', 'unavailable'])

// 스키마(구조)로 걸러지지 않는, 필드 간 관계로만 판단되는 조건만 여기서 손으로 본다.
// ajv 에러와 형태를 맞추려고 { instancePath, schemaPath, message, params } 구조로 낸다 —
// schemaPath 는 파일 경로가 아니라 이 조건의 이름(예: "semantic:data_request_required")이다.
function checkSemantics(plan) {
  const errors = []

  ;(plan.data_needs ?? []).forEach((need, i) => {
    // §5.1 "적합한 데이터가 없으면(partial·substitute·unavailable) data_request 를 반드시 제시"
    if (FIT_VALUES.has(need?.fit) && need.fit !== 'suitable' && !need?.data_request) {
      errors.push({
        instancePath: `/data_needs/${i}`,
        schemaPath: 'semantic:data_request_required',
        message: `fit="${need.fit}" 인데 data_request 가 없음`,
        params: { fit: need.fit },
      })
    }
  })

  ;(plan.axes ?? []).forEach((axis, i) => {
    if (axis?.status === 'new' && !axis?.spec) {
      errors.push({
        instancePath: `/axes/${i}`,
        schemaPath: 'semantic:new_axis_spec_required',
        message: 'status="new" 인데 spec 이 없음',
        params: { status: axis?.status },
      })
    }
  })

  if (plan.in_scope === false && Array.isArray(plan.out_of_scope) && plan.out_of_scope.length === 0) {
    errors.push({
      instancePath: '/out_of_scope',
      schemaPath: 'semantic:out_of_scope_required',
      message: 'in_scope=false 인데 out_of_scope 가 비어 있음',
      params: { in_scope: false },
    })
  }

  return errors
}

function formatSemanticErrors(errors) {
  return errors.map((e) => `${humanizePath(e.instancePath)} ${e.message}`.trim())
}

// opts.allowStrip: §7 A-1 예외를 적용할지. submit_plan 도구(모델 출력)에서만 true 로 부른다 —
// execute 가 FE 로부터 받은 plan 을 재검증할 때는 기본값(false)으로 둬 지금처럼 그냥 거부한다
// (AI_HANDOFF.md §5 예외 문단 "이 예외는 submit_plan(모델 출력)에만 적용된다").
export function submitPlan(input, opts = {}) {
  const { allowStrip = false } = opts
  const rawPlan = input?.plan
  if (!rawPlan) return { ok: false, errors: ['plan 이 없음'], rawErrors: [], source: 'missing' }

  const injected = injectFormulaDisplay(rawPlan)
  if (!injected.ok) {
    const err = { instancePath: '/axes', schemaPath: 'server:formula_display_injection', message: injected.message, params: {} }
    return { ok: false, errors: [injected.message], rawErrors: [err], source: 'structure' }
  }
  const plan = injected.plan

  const validate = getValidator()
  if (!validate(plan)) {
    const errors = validate.errors
    const allAdditionalProps = errors.length > 0 && errors.every((e) => e.keyword === 'additionalProperties')
    if (allowStrip && allAdditionalProps) {
      const stripResult = stripAdditionalProperties(plan, errors, validate)
      if (stripResult) {
        const semanticErrors = checkSemantics(stripResult.cleaned)
        if (!semanticErrors.length) {
          return { ok: true, plan: stripResult.cleaned, stripped: stripResult.stripped }
        }
        // 지운 뒤 구조는 통과했지만 의미 검증에서 걸림 — 스트립을 성공으로 보고하지 않는다
        // (전부 지운 채로 통과시키는 게 아니라, 남은 문제를 모델이 고치게 한다).
        return { ok: false, errors: formatSemanticErrors(semanticErrors), rawErrors: semanticErrors, source: 'semantic' }
      }
    }
    // 구조가 깨지면 의미 검증은 의미가 없다(예: data_needs 가 배열이 아니면 .fit 을 볼 수 없다).
    return { ok: false, errors: formatAjvErrors(errors), rawErrors: rawAjvErrors(errors, plan), source: 'structure' }
  }

  const semanticErrors = checkSemantics(plan)
  if (semanticErrors.length) {
    return { ok: false, errors: formatSemanticErrors(semanticErrors), rawErrors: semanticErrors, source: 'semantic' }
  }
  return { ok: true, plan }
}
