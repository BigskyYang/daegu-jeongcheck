// §7 A-1(2026-09-19, FE 합의 — AI_HANDOFF.md §5 예외): submit_plan 도구 호출 전체 경로
// (definitions.js 디스패처 → routes/plan.js → SSE/녹화)를 통해 "정의 안 된 필드만 있으면 지우고
// 통과시킨다"가 실제로 지켜지는지 고정한다.
// - 재제출 횟수(ctx.submitPlanAttempts)에 안 들어가는지
// - 지운 값이 SSE 이벤트·화면(즉 recorded events)에는 전혀 안 나가고, 녹화 파일 최상위
//   stripped_fields 에만 남는지
// 전부 fake/scripted 클라이언트 + 순수 함수 호출로만 검증한다 — 실제 Anthropic API 는 안 부른다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, unlinkSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { executeTool } from '../tools/definitions.js'
import { handlePlan } from '../routes/plan.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'
import { saveRecording, RECORDINGS_DIR } from '../routes/_shared.js'

const MINIMAL_VALID_PLAN = {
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

test('definitions.js submit_plan case: additionalProperties 만 있으면 지우고 통과시키며, ctx.submitPlanAttempts 는 늘리지 않는다', () => {
  const ctx = { submitPlanAttempts: 0 }
  const planWithExtra = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [{ ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '지어낸 필드' }],
  }
  const outcome = executeTool('submit_plan', { plan: planWithExtra }, ctx, {}, 'toolu_1')

  assert.equal(outcome.state, 'done')
  assert.equal(outcome.terminate, true)
  assert.equal(outcome.payload.ok, true)
  assert.equal(outcome.payload.plan.data_needs[0].warnings_note, undefined, '반환된 plan 에는 지워진 필드가 없어야 한다')
  assert.equal(ctx.submitPlanAttempts, 0, '스트립-통과는 재제출 횟수에 넣지 않는다')
  assert.deepEqual(ctx.strippedFields, [{ path: 'data_needs[0].warnings_note', value: JSON.stringify('지어낸 필드') }])

  // SSE/화면으로 나가는 content·detail 에는 지운 값·필드 이름이 전혀 없어야 한다.
  assert.ok(!outcome.content.includes('warnings_note'))
  assert.ok(!outcome.content.includes('지어낸 필드'))
  assert.ok(!outcome.detail.includes('warnings_note'))
  assert.ok(!outcome.detail.includes('지어낸 필드'))
})

test('definitions.js submit_plan case: 진짜 재제출(검증 실패 → 통과)은 지금처럼 시도 횟수에 들어간다', () => {
  const ctx = { submitPlanAttempts: 0 }
  const bad = { ...MINIMAL_VALID_PLAN, in_scope: false, out_of_scope: [] } // 의미 검증 위반
  const first = executeTool('submit_plan', { plan: bad }, ctx, {}, 'toolu_1')
  assert.equal(first.state, 'error')
  assert.equal(ctx.submitPlanAttempts, 1)

  const second = executeTool('submit_plan', { plan: MINIMAL_VALID_PLAN }, ctx, {}, 'toolu_2')
  assert.equal(second.state, 'done')
  assert.equal(ctx.submitPlanAttempts, 2, '정상 재제출은 시도 횟수에 들어가야 한다(스트립 경로가 아니므로)')
})

test('routes/plan.js: 모델이 정의 안 된 필드로 submit_plan 을 불러도 SSE plan 이벤트에는 그 필드가 없고, run_completed 로 정상 종료한다', async () => {
  const planWithExtra = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [{ ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '모델이 지어낸 설명' }],
  }
  const client = createScriptedFakeClient([
    {
      textChunks: ['요청을 이해했습니다. 계획을 준비했습니다.'],
      message: {
        stop_reason: 'tool_use',
        usage: { output_tokens: 10, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        content: [{ type: 'tool_use', id: 't1', name: 'submit_plan', input: { plan: planWithExtra } }],
      },
    },
  ])

  const req = makeFakeReq({ query: 'q', record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, { ANTHROPIC_API_KEY: 'test-key' }, { createClient: () => client })
  const events = res.getEvents()

  const runCompleted = events.find((e) => e.type === 'run_completed')
  assert.ok(runCompleted, `run_completed 가 있어야 한다 (받은 이벤트: ${JSON.stringify(events)})`)
  assert.equal(events.some((e) => e.type === 'error'), false)

  const planEvent = events.find((e) => e.type === 'plan')
  assert.ok(planEvent)
  assert.equal(planEvent.plan.data_needs[0].warnings_note, undefined, 'SSE plan 이벤트에는 지워진 필드가 없어야 한다')

  const fullText = JSON.stringify(events)
  assert.ok(!fullText.includes('모델이 지어낸 설명'), '지운 값이 SSE 이벤트 어디에도 나가면 안 된다')
  assert.ok(!fullText.includes('warnings_note'), '지운 필드 이름이 SSE 이벤트 어디에도 나가면 안 된다')
})

// §7 A-1(AI_HANDOFF.md §11): 녹화 파일 최상위 stripped_fields 는 diagnostics(거부된 필드)와
// 별개의 키이고, extraFieldSightings 가 없어도(=거부 없이 스트립만 있었어도) 나와야 한다.
test('saveRecording: strippedFields 를 넘기면 녹화 파일 최상위 stripped_fields 로 저장된다(diagnostics 와 별개)', () => {
  // 녹화 폴더는 .gitignore 대상이라 새로 받은 저장소에는 없다. saveRecording 도 같은 방식으로 만든다.
  mkdirSync(RECORDINGS_DIR, { recursive: true })
  const before = new Set(readdirSync(RECORDINGS_DIR).filter((f) => f.startsWith('plan-')))
  saveRecording({
    phase: 'plan',
    query: 'q',
    request: { query: 'q', attachments: [] },
    events: [],
    strippedFields: [{ path: 'data_needs[0].warnings_note', value: JSON.stringify('지어낸 필드') }],
  })
  const after = readdirSync(RECORDINGS_DIR).filter((f) => f.startsWith('plan-'))
  const newFile = after.find((f) => !before.has(f))
  assert.ok(newFile, '새 녹화 파일이 생성돼야 한다')
  try {
    const payload = JSON.parse(readFileSync(join(RECORDINGS_DIR, newFile), 'utf-8'))
    assert.deepEqual(payload.stripped_fields, [{ path: 'data_needs[0].warnings_note', value: JSON.stringify('지어낸 필드') }])
    assert.equal(payload.diagnostics, undefined, 'extraFieldSightings 를 안 넘겼으니 diagnostics 는 없어야 한다')
    assert.ok(Array.isArray(payload.events), '.events 는 SSE 재생용으로 그대로 있어야 한다(§3.1)')
  } finally {
    unlinkSync(join(RECORDINGS_DIR, newFile))
  }
})
