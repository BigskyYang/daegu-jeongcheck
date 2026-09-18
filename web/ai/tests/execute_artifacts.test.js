// §1[1]②③ execute 단계: 도구 결과 → artifact 조립·검증·emit, submit_report 의 §6 수치 대조
// 별도 step. definitions.js 의 executeTool 디스패처(실제 도구 구현 포함)를 통해 검증한다 —
// 실제 Anthropic API 는 부르지 않는다(순수 함수 호출).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '../tools/definitions.js'
import { validateArtifact } from '../tools/validate_artifact.js'

function makeCtx(overrides = {}) {
  const events = []
  return {
    artifacts: [],
    axisValues: new Map(),
    emit: (e) => events.push(e),
    events,
    ...overrides,
  }
}

test('validateArtifact: 최소 유효 report artifact 는 통과한다', () => {
  const artifact = {
    schema_version: 'artifact.v1', id: 'report', kind: 'report', title: 't',
    markdown: 'md', facts: [{ id: 'f1', label: 'l', value: 1, source_call_id: 'c1' }],
  }
  assert.deepEqual(validateArtifact(artifact), artifact)
})

test('validateArtifact: 스키마에 없는 필드가 있으면 던진다(서버 버그 조기 발견)', () => {
  const bad = { schema_version: 'artifact.v1', id: 'report', kind: 'report', title: 't', markdown: 'md', facts: [], extra_field: 1 }
  assert.throws(() => validateArtifact(bad), /artifact\.schema\.json/)
})

test('build_chart: execute 실행 중(ctx.emit 있음)이면 artifact 이벤트를 낸다', () => {
  const ctx = makeCtx()
  const outcome = executeTool(
    'build_chart',
    {
      title: '유형별 격자수', type: 'bar',
      // §1(2026-09-19): build_chart 는 strict:false 지만 ajv 로 구조를 검증한다 — AggregateQuery
      // 의 filter, measure 의 field 는 "required + nullable" 관례(strict 도구 전용 관례였지만
      // 여기 ajv 스키마도 그대로 재사용해서 같은 관례를 따른다)라 명시적으로 null 을 넣어야 한다.
      query: { population: 'analysis_target', filter: null, group_by: ['type_id'], measures: [{ op: 'count', field: null, as: 'grids' }] },
      x: { field: 'type_id', label: '유형' }, y: { field: 'grids', label: '격자 수', unit: null }, series: null,
    },
    ctx, {}, 'toolu_chart1',
  )
  assert.equal(outcome.state, 'done')
  const artifactEvents = ctx.events.filter((e) => e.type === 'artifact')
  assert.equal(artifactEvents.length, 1)
  const artifact = artifactEvents[0].artifact
  assert.equal(artifact.kind, 'chart')
  assert.equal(artifact.schema_version, 'artifact.v1')
  assert.ok(artifact.id.startsWith('chart_toolu_chart1'))
  assert.deepEqual(ctx.artifacts, [artifact]) // ctx.artifacts 에도 쌓인다(녹화·재사용용)
  // source.call_id 는 artifact.schema.json 이 required 로 강제한다 — build_chart.js 자체는
  // 안 채워주므로(원시 함수는 dispatcher 가 감싸기 전 값을 돌려준다) dispatcher 가 채웠는지 확인.
  assert.equal(artifact.source.tool, 'aggregate_grids')
})

test('build_map: builtin 레이어도 정상적으로 artifact 로 조립된다', () => {
  const ctx = makeCtx()
  executeTool('build_map', { title: '지도', layer: { type: 'builtin', id: 'rate' } }, ctx, {}, 'toolu_map1')
  const artifact = ctx.artifacts[0]
  assert.equal(artifact.kind, 'map')
  assert.equal(artifact.layer.type, 'builtin')
})

test('build_table: 격자별 표(ListGridsQuery)도 artifact 로 조립된다', () => {
  const ctx = makeCtx()
  executeTool(
    'build_table',
    { title: '후보', download_name: 'x.csv', query: { population: 'analysis_target', filter: null, columns: ['grid_cd', 'tier'], sort: null, limit: 5 } },
    ctx, {}, 'toolu_table1',
  )
  const artifact = ctx.artifacts[0]
  assert.equal(artifact.kind, 'table')
  assert.equal(artifact.rows.length, 5)
})

// §1(2026-09-19): build_chart/build_map/build_table 은 strict:false 라(oneOf 미지원) 생성
// 시점에 강제되지 않는다 — 서버가 ajv(validateToolInput, web/ai/tools/validate_tool_input.js)로
// 직접 검증한다. 위반하면 던지고(loop.js 가 잡아 tool_result 를 is_error:true 로 모델에
// 돌려준다), 정상 입력은 그대로 통과하는지 고정한다.
test('build_chart: 스키마를 위반한 입력(query 에 없는 필드 group_by2)은 던진다', () => {
  const ctx = makeCtx()
  assert.throws(
    () => executeTool(
      'build_chart',
      {
        title: 't', type: 'bar',
        query: { population: 'analysis_target', filter: null, group_by2: ['type_id'], measures: [{ op: 'count', field: null, as: 'grids' }] },
        x: { field: 'type_id', label: '유형' }, y: { field: 'grids', label: '격자 수', unit: null }, series: null,
      },
      ctx, {}, 'toolu_bad_chart',
    ),
    /build_chart 입력이 스키마를 위반함/,
  )
  assert.equal(ctx.artifacts.length, 0, '검증에 실패하면 artifact 가 만들어지면 안 된다')
})

