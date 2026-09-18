// §1[1]① routes/execute.js 의 §10.4 실행 차단·decisions 검증·plan 재검증을 실제 HTTP 소켓 없이
// 검증한다(ai/tests/_http_mocks.js). 이 테스트들은 전부 모델을 부르기 전에 끝나야 하는
// 경로라 AI_FAKE_MODEL 조차 필요 없다 — 실제 Anthropic API 는 물론 불리지 않는다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleExecute } from '../routes/execute.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

// 모델을 실제로 부르지 않고 "여기까지 도달했다"만 확인하는 스텁 — finalMessage() 가 즉시
// end_turn(도구 호출 없음)으로 끝나 루프가 바로 종료된다. 실제 Anthropic API 는 안 부른다.
function makeNoopStubClient() {
  let calls = 0
  return {
    client: {
      messages: {
        stream() {
          calls++
          return {
            on() {},
            finalMessage: () => Promise.resolve({
              stop_reason: 'end_turn',
              usage: { output_tokens: 1, input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
              content: [],
            }),
          }
        },
      },
    },
    callCount: () => calls,
  }
}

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

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-actually-used-in-these-tests' }

test('execute: plan 재검증 실패(§4.1)면 모델을 부르지 않고 즉시 validation 오류를 낸다', async () => {
  const badPlan = { ...MINIMAL_PLAN, data_needs: undefined }
  const req = makeFakeReq({ plan: badPlan, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV)
  const events = res.getEvents()
  const error = events.find((e) => e.type === 'error')
  assert.ok(error, `error 이벤트가 있어야 한다 (받은 이벤트: ${JSON.stringify(events)})`)
  assert.equal(error.code, 'validation')
  assert.equal(error.retryable, false)
})

test('execute: decisions 에 모르는 need_id 가 있으면 validation 오류', async () => {
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: { no_such_need: 'accept' }, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV)
  const error = res.getEvents().find((e) => e.type === 'error')
  assert.equal(error?.code, 'validation')
  assert.match(error.message, /no_such_need/)
})

test('execute: decisions 값이 accept/use_substitute/exclude 가 아니면 validation 오류', async () => {
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: { n1: 'maybe' }, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV)
  const error = res.getEvents().find((e) => e.type === 'error')
  assert.equal(error?.code, 'validation')
})

test('execute: §10.4 fit=unavailable 인 data_need 가 exclude 되면 모델 호출 전에 차단한다', async () => {
  const plan = {
    ...MINIMAL_PLAN,
    data_needs: [
      {
        id: 'n_footfall', need: '유동인구', fit: 'unavailable', sources: [], reason: '자료 없음',
        warnings: [], decision_required: true, default_decision: 'exclude',
        data_request: { data: 'd', granularity: 'g', enables: 'e', where_to_find: '확인 필요' },
      },
    ],
  }
  const req = makeFakeReq({ plan, decisions: { n_footfall: 'exclude' }, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV)
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'status'), false, '모델을 부르기 전에 막혀야 하므로 status 이벤트가 없어야 한다')
  const error = events.find((e) => e.type === 'error')
  assert.equal(error?.code, 'validation')
  assert.equal(error?.retryable, false)
  assert.match(error.message, /유동인구/) // §10.4 "mock 과 같은 문구" — 실제 차단된 need 이름이 들어간다
})

test('execute: 같은 need 가 exclude 가 아니라 use_substitute 면 차단하지 않고 모델까지 진행한다', async () => {
  const plan = {
    ...MINIMAL_PLAN,
    data_needs: [
      {
        id: 'n_footfall', need: '유동인구', fit: 'unavailable', sources: [], reason: '자료 없음',
        warnings: [], decision_required: true, default_decision: 'exclude',
        data_request: { data: 'd', granularity: 'g', enables: 'e', where_to_find: '확인 필요' },
      },
    ],
  }
  const stub = makeNoopStubClient()
  const req = makeFakeReq({ plan, decisions: { n_footfall: 'use_substitute' }, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV, { createClient: () => stub.client })
  // 스텁이 매번 도구 호출 없이 end_turn 을 내서 loop.js 의 넛지(§10.4, maxNudges:1)가 한 번
  // 더 불러 총 2회가 된다 — 여기서 확인하려는 건 "0회(=차단)가 아니다"이므로 충분하다.
  assert.equal(stub.callCount(), 2, '차단되지 않고 실제로 모델(스텁) 을 불렀어야 한다')
  const events = res.getEvents()
  assert.equal(events.some((e) => e.code === 'validation' && e.retryable === false && /유동인구/.test(e.message ?? '')), false)
})
