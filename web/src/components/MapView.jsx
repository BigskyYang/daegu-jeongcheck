import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet'
import { NONTARGET_STYLE, TARGET_STROKE, SELECT_STYLE } from '../palette.js'

// bbox 로 한 번만 맞춘 뒤 onFitted 로 알린다. invalidateSize 는 호출하지 않는다
// (분수 DPR 환경에서 canvas 렌더러 치수가 깨진다).
function MapController({ bbox, onFitted }) {
  const map = useMap()
  useEffect(() => {
    if (import.meta.env.DEV) window.__map = map
    if (!bbox) return
    map.fitBounds(bbox, { padding: [12, 12] })
    onFitted()
  }, [map, bbox, onFitted])
  return null
}

function LeafletMap({ grids, tByCd, aByCd, layer, showNonTarget, selected, onSelect, bbox, interactive = true }) {
  const [fitKey, setFitKey] = useState(0)
  const handleFitted = useCallback(() => setFitKey((k) => (k === 0 ? 1 : k)), [])

  const styleFn = (feature) => {
    const cd = feature.properties.grid_cd
    const t = tByCd.get(cd)
    if (!t || !t.analysis_target) return NONTARGET_STYLE
    const a = aByCd.get(cd)
    return { ...TARGET_STROKE, ...layer.style, fillColor: layer.colorOf(t, a), fillOpacity: layer.style?.fillOpacity ?? 0.78 }
  }

  const filterFn = (feature) => {
    const t = tByCd.get(feature.properties.grid_cd)
    return t && t.analysis_target ? true : showNonTarget
  }

  const onEachFeature = (feature, lyr) => {
    if (!interactive) return
    const cd = feature.properties.grid_cd
    const t = tByCd.get(cd)
    lyr.on('click', () => onSelect(cd))
    lyr.bindTooltip(cd + (t?.adm_dong ? ` · ${t.adm_dong}` : ''), { sticky: true })
  }

  const selFeature = useMemo(
    () =>
      selected ? grids.features.find((f) => f.properties.grid_cd === selected) ?? null : null,
    [selected, grids],
  )

  return (
    <MapContainer preferCanvas={true} center={[35.83, 128.6]} zoom={11} scrollWheelZoom={interactive}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <GeoJSON
        key={`${layer.id}|${showNonTarget}|${fitKey}`}
        data={grids}
        filter={filterFn}
        style={styleFn}
        onEachFeature={onEachFeature}
        interactive={interactive}
      />
      {selFeature && (
        <GeoJSON key={`sel|${selected}`} data={selFeature} interactive={false} style={SELECT_STYLE} />
      )}
      <MapController bbox={bbox} onFitted={handleFitted} />
    </MapContainer>
  )
}

// Leaflet(canvas) 을 컨테이너가 실제 픽셀 크기를 가진 뒤에만 마운트한다.
// 0폭 상태에서 초기화되면 canvas 렌더러 치수가 어긋나 폴리곤이 안 그려진다.
export default function MapView(props) {
  const ref = useRef(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    let ro
    const check = () => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        setReady(true)
        if (ro) ro.disconnect()
      }
    }
    ro = new ResizeObserver(check)
    ro.observe(el)
    check()
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={ref} className="map-wrap">
      {ready && <LeafletMap {...props} />}
    </div>
  )
}
