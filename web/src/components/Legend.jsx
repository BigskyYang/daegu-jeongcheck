export default function Legend({ layer, counts }) {
  return (
    <section className="panel">
      <h3>범례 · {layer.label}</h3>
      {layer.description && <p className="hint">{layer.description}</p>}
      {layer.threshold != null && (
        <p className="hint">임계값(중앙값): {layer.threshold.toLocaleString('ko-KR')}</p>
      )}
      <ul className="legend">
        {layer.swatches.map((s) => {
          // 8유형 격자수는 meta.json 값(s.count) 우선, 그 외 레이어는 런타임 집계
          const n = s.count ?? counts[String(s.key)] ?? 0
          return (
            <li key={String(s.key)}>
              <i style={{ background: s.color }} />
              <span>{s.label}</span>
              <b>{n.toLocaleString('ko-KR')}</b>
            </li>
          )
        })}
      </ul>
      {layer.footnote && <p className="hint legend-footnote">{layer.footnote}</p>}
    </section>
  )
}
