export default function LayerControl({
  layers,
  layerId,
  onLayerId,
  showNonTarget,
  onShowNonTarget,
}) {
  return (
    <section className="panel">
      <h3>레이어</h3>
      <div className="seg">
        {layers.map((l) => (
          <button
            key={l.id}
            type="button"
            className={l.id === layerId ? 'on' : ''}
            onClick={() => onLayerId(l.id)}
          >
            {l.label}
          </button>
        ))}
      </div>
      <label className="chk">
        <input
          type="checkbox"
          checked={showNonTarget}
          onChange={(e) => onShowNonTarget(e.target.checked)}
        />
        비대상 격자 표시 (analysis_target=false, 기본 off)
      </label>
    </section>
  )
}
