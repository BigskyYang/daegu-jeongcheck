// docs/AI_HANDOFF.md §6 artifact.v1 검증. execute 단계에서 서버가 조립한 artifact 를
// `artifact` 이벤트로 내보내기 직전에 이 검증을 거친다(web/ai/tools/definitions.js 의 execute
// 전용 case 들이 부른다).
//
// submit_plan.js 와 달리 "실패하면 재제출" 흐름이 없다 — artifact 는 모델이 아니라 서버가
// 만든다(§6 "서버가 도구 결과로 artifact를 조립해 emit 한다"). 검증에 실패했다는 것은 우리
// 조립 코드에 버그가 있다는 뜻이라, 조용히 넘기지 않고 바로 throw 해서 개발 중에 드러나게 한다.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import Ajv from 'ajv'

const SCHEMA_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'artifact.schema.json')

let validate = null
function getValidator() {
  if (validate) return validate
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf-8'))
  const ajv = new Ajv({ allErrors: true, strict: false, verbose: true })
  validate = ajv.compile(schema)
  return validate
}

// 성공하면 artifact 를 그대로 돌려준다(체이닝 편의). 실패하면 던진다.
export function validateArtifact(artifact) {
  const fn = getValidator()
  if (!fn(artifact)) {
    const detail = (fn.errors ?? [])
      .map((e) => `${e.instancePath || '(root)'} ${e.message}`)
      .join('; ')
    throw new Error(`[jungcheck-ai] 서버가 조립한 artifact 가 artifact.schema.json 을 위반함(서버 버그): ${detail}`)
  }
  return artifact
}
