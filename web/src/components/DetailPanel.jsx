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
      <section className="panel muted">격자를 누르면 격자 코드 · 행정동 · 유형 · 네 축의 값이 표시됩니다.</section>
    )
  }

  const { t, a, m } = sel
  const def = meta.axis_definitions ?? {}
  const classRows = [
    ['1 수요 구조', 'axis1'],
    ['3 경쟁 압력', 'axis3'],
    ['4 고정비 부담', 'axis4'],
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
        <span>압박 등급</span>
        <b>{a?.tier ?? <NA title="정책 비적용 (대구 밖)" />}</b>
      </div>
      <div className="kv">
        <span>추가 캐시백 (정책 C)</span>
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
            <td title={def.axis2}>2 개·폐업 흐름</td>
            <td>{fmt(t.axis2_value)}</td>
            <td>
              {t.axis2_value == null ? (
                <span className="na" title={t.axis2_undefined_reason ?? ''}>
                  미관측
                </span>
              ) : (
                <span title="같은 유형 안에서 최근 3년 순증률 순위 (1위 = 순증률 최고)">
                  유형 내 {t.axis2_rank_in_type ?? <NA />}위 <small>(1위 = 순증 최고)</small>
                </span>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      <h3>
        격자 지표 <span className="hint">SGIS 2024 · 상가정보 · 음식점 인허가</span>
      </h3>
      {!m && metricsLoading && <p className="muted">불러오는 중…</p>}
      {m && (
        <table className="tbl">
          <tbody>
            <tr>
              <td>거주인구 2024</td>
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
              <td>최근 3년 음식점 개업</td>
              <td>{fmt(m.permit_open_3y)}</td>
            </tr>
            <tr>
              <td>최근 3년 음식점 폐업</td>
              <td>{fmt(m.permit_closed_3y)}</td>
            </tr>
            <tr>
              <td>음식점 업력 중앙값(년)</td>
              <td>{fmt(m.permit_age_median)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </section>
  )
}
