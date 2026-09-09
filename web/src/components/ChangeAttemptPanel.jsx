function Hex({ v }) {
  if (!v) return <span className="na">—</span>
  return <code className="hex" title={v}>{v.slice(0, 12)}…{v.slice(-6)}</code>
}

const won = (v) => (v == null ? '—' : `${v.toLocaleString('ko-KR')}원`)
const ts = (s) => (s ? new Date(s * 1000).toLocaleString('ko-KR') : '—')

export default function ChangeAttemptPanel({ state, apiEnabled, onAttempt }) {
  const { change, changeHistory, policySnapshot } = state
  const before = change.data?.policy_before ?? policySnapshot
  const after = change.data?.policy_after
  const attempted = change.attempted
  const unchanged = change.data?.policy_unchanged === true
  const rootSame = before && after && before.merkle_root === after.merkle_root
  const budgetSame = before && after && before.total_budget_won === after.total_budget_won

  return (
    <section className="panel">
      <h3>⑤ 정책 변경 시도 · 원장 대조</h3>

      {!apiEnabled && <p className="warn">API 미연결 — 이 단계는 원장 API 가 필요하다.</p>}

      <p className="hint">
        정책 변경 요청을 원장에 기록하고, 등록된 정책은 변경되지 않는다. 기록 대상은
        operator 가 attemptPolicyChange 함수로 제출해 성공한 인증된 변경 요청이며, 외부
        공격이나 노드 밖 행위를 탐지하는 시스템이 아니다.
      </p>

      <button
        type="button"
        className="primary danger"
        disabled={!apiEnabled || change.status === 'pending' || !policySnapshot}
        onClick={onAttempt}
      >
        {change.status === 'pending' ? '제출 중…' : '정책 변경 시도'}
      </button>

      {change.status === 'error' && (
        <p className="err-note">{change.error?.code}: {change.error?.message}</p>
      )}

      {change.data && (
        <div className={unchanged ? 'verdict ok' : 'verdict bad'}>
          {unchanged ? 'policy_unchanged = true' : 'policy_unchanged = false'}
          <div className="verdict-sub">
            root {rootSame ? '동일' : '변경됨'} · 총예산 {budgetSame ? '동일' : '변경됨'} ·
            event_confirmed {String(change.data.event_confirmed)}
          </div>
        </div>
      )}

      <h3 className="mt">(a) 등록된 정책 원본</h3>
      <table className="tbl">
        <tbody>
          <tr><td>merkle_root</td><td><Hex v={before?.merkle_root} /></td></tr>
          <tr><td>총예산</td><td>{won(before?.total_budget_won)}</td></tr>
          <tr><td>등록시각</td><td>{ts(before?.registered_at)}</td></tr>
        </tbody>
      </table>

      <h3 className="mt">(b) 시도된 변경 내용</h3>
      {attempted ? (
        <table className="tbl">
          <tbody>
            <tr>
              <td>attempted_merkle_root</td>
              <td className="diff"><Hex v={attempted.attempted_merkle_root} /></td>
            </tr>
            <tr>
              <td>attempted_total_budget_won</td>
              <td className="diff">{won(attempted.attempted_total_budget_won)}</td>
            </tr>
            <tr><td>reason_hash</td><td><Hex v={attempted.reason_hash} /></td></tr>
          </tbody>
        </table>
      ) : (
        <p className="hint">아직 변경 시도를 제출하지 않았다.</p>
      )}

      {after && (
        <>
          <h3 className="mt">시도 이후 정책 (policy_after)</h3>
          <table className="tbl">
            <tbody>
              <tr>
                <td>merkle_root</td>
                <td className={rootSame ? 'same' : 'diff'}><Hex v={after.merkle_root} /></td>
              </tr>
              <tr>
                <td>총예산</td>
                <td className={budgetSame ? 'same' : 'diff'}>{won(after.total_budget_won)}</td>
              </tr>
              <tr><td>등록시각</td><td>{ts(after.registered_at)}</td></tr>
            </tbody>
          </table>
        </>
      )}

      <h3 className="mt">(c) 변경 시도 이력 ({changeHistory.count})</h3>
      {changeHistory.count === 0 ? (
        <p className="hint">기록된 변경 요청이 없다.</p>
      ) : (
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr><th>blk</th><th>현재 root</th><th>시도 root</th><th>시도 총예산</th></tr>
            </thead>
            <tbody>
              {changeHistory.items.map((it) => (
                <tr key={`${it.tx_hash}-${it.log_index}`}>
                  <td>{it.block_number}</td>
                  <td className="same"><Hex v={it.current_merkle_root} /></td>
                  <td className="diff"><Hex v={it.attempted_merkle_root} /></td>
                  <td className="diff">{won(it.attempted_total_budget_won)}</td>
                </tr>
              ))}
            </tbody>
            <caption className="hint">
              GET /api/policies/{'{id}'}/change-attempts — PolicyChangeAttempted 이벤트
            </caption>
          </table>
        </div>
      )}

      {change.data && (
        <p className="ok-note">
          변경 시도 이후에도 등록 root 가 그대로이므로 기존 proof 로 결제가 계속 동작한다.
          ④ 로 돌아가 다시 결제해 확인하라.
        </p>
      )}
    </section>
  )
}
