import { COMPARE_ROWS, fmtMetric, nearestScenario } from '../policies.js'

const NA = <span className="na" title="meta.json 에 값 없음 (예산 0인 정책은 지니 정의 불가)">—</span>

export default function PolicyCompare({ meta, policies, scenarios, state, dispatch }) {
  const budget = meta.policy?.budget ?? {}
  const defaultEok = budget.budget_eok ?? null
  const inputEok = state.budgetInputEok ?? defaultEok
  const near = nearestScenario(scenarios, inputEok)
  const exact = near && Math.abs(near.budgetEok - inputEok) < 1e-9
  const active = scenarios.find((s) => s.id === state.scenarioId) ?? near

  return (
    <section className="panel">
      <h3>② 예산 입력 · 정책 3안 비교</h3>

      <div className="field">
        <label htmlFor="budget-eok">예산 (억원)</label>
        <input
          id="budget-eok"
          type="number"
          min="0"
          step="1"
          value={inputEok ?? ''}
          onChange={(e) =>
            dispatch({
              type: 'SET_BUDGET_INPUT',
              value: e.target.value === '' ? null : Number(e.target.value),
            })
          }
        />
      </div>

      <p className="warn">
        배분은 <b>사전 계산된 세 시나리오만</b> 제공한다. 임의 예산값에 대해 격자 배분을
        다시 계산하지 않는다.
        {near && (
          <>
            {' '}입력 {inputEok}억 →{' '}
            {exact ? (
              <b>시나리오 {near.label} ({near.budgetEok}억) 일치</b>
            ) : (
              <b>가장 가까운 시나리오 {near.label} ({near.budgetEok}억) 를 표시</b>
            )}
            .
          </>
        )}
      </p>

      <div className="seg">
        {scenarios.map((s) => (
          <button
            key={s.id}
            type="button"
            className={s.id === state.scenarioId ? 'on' : ''}
            onClick={() => dispatch({ type: 'SET_SCENARIO', scenarioId: s.id })}
          >
            {s.label} ({s.budgetEok}억)
          </button>
        ))}
      </div>

      {active && (
        <table className="tbl">
          <tbody>
            <tr><td>예산 한도</td><td>{active.budgetEok}억</td></tr>
            <tr><td>집행 배정액</td><td>{active.costEok}억</td></tr>
            <tr><td>미배정 잔액</td><td>{active.unspentEok}억</td></tr>
            <tr><td>+5%p 격자</td><td>{active.n5p ?? NA}</td></tr>
            <tr><td>+3%p 격자</td><td>{active.n3p?.toLocaleString('ko-KR')}</td></tr>
            <tr><td>예산 미도달 0%p</td><td>{active.nSkipped?.toLocaleString('ko-KR')}</td></tr>
            <tr><td>q (5%p 분위)</td><td>{active.qUsed}</td></tr>
            <tr>
              <td title="기준(90억) 대비 집합 일치도">+5%p 집합 자카드</td>
              <td>{active.jaccard5 ?? NA}</td>
            </tr>
            <tr><td>+3%p 집합 자카드</td><td>{active.jaccard3 ?? NA}</td></tr>
          </tbody>
          <caption className="hint">
            allocation.json 의 {active.rateField} 열 · meta.sensitivity.budget.{active.id}
          </caption>
        </table>
      )}

      <h3 className="mt">정책 3안 비교</h3>
      <div className="seg">
        {policies.map((p) => (
          <button
            key={p.id}
            type="button"
            className={p.id === state.policyId ? 'on' : ''}
            onClick={() => dispatch({ type: 'SET_POLICY', policyId: p.id })}
          >
            {p.short}
          </button>
        ))}
      </div>
      <p className="hint">
        {policies.find((p) => p.id === state.policyId)?.description}
      </p>

      <div className="scroll-x">
        <table className="tbl compare">
          <thead>
            <tr>
              <th>지표</th>
              {policies.map((p) => (
                <th key={p.id} className={p.id === state.policyId ? 'on' : ''}>{p.short}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((row) => (
              <tr key={row.key}>
                <td title={row.key}>{row.label}</td>
                {policies.map((p) => {
                  const v = fmtMetric(p.metrics?.[row.key], row.fmt)
                  return (
                    <td key={p.id} className={p.id === state.policyId ? 'on' : ''}>
                      {v ?? NA}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="hint">
        취약 V1 = {meta.vulnerable?.V1} (n={meta.vulnerable?.V1_n}) · V2 = {meta.vulnerable?.V2}{' '}
        (n={meta.vulnerable?.V2_n}). {meta.policy?.metrics?.b_uniform?.equity_index_note}
      </p>
      <p className="warn">
        예산 {budget.budget_eok}억 = 발행 {(budget.issuance_krw ?? 0).toLocaleString('ko-KR')}원 ×{' '}
        {((budget.budget_rate_of_issuance ?? 0) * 100).toFixed(0)}%p 의 <b>시나리오</b>이며 실제
        대구시 예산·집행액이 아니다. 지원 점포 수는 <b>대리지표</b> 기반이고 pay_amount_krw 는
        실제 결제액이 아니다.
      </p>
    </section>
  )
}
