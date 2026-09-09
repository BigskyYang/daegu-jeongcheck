import { useCallback, useEffect, useMemo, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import './App.css'
import { loadCore, loadMetrics } from './data.js'
import { buildLayers } from './layers.js'
import MapView from './components/MapView.jsx'
import LayerControl from './components/LayerControl.jsx'
import Legend from './components/Legend.jsx'
import DetailPanel from './components/DetailPanel.jsx'

export default function App() {
  const [core, setCore] = useState(null)
  const [err, setErr] = useState(null)
  const [layerId, setLayerId] = useState('type')
  const [showNonTarget, setShowNonTarget] = useState(false)
  const [selected, setSelected] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [metricsLoading, setMetricsLoading] = useState(false)

  useEffect(() => {
    loadCore()
      .then(setCore)
      .catch((e) => setErr(String(e)))
  }, [])

  const layers = useMemo(() => (core ? buildLayers(core.meta) : []), [core])
  const layer = useMemo(
    () => layers.find((l) => l.id === layerId) ?? layers[0] ?? null,
    [layers, layerId],
  )

  // 활성 레이어의 스와치별 격자수 (analysis_target 만) — 런타임 집계
  const counts = useMemo(() => {
    const acc = {}
    if (!core || !layer) return acc
    for (const t of core.tByCd.values()) {
      if (!t.analysis_target) continue
      const a = core.aByCd.get(t.grid_cd)
      const k = layer.tallyKey ? layer.tallyKey(t, a) : 'null'
      acc[k] = (acc[k] ?? 0) + 1
    }
    return acc
  }, [core, layer])

  // meta.json 의 유형별 격자수와 런타임 집계가 어긋나면 콘솔 경고 (무결성 점검)
  useEffect(() => {
    if (!core || !layer || layer.id !== 'type') return
    const metaCounts = core.meta.counts?.type_counts ?? {}
    for (const [k, v] of Object.entries(metaCounts)) {
      if ((counts[k] ?? 0) !== v) {
        console.warn(`type ${k}: meta=${v} vs runtime=${counts[k] ?? 0}`)
      }
    }
  }, [core, layer, counts])

  const handleSelect = useCallback(
    (cd) => {
      setSelected(cd)
      if (!metrics && !metricsLoading) {
        setMetricsLoading(true)
        loadMetrics()
          .then(setMetrics)
          .catch((e) => console.error('metrics.json 로딩 실패', e))
          .finally(() => setMetricsLoading(false))
      }
    },
    [metrics, metricsLoading],
  )

  if (err) return <div className="fatal">데이터 로딩 실패: {err}</div>
  if (!core || !layer) return <div className="fatal">데이터 불러오는 중…</div>

  const c = core.meta.counts ?? {}
  const sel = selected
    ? {
        t: core.tByCd.get(selected),
        a: core.aByCd.get(selected),
        m: metrics?.get(selected) ?? null,
      }
    : null

  return (
    <div className="app">
      <MapView
        grids={core.grids}
        tByCd={core.tByCd}
        aByCd={core.aByCd}
        layer={layer}
        showNonTarget={showNonTarget}
        selected={selected}
        onSelect={handleSelect}
        bbox={core.bbox}
      />

      <aside className="sidebar">
        <h1>{core.meta.title ?? '대구로페이 상권 지도'}</h1>

        <LayerControl
          layers={layers}
          layerId={layer.id}
          onLayerId={setLayerId}
          showNonTarget={showNonTarget}
          onShowNonTarget={setShowNonTarget}
        />

        <Legend layer={layer} counts={counts} />

        <DetailPanel sel={sel} meta={core.meta} metricsLoading={metricsLoading} />

        <footer className="foot hint">
          schema {core.meta.schema_version} · 격자 {(c.rows ?? 0).toLocaleString('ko-KR')} · 대구{' '}
          {(c.in_daegu ?? 0).toLocaleString('ko-KR')} · 분석대상 {c.analysis_target ?? '?'} · 유형확정{' '}
          {c.classified_target ?? '?'} · 초기로딩 {core.loadMs} ms
        </footer>
      </aside>
    </div>
  )
}
