// docs/AI_HANDOFF.md §7 build_map. execute 전용.
// builtin 레이어 id 는 web/src/layers.js 에 실제로 등록된 것만 허용한다(§6 "FE web/src/layers.js 에
// 이미 있는 것만 쓴다"). axis 레이어는 build_chart 와 마찬가지로 같은 run 의 compute_axis 결과가
// run 메모리(ctx.axisValues)에 있어야 한다 — 없으면 만들 수 없다.

const BUILTIN_LAYER_IDS = new Set(['overview', 'type', 'axis1', 'axis3', 'axis4', 'rate'])

function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function buildMap(input, ctx = {}) {
  const { title, layer } = input ?? {}
  if (!layer) throw new Error('layer 가 필요함')

  if (layer.type === 'builtin') {
    if (!BUILTIN_LAYER_IDS.has(layer.id)) {
      throw new Error(`알 수 없는 builtin 레이어: ${layer.id} (허용: ${[...BUILTIN_LAYER_IDS].join(', ')})`)
    }
    return {
      result: {},
      artifact: { title, layer: { type: 'builtin', id: layer.id }, notes: [] },
    }
  }

  if (layer.type === 'axis') {
    const axisEntry = ctx.axisValues?.get(layer.axis_id)
    if (!axisEntry) {
      throw new Error(`compute_axis 로 먼저 계산되지 않은 축입니다: ${layer.axis_id} (run 메모리에 없음)`)
    }
    const sorted = Object.values(axisEntry.values)
      .filter((v) => v != null)
      .sort((a, b) => a - b)
    const bins = [quantile(sorted, 0.25), quantile(sorted, 0.5), quantile(sorted, 0.75)]
    return {
      result: {},
      artifact: {
        title,
        layer: {
          type: 'axis',
          axis_id: layer.axis_id,
          bins,
          values: axisEntry.values,
          format: axisEntry.format,
          // §4(2026-09-20): unit 은 선택 필드 — axisEntry.unit 이 없으면(대부분의 축) 아예
          // 안 넣는다, undefined 로 채우지 않는다(compute_axis 케이스와 같은 규칙).
          ...(axisEntry.unit ? { unit: axisEntry.unit } : {}),
        },
        notes: [],
      },
    }
  }

  throw new Error(`알 수 없는 layer.type: ${layer.type}`)
}
