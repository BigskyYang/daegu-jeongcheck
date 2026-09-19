// docs/AI_HANDOFF.md §7 compute_axis. plan(미리보기)·execute 공용.
// 새 축은 ratio/difference/growth_rate 한 연산만 — 가중합·복합 점수 금지.
// 입력 필드 중 하나라도 null 이면 결과 null(사유 "입력 결측"). 분모 합이 0 이면 null(사유 "분모 0").
// 0 으로 채우지 않는다.
//
// 반환값은 { result, artifact } 두 부분이다.
// - result: Claude 에게 그대로 돌려줄 짧은 요약(§7 출력 열과 동일한 모양). 격자별 값은 없다.
// - artifact: execute 단계에서 kind:"axis" artifact 를 조립할 때 쓸 values(grid_cd→값).
//   §7 "compute_axis 결과는 실행(run) 메모리에만 둔다" — 이 값을 파일로 쓰지 않는다.
//   build_chart/build_map 이 같은 축을 다시 쓸 때는 이 artifact.values 를 ctx.axisValues 에
//   넣어 넘겨줘야 한다(그 두 도구의 파일 상단 주석 참고).

import { loadData } from '../data/load.js'

const POPULATIONS = {
  analysis_target: (r) => r.analysis_target === true,
  in_daegu: (r) => r.in_daegu === true,
}

const OPS = new Set(['ratio', 'difference', 'growth_rate'])

function sumFields(row, fields) {
  let total = 0
  for (const f of fields) {
    const v = row[f]
    if (v == null) return null
    total += v
  }
  return total
}

function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function computeAxis(spec) {
  const { id, op, a, b, population } = spec ?? {}
  if (!OPS.has(op)) throw new Error(`새 축은 ratio/difference/growth_rate 만 허용됨: ${op}`)
  const popFn = POPULATIONS[population]
  if (!popFn) throw new Error(`compute_axis 의 population 은 analysis_target|in_daegu 만 허용됨: ${population}`)
  if (!a?.fields?.length || !b?.fields?.length) throw new Error('a.fields, b.fields 는 최소 1개 필요함')

  const { joined } = loadData()
  const values = {}
  const nullReasons = {}

  for (const row of joined.values()) {
    if (!popFn(row)) continue
    const aVal = sumFields(row, a.fields)
    const bVal = sumFields(row, b.fields)
    let value = null
    let reason = null
    if (aVal == null || bVal == null) {
      reason = '입력 결측'
    } else if (op !== 'difference' && bVal === 0) {
      reason = '분모 0'
    } else {
      value = op === 'ratio' ? aVal / bVal : op === 'growth_rate' ? (aVal - bVal) / bVal : aVal - bVal
    }
    values[row.grid_cd] = value
    if (reason) nullReasons[reason] = (nullReasons[reason] ?? 0) + 1
  }

  const sorted = Object.values(values)
    .filter((v) => v != null)
    .sort((x, y) => x - y)
  const n = sorted.length
  const n_null = Object.keys(values).length - n

  return {
    result: {
      axis_id: id,
      n,
      n_null,
      null_reasons: nullReasons,
      quantiles: {
        p10: quantile(sorted, 0.1),
        p25: quantile(sorted, 0.25),
        p50: quantile(sorted, 0.5),
        p75: quantile(sorted, 0.75),
        p90: quantile(sorted, 0.9),
      },
    },
    artifact: { values },
  }
}
