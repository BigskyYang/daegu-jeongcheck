function Hex({ v, n = 8 }) {
  if (!v) return <span className="na">—</span>
  return <code className="hex" title={v}>{v.slice(0, n + 2)}…</code>
}

const won = (v) => (v == null ? '—' : `${v.toLocaleString('ko-KR')}원`)

export default function SpendPanel({ state, sel, apiEnabled, onSpend, dispatch }) {
  const { spend, policyBudget, spendHistory, paymentAmount, selected, gridKeyToCd } = state
  const rate = sel?.a?.rate_c
  const total = policyBudget ? policyBudget.spent_won + policyBudget.remaining_won : null
  const pct = total ? (policyBudget.spent_won / total) * 100 : 0

  return (
    <section className="panel">
      <h3>④ 가상 결제 · 예산 차감</h3>

      {!apiEnabled && <p className="warn">API 미연결 — 이 단계는 원장 API 가 필요하다.</p>}

      {!selected ? (
        <p className="warn">지도에서 격자를 먼저 선택하라.</p>
      ) : (
        <table className="tbl">
          <tbody>
            <tr><td>선택 격자</td><td><b>{selected}</b></td></tr>
            <tr><td>행정동</td><td>{sel?.t?.adm_dong ?? '—'}</td></tr>
            <tr>
              <td>rate_c</td>
              <td>{rate == null ? <span className="na">—</span> : `+${(rate * 100).toFixed(0)}%p`}</td>
            </tr>
          </tbody>
        </table>
      )}

      <div className="field">
        <label htmlFor="pay-amt">결제액 (원)</label>
        <input
          id="pay-amt"
          type="number"
          min="1"
          step="1000"
          value={paymentAmount}
          onChange={(e) => dispatch({ type: 'SET_PAYMENT_AMOUNT', value: Number(e.target.value) })}
        />
      </div>

      <button
        type="button"
        className="primary"
        disabled={!apiEnabled || !selected || spend.status === 'pending'}
        onClick={onSpend}
      >
        {spend.status === 'pending' ? '집행 중…' : '가상 결제 실행'}
      </button>
      <p className="hint">
        payment_ref_hash 는 crypto.getRandomValues 로 매 요청 새로 만든 32바이트 난수다.
        개인정보를 해시하지 않는다.
      </p>

      {spend.status === 'error' && (
        <p className={spend.error?.code === 'not_eligible' ? 'warn' : 'err-note'}>
          {spend.error?.code === 'not_eligible'
            ? '이 격자는 추가 캐시백 대상이 아님 (0 bps). 체인에 트랜잭션을 제출하지 않았다.'
            : `${spend.error?.code}: ${spend.error?.message}`}
        </p>
      )}

      {spend.data && (
        <table className="tbl">
          <tbody>
            <tr><td>캐시백</td><td><b>{won(spend.data.cashback_won)}</b></td></tr>
            <tr><td>결제액</td><td>{won(spend.data.payment_amount_won)}</td></tr>
            <tr><td>적용 rate</td><td>{spend.data.rate_bps} bps</td></tr>
            <tr><td>정책 누계</td><td>{won(spend.data.policy_spent_won)}</td></tr>
            <tr><td>격자 누계</td><td>{won(spend.data.grid_spent_won)}</td></tr>
            <tr><td>정책 잔여</td><td>{won(spend.data.policy_remaining_won)}</td></tr>
            <tr><td>tx hash</td><td><Hex v={spend.data.tx_hash} /></td></tr>
            <tr><td>block</td><td>{spend.data.block_number}</td></tr>
          </tbody>
        </table>
      )}

      {policyBudget && (
        <div className="gauge-wrap">
          <div className="gauge-label">
            예산 게이지 — {won(policyBudget.spent_won)} / {won(total)} ({pct.toFixed(4)}%)
          </div>
          <div className="gauge">
            <div className="gauge-fill" style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 0.6 : 0))}%` }} />
          </div>
          <div className="hint">잔여 {won(policyBudget.remaining_won)}</div>
        </div>
      )}

      <h3 className="mt">원장 집행 이력 ({spendHistory.count})</h3>
      {spendHistory.count === 0 ? (
        <p className="hint">아직 집행 이력이 없다.</p>
      ) : (
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr><th>blk</th><th>격자</th><th>결제</th><th>bps</th><th>캐시백</th></tr>
            </thead>
            <tbody>
              {spendHistory.items.map((it) => (
                <tr key={`${it.tx_hash}-${it.log_index}`}>
                  <td>{it.block_number}</td>
                  <td title={it.grid_key}>{gridKeyToCd[it.grid_key] ?? `${it.grid_key.slice(0, 8)}…`}</td>
                  <td>{it.payment_amount_won.toLocaleString('ko-KR')}</td>
                  <td>{it.rate_bps}</td>
                  <td>{it.cashback_won.toLocaleString('ko-KR')}</td>
                </tr>
              ))}
            </tbody>
            <caption className="hint">GET /api/policies/{'{id}'}/spends — CashbackSpent 이벤트</caption>
          </table>
        </div>
      )}
    </section>
  )
}
