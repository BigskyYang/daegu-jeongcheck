// meta.json 의 limitations 를 항상 읽을 수 있는 위치에 둔다.
export default function Limitations({ meta, apiBase, apiReady }) {
  const items = meta.limitations ?? []
  const asOf = meta.data_as_of ?? {}
  return (
    <details className="panel limits">
      <summary>한계와 전제 ({items.length}) · 데이터 기준일 · API 상태</summary>
      <ul>
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
        <li>
          원장은 정책 변경 요청을 기록하고 등록 정책을 변경하지 않는다. 인증된
          attemptPolicyChange 제출만 기록하며 침입탐지 시스템이 아니다.
        </li>
        <li>캐시백의 소비 이동 효과는 산출하지 않으며 이 화면은 배분만 보여준다.</li>
      </ul>
      <table className="tbl">
        <tbody>
          {Object.entries(asOf).map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
          <tr>
            <td>API base</td>
            <td>{apiBase || <span className="na">VITE_API_BASE_URL 미설정</span>}</td>
          </tr>
          <tr>
            <td>API ready</td>
            <td>
              {apiReady.status === 'ok'
                ? String(apiReady.data?.ready)
                : apiReady.status === 'error'
                  ? `실패 (${apiReady.error?.code})`
                  : apiReady.status}
            </td>
          </tr>
        </tbody>
      </table>
    </details>
  )
}
