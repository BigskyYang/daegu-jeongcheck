// 지도 탭에 올릴 레이어 목록: AI 의 map 결과물 + 지도 결과물이 없는 새 축.

// 새 축은 지도 결과물이 따로 없어도 지도 레이어로 볼 수 있게 만든다(구간 = 25·50·75% 분위수).
export function mapLayersOf(artifacts) {
  const maps = artifacts.filter((item) => item.kind === 'map')
  const axisMaps = artifacts
    .filter((item) => item.kind === 'axis' && !maps.some((map) => map.layer.axis_id === item.spec?.id))
    .map((axis) => {
      const q = axis.stats?.quantiles ?? {}
      const bins = [...new Set([q.p25, q.p50, q.p75].filter((v) => v != null))].sort((a, b) => a - b)
      return {
        id: `axismap:${axis.id}`,
        kind: 'map',
        title: axis.title,
        layer: { type: 'axis', axis_id: axis.spec?.id, bins, values: axis.values, format: axis.format, unit: axis.unit },
        notes: ['구간 경계 = 분석 대상 격자의 25·50·75% 분위수', ...(axis.notes ?? [])],
      }
    })
  return [...maps, ...axisMaps]
}

export const mapIdForAxis = (axis, artifacts) =>
  artifacts.find((item) => item.kind === 'map' && item.layer.axis_id === axis.spec?.id)?.id ?? `axismap:${axis.id}`
