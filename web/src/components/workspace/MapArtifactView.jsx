import { useCallback, useMemo } from 'react'
import MapView from '../MapView.jsx'
import Legend from '../Legend.jsx'
import DetailPanel from '../DetailPanel.jsx'
import { loadMetrics } from '../../data.js'
import { NULL_COLOR } from '../../palette.js'

const AXIS_PALETTE = ['#e3efe0', '#a8d29c', '#5ea653', '#2f6b3a', '#173f22']

function binLabel(bins, index, format) {
  const f = (v) => (format === 'percent' ? `${Math.round(v * 1000) / 10}%` : v.toLocaleString('ko-KR', { maximumFractionDigits: 4 }))
  if (index === 0) return `${f(bins[0])} 미만`
  if (index === bins.length) return `${f(bins[bins.length - 1])} 이상`
  return `${f(bins[index - 1])} 이상 ${f(bins[index])} 미만`
}

// artifact.layer.type === 'axis' — 서버가 계산한 grid_cd → 값, 구간 경계(bins)로 색칠한다.
function buildAxisLayer(artifact) {
  const { values, bins, format } = artifact.layer
  const classOf = (value) => {
    if (value == null) return null
    const index = bins.findIndex((edge) => value < edge)
    return index < 0 ? bins.length : index
  }
  return {
    id: `artifact:${artifact.id}`,
    label: artifact.title,
    description: artifact.notes?.[0] ?? null,
    threshold: null,
    colorOf: (t) => {
      const index = classOf(values[t.grid_cd])
      return index == null ? NULL_COLOR : AXIS_PALETTE[Math.min(index, AXIS_PALETTE.length - 1)]
    },
    tallyKey: (t) => String(classOf(values[t.grid_cd])),
    swatches: [
      ...Array.from({ length: bins.length + 1 }, (_, index) => ({
        key: index,
        label: binLabel(bins, index, format),
        color: AXIS_PALETTE[Math.min(index, AXIS_PALETTE.length - 1)],
      })),
      { key: null, label: '값 없음 (0 아님)', color: NULL_COLOR },
    ],
  }
}

export default function MapArtifactView({ artifact, maps = [], core, meta, layers, state, dispatch }) {
  const layer = useMemo(() => {
    if (artifact.layer.type === 'builtin') return layers.find((item) => item.id === artifact.layer.id) ?? null
    return buildAxisLayer(artifact)
  }, [artifact, layers])

  const counts = useMemo(() => {
    const acc = {}
    if (!layer) return acc
    for (const t of core.tByCd.values()) {
      if (!t.analysis_target) continue
      const key = layer.tallyKey(t, core.aByCd.get(t.grid_cd))
      acc[key] = (acc[key] ?? 0) + 1
    }
    return acc
  }, [core, layer])

  const handleSelect = useCallback((gridCd) => {
    dispatch({ type: 'SELECT_GRID', gridCd })
    dispatch({ type: 'METRICS_PENDING' })
    loadMetrics()
      .then((metrics) => dispatch({ type: 'METRICS_OK', metrics }))
      .catch(() => dispatch({ type: 'METRICS_FAIL' }))
  }, [dispatch])

  if (!layer) return <p className="doc-empty">지도 레이어를 찾을 수 없습니다: {artifact.layer.id}</p>

  const selected = state.selected
    ? {
        t: core.tByCd.get(state.selected),
        a: core.aByCd.get(state.selected),
        m: state.metrics?.get(state.selected) ?? null,
      }
    : null

  return (
    <div className="map-artifact">
      <div className="map-artifact-map">
        <MapView
          key={artifact.id}
          grids={core.grids}
          tByCd={core.tByCd}
          aByCd={core.aByCd}
          layer={layer}
          showNonTarget={false}
          selected={state.selected}
          onSelect={handleSelect}
          bbox={core.bbox}
          interactive
        />
      </div>
      <aside className="map-artifact-side">
        {maps.length > 1 && (
          <div className="map-layer-list" role="radiogroup" aria-label="지도 레이어">
            {maps.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={item.id === artifact.id}
                className={item.id === artifact.id ? 'is-active' : ''}
                onClick={() => dispatch({ type: 'SET_MAP_LAYER', id: item.id })}
              >
                {item.title}
                {item.layer.type === 'axis' && item.id.startsWith('axismap:') && <small>새 축</small>}
              </button>
            ))}
          </div>
        )}
        <h3>{artifact.title}</h3>
        <Legend layer={layer} counts={counts} />
        {artifact.notes?.length > 0 && (
          <ul className="artifact-notes">
            {artifact.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        )}
        <DetailPanel sel={selected} meta={meta} metricsLoading={state.metricsLoading} />
      </aside>
    </div>
  )
}
