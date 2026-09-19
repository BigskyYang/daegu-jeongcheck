// §7 [F](2026-09-20, 라이브 호출 없음): "보고서 숫자는 도구 결과에서만"이라는 원칙은 그대로
// 두고, 그 "도구 결과"의 범위를 모델이 제출한 facts(화면에 보이는 근거 수치 카드)로만 좁혔던
// 게 §1(2026-09-19)에서 9건이 남은 진짜 원인이었다 — 121·각 지명의 "각 N격자"·p25/p75 는
// 도구가 실제로 반환한 값인데 facts 에 안 옮겨졌을 뿐이고, 84는 systemPrompt.js DATA_FACTS 의
// 확인 기준 수치, 10%·1~2 는 get_field_catalog 결과 문구 안의 숫자였다(전부 실측으로 확인,
// docs/AI_PART_STATUS.md §7[F] 참고). 이 테스트는 그 실측을 회귀 테스트로 고정한다: 저장된
// report.live-0918-execute.json 픽스처 + 그 실행에서 실제로 나왔을 도구 결과(aggregate_grids·
// compute_axis·get_field_catalog 를 실제로 재호출해 얻음, recording 자체엔 원시 tool_result 가
// 없어 이렇게 재현했다)를 ctx.toolResultLog 로 구성하면 unmatchedCount 가 9→0 이 되는지, 그리고
// 지어낸 숫자를 하나 넣으면 여전히 정확히 1개로 잡히는지(허용 목록을 넓힌 게 아니라는 증거).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { executeTool } from '../tools/definitions.js'
import { submitReport } from '../tools/submit_report.js'
import { DATA_FACTS } from '../agent/systemPrompt.js'

const FIXTURE_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'report.live-0918-execute.json')
const REPORT_FIXTURE = JSON.parse(readFileSync(FIXTURE_PATH, 'utf-8'))

const AUX_SPEC_BIZ = { id: 'aux_biz_growth', name: '사업체 증가율 (2020→2024)', op: 'growth_rate', a: { fields: ['biz_2024'] }, b: { fields: ['biz_2020'] }, population: 'analysis_target' }
const AUX_SPEC_EMP = { id: 'aux_emp_growth', name: '종사자 증가율 (2020→2024)', op: 'growth_rate', a: { fields: ['emp_2024'] }, b: { fields: ['emp_2020'] }, population: 'analysis_target' }

// §1(2026-09-19) 라이브 실행에서 실제로 이 도구들이 이 순서·조건으로 불렸을 것으로 재구성했다
// (status 로그 "격자 집계 done | 집계 2개", "분석 대상 56격자 · 그룹 41개", facts 의
// source_call_id "agg_rate_tier"/"agg_type_rate"/"agg_5p_dong" 과 정합 — 아래 각 호출 주석 참고).
// recording(execute-2026-09-18T12-16-24-314Z.json)엔 SSE 이벤트만 있고 모델에게 간 원시
// tool_result 는 없어서 완전히 그대로 재현할 수는 없다 — 이 재구성이 실제 실행과 정확히
// 같다고 주장하지 않는다. 다만 각 도구를 "정말로" 실행해 얻은 진짜 결과라, 이 값들이 그 실행의
// 도구 결과로 나올 수 있었다는 것 자체는 실측이다.
function buildToolResultLog() {
  const plan = {
    axes: [
      { id: 'aux_biz_growth', name: '사업체 증가율 (2020→2024)', status: 'new', role: 'descriptive', spec: AUX_SPEC_BIZ, null_rule: '입력 결측 또는 분모 0 이면 null' },
      { id: 'aux_emp_growth', name: '종사자 증가율 (2020→2024)', status: 'new', role: 'descriptive', spec: AUX_SPEC_EMP, null_rule: '입력 결측 또는 분모 0 이면 null' },
    ],
    new_assets: [
      { id: 'aux_biz_growth', kind: 'axis', name: '사업체 증가율', description: 'd', from: ['metrics.biz_2024'] },
      { id: 'aux_emp_growth', kind: 'axis', name: '종사자 증가율', description: 'd', from: ['metrics.emp_2024'] },
    ],
  }
  const ctx = { plan, artifacts: [], axisValues: new Map(), emit: () => {} }

  executeTool('get_field_catalog', { fields: null }, ctx, {}, 't_catalog') // 10%(axis*_class caution) · 1~2(axis2_value caution)
  executeTool('aggregate_grids', { population: 'analysis_target', filter: null, group_by: ['rate_c', 'tier'], measures: [{ op: 'count', field: null, as: 'n' }] }, ctx, {}, 'agg_rate_tier') // 121(rate_c=0,tier=0)
  executeTool('aggregate_grids', { population: 'analysis_target', filter: null, group_by: ['rate_c', 'type_label'], measures: [{ op: 'count', field: null, as: 'n' }] }, ctx, {}, 'agg_type_rate') // 36·20(유형별 5%p 격자 수)
  executeTool('aggregate_grids', { population: 'analysis_target', filter: { rate_c: [0.05] }, group_by: ['adm_dong'], measures: [{ op: 'count', field: null, as: 'n' }] }, ctx, {}, 'agg_5p_dong') // 각 2·3격자(행정동별)
  executeTool('compute_axis', AUX_SPEC_BIZ, ctx, {}, 'axis_biz') // p25 11.7% · p75 6.7%(quantiles)
  executeTool('compute_axis', AUX_SPEC_EMP, ctx, {}, 'axis_emp') // p25 12.4% · p75 9.8%(quantiles)

  return ctx.toolResultLog
}

