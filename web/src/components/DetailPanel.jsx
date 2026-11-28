// null = "미관측/비적용" — 0 과 구분해서 표시
function NA({ title }) {
  return (
    <span className="na" title={title ?? '미관측/비적용 (0 아님)'}>
      —
    </span>
  )
}

function fmt(v) {
  if (v == null) return <NA />
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return v.toLocaleString('ko-KR')
    return Math.abs(v) >= 100 ? Math.round(v).toLocaleString('ko-KR') : v.toPrecision(3)
  }
  return v
}

export default function DetailPanel({ sel, meta, metricsLoading }) {
  if (!sel || !sel.t) {
    return (
      <section className="panel muted">격자를 클릭하면 grid_cd · 유형 · 4축 · 행정동이 표시됩니다.</section>
    )
  }

  const { t, a, m } = sel
  const def = meta.axis_definitions ?? {}
  const classRows = [
    ['축1', 'axis1'],
    ['축3', 'axis3'],
    ['축4', 'axis4'],
  ]

  return (
    <section className="panel detail">
      <h2>{t.grid_cd}</h2>

      <div className="kv">
        <span>행정동</span>
        <b>{t.adm_dong ?? <NA />}</b>
      </div>
      <div className="kv">
        <span>유형</span>
        <b>
          {t.type_id == null
            ? '유형 미확정 (SGIS 결측)'
            : `${t.type_id}. ${t.type_label}`}
        </b>
      </div>
      <div className="kv">
        <span>tier</span>
        <b>{a?.tier ?? <NA title="정책 비적용 (대구 밖)" />}</b>
      </div>
      <div className="kv">
        <span>캐시백률 rate_c</span>
        <b>
          {a?.rate_c == null ? (
            <NA title="정책 비적용" />
          ) : (
            `+${(a.rate_c * 100).toFixed(0)}%p`
          )}
        </b>
      </div>

      <table className="tbl">
        <thead>
          <tr>
            <th>축</th>
            <th>값</th>
            <th>등급</th>
          </tr>
        </thead>
        <tbody>
          {classRows.map(([label, key]) => (
            <tr key={key}>
              <td title={def[key]}>{label}</td>
              <td>{fmt(t[`${key}_value`])}</td>
              <td>{t[`${key}_class`] ?? <NA />}</td>
            </tr>
          ))}
          <tr>
            <td title={def.axis2}>축2</td>
            <td>{fmt(t.axis2_value)}</td>
            <td>
              {t.axis2_value == null ? (
                <span className="na" title={t.axis2_undefined_reason ?? ''}>
                  미관측
                </span>
              ) : (
                <>순위 {t.axis2_rank_in_type ?? <NA />}</>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      <h3>
        격자 지표 <span className="hint">metrics.json · 클릭 시 지연 로딩</span>
      </h3>
      {!m && metricsLoading && <p className="muted">불러오는 중…</p>}
      {m && (
        <table className="tbl">
          <tbody>
            <tr>
              <td>인구 2024</td>
              <td>{fmt(m.pop_2024)}</td>
            </tr>
            <tr>
              <td>사업체 2024</td>
              <td>{fmt(m.biz_2024)}</td>
            </tr>
            <tr>
              <td>종사자 2024</td>
              <td>{fmt(m.emp_2024)}</td>
            </tr>
            <tr>
              <td>점포 수</td>
              <td>{fmt(m.store_cnt)}</td>
            </tr>
            <tr>
              <td>개업 3y</td>
              <td>{fmt(m.permit_open_3y)}</td>
            </tr>
            <tr>
              <td>폐업 3y</td>
              <td>{fmt(m.permit_closed_3y)}</td>
            </tr>
            <tr>
              <td>업력 중앙값(년)</td>
              <td>{fmt(m.permit_age_median)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </section>
  )
}
