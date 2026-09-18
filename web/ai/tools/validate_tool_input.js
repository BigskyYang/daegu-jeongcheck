// §1(2026-09-19) strict:false 도구(§7 예외 — submit_plan 이 원조, build_chart/build_map/
// build_table 이 2026-09-18 live 실측으로 추가됨: Anthropic strict 스키마가 'oneOf'를 지원하지
// 않는다, "tools.3.custom: Schema type 'oneOf' is not supported")는 생성 시점에 강제되지 않는다
// — 그래서 서버가 손으로 검증한다. submit_plan 은 별도 파일(submit_plan.js)에서 구조+의미
// 검증을 다 하지만, 이 세 도구는 구조 검증만 필요하다(의미 조건이 없다 — query 가 어느 형태든
// 그 자체로 완결된 입력이다) — 그래서 TOOL_DEFINITIONS[name].input_schema 를 그대로 ajv 로
// 돌리는 범용 함수 하나로 충분하다. 스키마를 복사하지 않고 definitions.js 에 있는 걸 그대로
// 참조한다 — 도구 스키마가 바뀌면 검증도 자동으로 같이 바뀐다.

import Ajv from 'ajv'

const ajv = new Ajv({ allErrors: true, strict: false, verbose: true })
const validators = new Map()

function getValidator(name, schema) {
  if (!validators.has(name)) {
    validators.set(name, ajv.compile(schema))
  }
  return validators.get(name)
}

// 성공하면 { ok: true }, 실패하면 { ok: false, errors: string[] } — 모델에게 그대로 돌려줄 수
// 있는 사람이 읽는 문장으로 만든다(submit_plan.js 의 humanizeAjvError 와 같은 발상, 다만 여기는
// 의미 조건이 없어 훨씬 간단하다).
export function validateToolInput(name, schema, input) {
  const validate = getValidator(name, schema)
  if (validate(input)) return { ok: true, errors: [] }
  const errors = (validate.errors ?? []).map((e) => {
    const path = e.instancePath || '(root)'
    return `${path} ${e.message}`.trim()
  })
  return { ok: false, errors }
}