test('build_map: layer.type 이 builtin/axis 가 아니면 던진다', () => {
  const ctx = makeCtx()
  assert.throws(
    () => executeTool('build_map', { title: 't', layer: { type: 'heatmap', id: 'rate' } }, ctx, {}, 'toolu_bad_map'),
    /build_map 입력이 스키마를 위반함/,
  )
})

test('build_table: 필수 필드(download_name)가 없으면 던진다', () => {
  const ctx = makeCtx()
  assert.throws(
    () => executeTool(
      'build_table',
      { title: 't', query: { population: 'analysis_target', filter: null, columns: ['grid_cd'], sort: null, limit: null } },
      ctx, {}, 'toolu_bad_table',
    ),
    /build_table 입력이 스키마를 위반함/,
  )
})

test('compute_axis: plan 미리보기(ctx.emit 없음)는 artifact 를 만들지 않는다(§10.4)', () => {
  const ctx = { axisValues: new Map() } // emit 없음 — plan 단계 흉내
  const outcome = executeTool(
    'compute_axis',
    { id: 'new_worker_share', name: '근무 인구 비중', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024', 'emp_2024'] }, population: 'analysis_target' },
    ctx, {}, 'toolu_axis_preview',
  )
  assert.ok(outcome.state === 'done' || outcome.state === 'warn')
  assert.equal(ctx.axisValues.get('new_worker_share').values !== undefined, true) // 미리보기 값은 여전히 run 메모리에 남는다(build_chart 등이 재사용)
})

test('compute_axis: execute 실행 중(ctx.emit 있음)이면 plan.axes/new_assets 에서 정의를 가져와 kind:axis artifact 를 낸다', () => {
  const spec = { id: 'aux_worker_share', name: '근무 인구 비중', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024', 'emp_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{
      id: 'aux_worker_share', name: '근무 인구 비중', status: 'new', role: 'descriptive',
      spec, null_rule: '입력 결측 또는 분모 0 이면 null',
    }],
    new_assets: [{ id: 'aux_worker_share', kind: 'axis', name: '근무 인구 비중', description: '설명' }],
  }
  const ctx = makeCtx({ plan })
  const outcome = executeTool('compute_axis', spec, ctx, {}, 'toolu_axis1')
  assert.ok(outcome.state === 'done' || outcome.state === 'warn')
  const artifact = ctx.artifacts[0]
  assert.equal(artifact.kind, 'axis')
  assert.equal(artifact.id, 'aux_worker_share') // AxisSpec.id 를 그대로 쓴다 — plan.axes/new_assets 와 자연히 일치
  // §7 [E](2026-09-19): formula_display 는 이제 plan 에서 그대로 가져오지 않고 axis_formula.js 가
  // spec 에서 한글로 생성한다(모델이 쓴 값은 서버가 덮어쓴다) — web/ai/tests/axis_formula.test.js
  // 에 생성 규칙 자체의 테스트가 있다. 여기서는 "field 이름 그대로가 아니라 한글 라벨로 바뀌어
  // 나온다"는 것만 확인한다.
  assert.match(artifact.formula_display, /2024년 종사자 수/)
  assert.match(artifact.formula_display, /2024년 거주인구/)
  assert.ok(!artifact.formula_display.includes('emp_2024'), '필드명 원문이 아니라 한글 라벨이어야 한다')
  assert.equal(artifact.save.asset_id, 'aux_worker_share')
  assert.equal(artifact.format, 'percent') // op:"ratio" → percent
})

test('compute_axis: execute 중인데 plan.new_assets 에 없는 축이면 던진다(save 는 §6 필수)', () => {
  const ctx = makeCtx({ plan: { axes: [], new_assets: [] } })
  assert.throws(() =>
    executeTool('compute_axis', { id: 'ghost_axis', name: 'x', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }, ctx, {}, 'toolu_ghost'),
  )
})

test('submit_report: facts 대조에 문제 없으면 침묵한다(추가 status 없음)', () => {
  const ctx = makeCtx()
  const outcome = executeTool(
    'submit_report',
    { title: '보고서', markdown: '분석 대상은 833격자다.', facts: [{ id: 'f1', label: '분석 대상', value: 833, unit: '격자', source_call_id: 'c1' }] },
    ctx, {}, 'toolu_report1',
  )
  assert.equal(outcome.terminate, true)
  assert.equal(outcome.extraStatus, undefined)
  const artifact = ctx.artifacts.find((a) => a.kind === 'report')
  assert.ok(artifact)
  assert.equal(artifact.id, 'report')
})

test('submit_report: facts 에 없는 숫자가 있으면 extraStatus 로 별도 알림을 요청한다(§6)', () => {
  const ctx = makeCtx()
  const outcome = executeTool(
    'submit_report',
    { title: '보고서', markdown: '분석 대상은 833격자이며 999는 근거 없는 숫자다.', facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }] },
    ctx, {}, 'toolu_report2',
  )
  assert.equal(outcome.terminate, true) // 도구 자체는 성공 — submit_report 의 메인 상태는 done 그대로
  assert.equal(outcome.state, 'done')
  assert.ok(outcome.extraStatus)
  assert.equal(outcome.extraStatus.suffix, '_facts')
  assert.equal(outcome.extraStatus.state, 'warn')
})
