// §2(2026-09-19) §6 "보고서 수치 대조"가 실제로 SSE 로 나가는지(단순히 executeTool() 의
// outcome.extraStatus 값만이 아니라, loop.js 를 거쳐 진짜 status 이벤트가 뜨는지) 고정한다.
// AI_FAKE_MODEL 스크립트 스텁 + fake req/res(ai/tests/_http_mocks.js) 로만 검증 — 실제
// Anthropic API·실 HTTP 서버는 안 쓴다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleExecute } from '../routes/execute.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

const MINIMAL_PLAN = {
  schema_version: 'plan.v1',
  query: 'q',
  in_scope: true,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [
    { id: 'n1', need: '필요', fit: 'suitable', sources: [], reason: '이유', warnings: [], decision_required: false, default_decision: 'accept' },
  ],
  axes: [{ id: 'axis1', name: '축', status: 'existing', role: 'typology', formula_display: 'a/b', null_rule: 'r' }],
  deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
  new_assets: [],
  out_of_scope: [],
  execution_steps: [],
  caveat_summary: '요약',
}

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-actually-used' }

function makeMessage({ stopReason, content = [], textChunks }) {
  return {
    textChunks,
    message: {
      stop_reason: stopReason,
      usage: { output_tokens: 10, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      content,
    },
  }
}

async function runSubmitReport({ markdown, facts }) {
  const client = createScriptedFakeClient([
    makeMessage({
      textChunks: ['보고서를 제출합니다.'],
      stopReason: 'tool_use',
      content: [{ type: 'tool_use', id: 't_report', name: 'submit_report', input: { title: '보고서', markdown, facts } }],
    }),
  ])
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV, { createClient: () => client })
  return res.getEvents()
}

test('§2 §6 수치 대조: facts 에 없는 숫자가 markdown 에 있으면 "_facts" status 경고가 뜬다', async () => {
  const events = await runSubmitReport({
    markdown: '분석 대상은 833격자이며 999는 근거 없는 숫자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }],
  })

  assert.deepEqual(events.filter((e) => e.type === 'error'), [])

  const factsStep = events.find((e) => e.type === 'status' && String(e.step?.id ?? '').endsWith('_facts'))
  assert.ok(factsStep, `_facts status 이벤트가 있어야 한다 (받은 이벤트: ${JSON.stringify(events)})`)
  assert.equal(factsStep.step.id, 't_report_facts') // §6: "<submit_report 의 tool_use id>_facts"
  assert.equal(factsStep.step.label, '보고서 수치 대조')
  assert.equal(factsStep.step.state, 'warn')
  // §6 문서 예시 그대로 "근거 수치에 없는 숫자 N개"(개수) — 자리 표시일 뿐 실제 숫자(999)는
  // detail 에 넣지 않는다(§4.3 "detail 에는 도구 결과에서 나온 실제 숫자를 쓴다"는 원칙과
  // 별개로, 여기 detail 은 "무엇이 문제인지"의 개수 요약이다).
  assert.match(factsStep.step.detail, /근거 수치에 없는 숫자 1개/)

  // §6 "submit_report 줄을 갱신하지 말고 새 step 으로 낸다" — submit_report 자신의 메인
  // status(id=t_report, 라벨 "보고서 작성")는 done 그대로여야 한다(warn 으로 되돌리지 않음).
  const mainStep = events.filter((e) => e.type === 'status' && e.step?.id === 't_report')
  assert.ok(mainStep.length > 0)
  assert.equal(mainStep.at(-1).step.state, 'done')

  const runCompleted = events.find((e) => e.type === 'run_completed')
  assert.ok(runCompleted, '수치 대조 경고가 있어도 도구 자체는 성공이므로 run_completed 로 정상 종료돼야 한다')
})

// §1(2026-09-19) 실측 버그 재발 방지: submit_report.js 의 warnings 는 메시지 문자열 0~1개짜리
// 배열이라(몇 개든 한 문장에 다 묶는다), 그 배열 길이를 "숫자 개수"로 쓰면 진짜 개수가 몇 개든
// 전부 "1개"로 나온다 — live execute 2차 시도(2026-09-18)에서 실제로 21개인데 "1개"로 찍히는
// 걸 발견했다. 위 테스트는 우연히 진짜 1개짜리라 이 버그를 못 잡았다 — 2개 이상인 경우로
// 정확한 개수가 나오는지 고정한다.
test('§2 §6 수치 대조: 안 맞는 숫자가 여러 개면 실제 개수가 detail 에 정확히 나온다(1개로 뭉개지지 않음)', async () => {
  const events = await runSubmitReport({
    markdown: '분석 대상은 833격자이며 999와 777은 근거 없는 숫자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }],
  })
  const factsStep = events.find((e) => e.type === 'status' && String(e.step?.id ?? '').endsWith('_facts'))
  assert.ok(factsStep)
  assert.match(factsStep.step.detail, /근거 수치에 없는 숫자 2개/, `실제로는 2개(999, 777)인데 detail=${factsStep.step.detail}`)
})

test('§2 §6 수치 대조: facts 에 있는 숫자만 쓰면 조용하다("_facts" 이벤트 없음)', async () => {
  const events = await runSubmitReport({
    markdown: '분석 대상은 833격자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }],
  })

  assert.deepEqual(events.filter((e) => e.type === 'error'), [])
  const factsStep = events.find((e) => e.type === 'status' && String(e.step?.id ?? '').endsWith('_facts'))
  assert.equal(factsStep, undefined, '수치 대조에 문제가 없으면 "_facts" 이벤트 자체가 없어야 한다(침묵)')

  const runCompleted = events.find((e) => e.type === 'run_completed')
  assert.ok(runCompleted)
})
