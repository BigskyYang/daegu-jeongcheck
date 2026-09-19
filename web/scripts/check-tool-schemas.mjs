#!/usr/bin/env node
// §3(2026-09-19) live 실행 전 사전 점검. `/v1/messages/count_tokens` 는 과금되지 않고 모델
// 응답도 생성하지 않지만, Anthropic 이 요청을 "만들 수 있는지"는 실제로 검증한다 — 2026-09-18
// live execute 1차 시도가 걸렸던 "tools.N.custom: additionalProperties must be explicitly set to
// false" 류의 도구 스키마 오류가 여기서도 그대로 재현되는지 확인하는 게 이 스크립트의 목적이다.
// 재현되면 이 스크립트만으로 실제 생성 요청(과금) 전에 스키마 문제를 잡을 수 있다는 뜻이다.
//
// 사용: web/ 에서 `node scripts/check-tool-schemas.mjs` (ANTHROPIC_API_KEY 는 .env.local 에서
// 직접 읽는다 — Vite 의존 없이 이 스크립트 단독으로 돈다).

import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { SYSTEM_PROMPT } from '../ai/agent/systemPrompt.js'
import { PLAN_TOOL_DEFINITIONS, EXECUTE_TOOL_DEFINITIONS } from '../ai/tools/definitions.js'

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

function loadEnvLocal() {
  const path = join(WEB_DIR, '.env.local')
  if (!existsSync(path)) return {}
  const env = {}
  for (const line of readFileSync(path, 'utf-8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return env
}

async function checkPhase(client, label, tools) {
  // cache_control 이 마지막 도구·system 블록에 붙어 있는데, count_tokens 는 실제 캐시 적중
  // 여부를 재지 않으므로(문서화된 동작은 아니지만 과금되지 않는 조회성 엔드포인트다) 그대로
  // 넘겨도 안전하다 — 실제 runAgent 호출과 최대한 같은 모양으로 보낸다.
  try {
    const result = await client.messages.countTokens({
      model: 'claude-opus-5',
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      tools,
      messages: [{ role: 'user', content: '점검용 핑' }],
    })
    console.log(`✅ ${label}: 통과 — input_tokens=${result.input_tokens}`)
    return true
  } catch (err) {
    console.error(`❌ ${label}: 실패`)
    console.error(`   ${err?.message ?? err}`)
    return false
  }
}

async function main() {
  const env = { ...loadEnvLocal(), ...process.env }
  const apiKey = env.ANTHROPIC_API_KEY
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY 가 없습니다 (web/.env.local 확인).')
    process.exit(2)
  }
  const client = new Anthropic({ apiKey })

  const planOk = await checkPhase(client, 'plan (PLAN_TOOL_DEFINITIONS)', PLAN_TOOL_DEFINITIONS)
  const executeOk = await checkPhase(client, 'execute (EXECUTE_TOOL_DEFINITIONS)', EXECUTE_TOOL_DEFINITIONS)

  if (!planOk || !executeOk) {
    console.error('\n하나 이상의 도구 목록이 Anthropic API 에 거부됐습니다 — live 실행 전에 고칠 것.')
    process.exit(1)
  }
  console.log('\n둘 다 통과 — live 실행으로 넘어가도 된다(도구 스키마 자체는 문제없음, 모델의 실제 판단·출력은 별개).')
}

main()