test('§7[F] aggregate_grids(rate_c×tier) 의 실제 결과에 121(rate_c=0,tier=0)이 있다(실측 확인)', () => {
  const log = buildToolResultLog()
  const entry = log.find((e) => e.call_id === 'agg_rate_tier')
  assert.ok(entry)
  const parsed = JSON.parse(entry.content)
  assert.ok(parsed.rows.some((r) => r.rate_c === 0 && r.tier === 0 && r.n === 121))
})

test('§7[F] aggregate_grids(adm_dong, rate_c=0.05) 의 실제 결과에 "각 2격자"에 해당하는 n:2 항목이 여러 개 있다(실측 확인)', () => {
  const log = buildToolResultLog()
  const entry = log.find((e) => e.call_id === 'agg_5p_dong')
  const parsed = JSON.parse(entry.content)
  assert.equal(parsed.n_rows_used, 56)
  assert.equal(parsed.rows.length, 41)
  assert.ok(parsed.rows.filter((r) => r.n === 2).length >= 10, '산격2동 등 여러 행정동이 n:2 여야 한다')
})

test('§7[F] DATA_FACTS 에 84("Axis 2 값 없음 84격자")가 실제로 있다', () => {
  assert.match(DATA_FACTS, /84격자/)
})

test('§7[F] report.live-0918-execute.json — 실제 도구 결과 + DATA_FACTS 를 대조 풀로 쓰면 §1(2026-09-19)에 남았던 9건이 전부 해소된다(9→0)', () => {
  const toolResultLog = buildToolResultLog()
  const out = submitReport(REPORT_FIXTURE, { toolResultLog, dataFactsText: DATA_FACTS })
  assert.equal(out.ok, true)
  assert.deepEqual(out.warnings, [], `9건이 전부 해소돼야 하는데 남음: ${JSON.stringify(out.warnings)}`)
  assert.equal(out.unmatchedCount, 0)
})

// §7[F] 음성 테스트(지어낸 숫자는 여전히 잡혀야 한다) — 허용 목록을 넓힌 게 아니라 "도구가
// 실제로 낸 값"만 통과시킨다는 것을 확인한다. facts·auxFacts(도구 결과·기준 수치) 어디에도
// 없는 숫자를 markdown 에 하나 심는다.
test('§7[F] 지어낸 숫자(도구 결과·facts·기준 수치 어디에도 없는 값)를 markdown 에 하나 추가하면 여전히 정확히 1건으로 잡힌다', () => {
  const toolResultLog = buildToolResultLog()
  const fabricated = { ...REPORT_FIXTURE, markdown: `${REPORT_FIXTURE.markdown}\n\n지어낸 문장: 이 상권은 실제로 458개 점포가 더 있다.` }
  const out = submitReport(fabricated, { toolResultLog, dataFactsText: DATA_FACTS })
  assert.equal(out.ok, true)
  assert.equal(out.unmatchedCount, 1, `받은 warnings: ${JSON.stringify(out.warnings)}`)
  assert.match(out.warnings[0], /458/)
})

// ---------- definitions.js 의 executeTool 래퍼가 ctx.toolResultLog 를 실제로 채우는지 ----------

test('§7[F] definitions.js executeTool: 도구를 부를 때마다 ctx.toolResultLog 에 {tool, call_id, content} 가 쌓인다', () => {
  const ctx = { artifacts: [], axisValues: new Map(), emit: () => {} }
  executeTool('get_field_catalog', { fields: ['pop_2024'] }, ctx, {}, 'toolu_1')
  executeTool('aggregate_grids', { population: 'analysis_target', filter: null, group_by: [], measures: [{ op: 'count', field: null, as: 'n' }] }, ctx, {}, 'toolu_2')
  assert.equal(ctx.toolResultLog.length, 2)
  assert.equal(ctx.toolResultLog[0].tool, 'get_field_catalog')
  assert.equal(ctx.toolResultLog[0].call_id, 'toolu_1')
  assert.ok(ctx.toolResultLog[0].content.includes('pop_2024'))
})

test('§7[F] definitions.js executeTool: 도구가 예외를 던지면 ctx.toolResultLog 에 안 남는다(실패한 호출은 대조 후보가 아님)', () => {
  const ctx = { artifacts: [], axisValues: new Map(), emit: () => {} }
  assert.throws(() => executeTool('aggregate_grids', { population: 'analysis_target', filter: null, group_by: ['no_such_field'], measures: [{ op: 'count', field: null, as: 'n' }] }, ctx, {}, 'toolu_bad'))
  assert.equal((ctx.toolResultLog ?? []).length, 0)
})
