// §1[1]④ 통합 테스트 — 2026-09-18 live 로 받은 실제 승인 계획(web/ai/recordings/
// plan-2026-09-18T07-18-06-180Z.json)을 입력으로, AI_FAKE_MODEL 스크립트 스텁(agent/fakeClient.js
// 의 createScriptedFakeClient)이 plan.deliverables 대로 도구를 부르고 submit_report 로 끝나는
// 시나리오를 handleExecute() 전체(라우트 → runAgent → executeTool 디스패처 → 실제 도구 구현)로
// 끝까지 돌린다. 실제 Anthropic API 는 전혀 부르지 않는다(스크립트 스텁만 사용, 실 HTTP 서버도
// 안 뜬다 — ai/tests/_http_mocks.js 로 req/res 를 흉내 낸다).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { handleExecute } from '../routes/execute.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

const RECORDING_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings', 'plan-2026-09-18T07-18-06-180Z.json')

function loadRecordedPlan() {
  const recording = JSON.parse(readFileSync(RECORDING_PATH, 'utf-8'))
  const planEvent = recording.events.find((e) => e.type === 'plan')
  if (!planEvent) throw new Error(`${RECORDING_PATH} 에 plan 이벤트가 없음`)
  return planEvent.plan
}

function makeMessage({ stopReason, outputTokens = 10, content = [] }) {
  return {
    stop_reason: stopReason,
    usage: { output_tokens: outputTokens, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    content,
  }
}

function toolUse(id, name, input) {
  return { type: 'tool_use', id, name, input }
}

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-actually-used' }

// 녹화 원본(web/ai/recordings/)은 .gitignore 대상이라 저장소만 받은 환경에는 없다 — 그때는 건너뛴다.
const SKIP_REASON = existsSync(RECORDING_PATH) ? false : '녹화 원본 없음 (web/ai/recordings/ 는 저장소 미포함)'

test('execute 통합: 녹화 plan → 스크립트 스텁이 deliverables 대로 도구를 부르고 submit_report 로 끝난다', { skip: SKIP_REASON }, async () => {
  const plan = loadRecordedPlan()
  assert.equal(plan.deliverables.length, 6) // d_tbl_5p, d_tbl_3p, d_chart_type, d_map_rate, d_axes_aux, d_report

  // plan.axes 에서 새 축 3개의 AxisSpec 을 그대로 재구성한다(모델이 실제로 이렇게 부를 것이다 —
  // execute 단계 compute_axis 입력은 AxisSpec 그 자체다, §7).
  const newAxes = plan.axes.filter((a) => a.status === 'new')
  assert.equal(newAxes.length, 3)

  const client = createScriptedFakeClient([
    // 턴 1: 표 2개(d_tbl_5p, d_tbl_3p) — 병렬(같은 턴, §4.3 묶음 규칙 대상).
    {
      message: makeMessage({
        stopReason: 'tool_use',
        content: [
          toolUse('t_tbl5', 'build_table', {
            title: plan.deliverables[0].title, download_name: '5p.csv',
            query: {
              population: 'analysis_target',
              filter: { type_id: null, tier: null, rate_c: [0.05], axis1_class: null, axis3_class: null, axis4_class: null, adm_dong: null },
              columns: ['grid_cd', 'adm_dong', 'type_label', 'tier', 'rate_c'], sort: null, limit: null,
            },
          }),
          toolUse('t_tbl3', 'build_table', {
            title: plan.deliverables[1].title, download_name: '3p.csv',
            query: {
              population: 'analysis_target',
              filter: { type_id: null, tier: null, rate_c: [0.03], axis1_class: null, axis3_class: null, axis4_class: null, adm_dong: null },
              columns: ['grid_cd', 'adm_dong', 'type_label', 'tier', 'rate_c'], sort: null, limit: null,
            },
          }),
        ],
      }),
    },
    // 턴 2: 차트(d_chart_type) + 지도(d_map_rate) — 병렬, 다른 도구.
    {
      message: makeMessage({
        stopReason: 'tool_use',
        content: [
          toolUse('t_chart', 'build_chart', {
            title: plan.deliverables[2].title, type: 'stacked_bar',
            query: { population: 'analysis_target', filter: null, group_by: ['type_label', 'rate_c'], measures: [{ op: 'count', field: null, as: 'grids' }] },
            x: { field: 'type_label', label: '유형' }, y: { field: 'grids', label: '격자 수', unit: null }, series: { field: 'rate_c', label: '캐시백 구간' },
          }),
          toolUse('t_map', 'build_map', {
            title: plan.deliverables[3].title, layer: { type: 'builtin', id: 'rate' },
          }),
        ],
      }),
    },
    // 턴 3: 보조 축 3개(d_axes_aux) — plan.axes 에 예고된 그대로 병렬 호출(§4.3 "compute_axis ×3" 묶음 예시).
    {
      message: makeMessage({
        stopReason: 'tool_use',
        content: newAxes.map((a, i) => toolUse(`t_axis${i}`, 'compute_axis', a.spec)),
      }),
    },
    // 턴 4(마지막): 설명 텍스트 + submit_report. facts 에 없는 숫자를 markdown 에 안 써서
    // §6 수치 대조가 조용히 통과하는 걸 이 시나리오의 "정상 종료" 기준으로 삼는다(경고 케이스는
    // execute_artifacts.test.js 에서 이미 별도로 확인함).
    {
      textChunks: ['우선 검토 후보를 표·그래프·지도와 보조 축으로 정리했습니다.'],
      message: makeMessage({
        stopReason: 'tool_use',
        content: [
          toolUse('t_report', 'submit_report', {
            title: plan.deliverables[5].title,
            markdown: '요청하신 우선 검토 후보를 표·그래프·지도로 정리하고, 후보가 나아지는 중인지 볼 보조 축을 추가했습니다. 배분 결과는 바꾸지 않았습니다.',
            facts: [],
          }),
        ],
      }),
    },
  ])

  const req = makeFakeReq({ plan, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV, { createClient: () => client })

  const events = res.getEvents()
  const errors = events.filter((e) => e.type === 'error')
  assert.deepEqual(errors, [], `오류 없이 끝나야 한다 (받은 오류: ${JSON.stringify(errors)})`)

  assert.equal(client.callCount(), 4, '스크립트대로 4턴만 불렸어야 한다(추가 재시도·넛지 없이)')

  const runCompleted = events.find((e) => e.type === 'run_completed')
  assert.ok(runCompleted, 'run_completed 가 있어야 한다')
  assert.equal(runCompleted.phase, 'execute')

  // deliverables 6개 = artifact 6개(표 2 + 차트 1 + 지도 1 + 축 3개가 §5.2 "축마다 artifact
  // 하나씩"이라 3개 + 보고서 1 = 8개). §5.2 "deliverable 개수와 artifact 개수는 축에서만 1:N".
  const artifactEvents = events.filter((e) => e.type === 'artifact')
  assert.equal(artifactEvents.length, 8)
  const kinds = artifactEvents.map((e) => e.artifact.kind).sort()
  assert.deepEqual(kinds, ['axis', 'axis', 'axis', 'chart', 'map', 'report', 'table', 'table'])

  // 축 artifact 의 id 가 plan.axes/new_assets 의 id 와 정확히 일치하는지 — save 정보가 제대로
  // 연결됐다는 증거.
  const axisIds = artifactEvents.filter((e) => e.artifact.kind === 'axis').map((e) => e.artifact.id).sort()
  assert.deepEqual(axisIds, newAxes.map((a) => a.id).sort())

  // message_delta — §1(2026-09-19) "제출 도구를 처음 부르는 턴에서만" 규칙이 execute 에도
  // 그대로 적용되는지(loop.js 공용이므로 당연히 되어야 한다, 복사 아님).
  const deltas = events.filter((e) => e.type === 'message_delta')
  assert.equal(deltas.length, 1)
  assert.equal(deltas[0].text, '우선 검토 후보를 표·그래프·지도와 보조 축으로 정리했습니다.')

  // §6 수치 대조: markdown 에 근거 없는 숫자가 없으므로 "_facts" 경고 줄이 없어야 한다(침묵).
  assert.equal(events.some((e) => e.type === 'status' && String(e.step?.id ?? '').endsWith('_facts')), false)
})
