function Hex({ v }) {
  if (!v) return <span className="na">—</span>
  return <code className="hex" title={v}>{v.slice(0, 10)}…{v.slice(-6)}</code>
}

function ts(sec) {
  if (!sec) return '—'
  return new Date(sec * 1000).toLocaleString('ko-KR')
}

export default function RegisterPanel({ state, apiEnabled, onRegister }) {
  const { register, policySnapshot, manifest } = state
  const m = manifest.data

  return (
    <section className="panel">
      <h3>③ 정책 온체인 등록</h3>

      {!apiEnabled && (
        <p className="warn">API 미연결 — 이 단계는 원장 API 가 필요하다.</p>
      )}

      <table className="tbl">
        <tbody>
          <tr><td>policy_version_id</td><td><Hex v={m?.policy_version_id} /></td></tr>
          <tr><td>merkle_root</td><td><Hex v={m?.merkle_root} /></td></tr>
          <tr><td>manifest_hash</td><td><Hex v={m?.manifest_hash} /></td></tr>
          <tr><td>leaf 수</td><td>{m?.leaf_count?.toLocaleString('ko-KR') ?? '—'}</td></tr>
          <tr><td>총예산</td><td>{m ? `${m.total_budget_won.toLocaleString('ko-KR')}원` : '—'}</td></tr>
        </tbody>
        <caption className="hint">GET /api/manifest — 서버가 보유한 policy-c manifest 요약</caption>
      </table>

      <button
        type="button"
        className="primary"
        disabled={!apiEnabled || register.status === 'pending'}
        onClick={onRegister}
      >
        {register.status === 'pending' ? '등록 중…' : '정책 등록'}
      </button>

      {register.already && (
        <p className="ok-note">
          이미 등록됨 (409 policy_already_registered) — 오류가 아니라 정상 상태다.
          아래는 GET /api/policies/{'{id}'} 로 조회한 등록 원본이다.
        </p>
      )}

      {register.status === 'error' && (
        <p className="err-note">
          {register.error?.code}: {register.error?.message}
        </p>
      )}

      {register.data && (
        <table className="tbl">
          <tbody>
            <tr><td>tx hash</td><td><Hex v={register.data.tx_hash} /></td></tr>
            <tr><td>block number</td><td>{register.data.block_number}</td></tr>
          </tbody>
          <caption className="hint">POST /api/policies/register 영수증</caption>
        </table>
      )}

      {policySnapshot && (
        <table className="tbl">
          <tbody>
            <tr><td>등록 root</td><td><Hex v={policySnapshot.merkle_root} /></td></tr>
            <tr><td>총예산</td><td>{policySnapshot.total_budget_won?.toLocaleString('ko-KR')}원</td></tr>
            <tr><td>등록시각</td><td>{ts(policySnapshot.registered_at)}</td></tr>
            <tr><td>metadata hash</td><td><Hex v={policySnapshot.metadata_hash} /></td></tr>
            <tr><td>exists</td><td>{String(policySnapshot.exists)}</td></tr>
          </tbody>
          <caption className="hint">GET /api/policies/{'{id}'} — 등록 정책 원본</caption>
        </table>
      )}
    </section>
  )
}
