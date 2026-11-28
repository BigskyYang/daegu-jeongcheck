import { ASSET_KIND_LABEL, DECISION_LABEL, FIT_LABEL, LEVEL_LABEL, ROLE_LABEL, SOURCE_KIND_LABEL, KIND_LABEL } from './labels.js'

function Skeleton() {
  return (
    <div className="doc-skeleton" aria-label="계획을 세우는 중">
      <p>AI가 요청을 해석하고 쓸 수 있는 데이터를 확인하고 있습니다.</p>
      {[82, 64, 90, 48, 74].map((width) => <span key={width} style={{ width: `${width}%` }} />)}
    </div>
  )
}

function Section({ number, title, children }) {
  return (
    <section className="doc-section">
      <h3><span>{number}</span>{title}</h3>
      {children}
    </section>
  )
}

export default function PlanDocument({ phase, plan, decisions }) {
  if (!plan) {
    if (phase?.status === 'streaming') return <Skeleton />
    return <p className="doc-empty">분석 계획이 없습니다. 다시 시도해 주세요.</p>
  }
  const u = plan.understanding
  const requests = (plan.data_needs ?? []).filter((need) => need.data_request)
  // 있는 절만 번호를 매긴다.
  const order = [
    'understanding',
    plan.data_needs?.length > 0 && 'data',
    requests.length > 0 && 'requests',
    plan.axes?.length > 0 && 'axes',
    plan.new_assets?.length > 0 && 'assets',
    plan.deliverables?.length > 0 && 'deliverables',
    plan.out_of_scope?.length > 0 && 'out',
    'caveat',
  ].filter(Boolean)
  const next = (key) => order.indexOf(key) + 1

  return (
    <article className="plan-document">
      <header className="doc-header">
        <span className={`scope-badge ${plan.in_scope ? 'is-in' : 'is-out'}`}>{plan.in_scope ? '분석 가능' : '분석 범위 밖'}</span>
        <h2>분석 계획서</h2>
        <p className="doc-query">“{plan.query}”</p>
      </header>

      <Section number={next('understanding')} title="이해한 내용">
        <p>{u.summary}</p>
        <dl className="doc-kv">
          <div><dt>목표</dt><dd>{u.goal}</dd></div>
          <div><dt>대상 지역</dt><dd>{u.region}</dd></div>
          <div><dt>공간 단위</dt><dd>{u.spatial_unit}</dd></div>
          <div><dt>분석 대상</dt><dd>{u.target_rule}</dd></div>
          <div><dt>기준 시점</dt><dd>{u.time_basis}</dd></div>
        </dl>
        {plan.assumptions?.length > 0 && (
          <ul className="doc-assumptions">
            {plan.assumptions.map((item) => <li key={item}>가정 · {item}</li>)}
          </ul>
        )}
      </Section>

      {plan.data_needs?.length > 0 && (
        <Section number={next('data')} title="쓸 데이터와 적합도">
          <div className="need-list">
            {plan.data_needs.map((need) => (
              <article key={need.id} className={`need-item is-${need.fit}`}>
                <header>
                  <b>{need.need}</b>
                  <span className={`fit-chip is-${need.fit}`}>{FIT_LABEL[need.fit]}</span>
                </header>
                <p>{need.reason}</p>
                {need.sources?.length > 0 && (
                  <ul className="source-list">
                    {need.sources.map((source) => (
                      <li key={source.ref} title={source.ref}>
                        <span className={`source-kind is-${source.kind}`}>{SOURCE_KIND_LABEL[source.kind]}</span>
                        {source.label}
                      </li>
                    ))}
                  </ul>
                )}
                {need.substitute && (
                  <div className="need-substitute">
                    <b>대체안</b> {need.substitute.label}
                    <p>{need.substitute.caveat}</p>
                    {need.substitute.sources?.length > 0 && (
                      <ul className="source-list">
                        {need.substitute.sources.map((source) => (
                          <li key={source.ref} title={source.ref}>
                            <span className={`source-kind is-${source.kind}`}>{SOURCE_KIND_LABEL[source.kind]}</span>
                            {source.label}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {need.data_request && (
                  <div className="need-request">
                    <b>이런 데이터가 있으면 적합한 지표를 만들 수 있습니다</b>
                    <p>{need.data_request.data} · {need.data_request.granularity}</p>
                  </div>
                )}
                {need.warnings?.map((warning) => (
                  <p key={warning.text} className={`need-warning is-${warning.level}`}>
                    <b>{LEVEL_LABEL[warning.level]}</b> {warning.text} <span>근거 {warning.evidence}</span>
                  </p>
                ))}
                {need.decision_required && (
                  <p className="need-decision">선택: <b>{DECISION_LABEL[decisions?.[need.id] ?? need.default_decision]}</b></p>
                )}
              </article>
            ))}
          </div>
        </Section>
      )}

      {requests.length > 0 && (
        <Section number={next('requests')} title="더 적합한 분석을 위해 필요한 데이터">
          <p>지금 보유한 자료로는 부분적이거나 대체 지표로만 볼 수 있습니다. 아래 데이터를 확보하면 더 적합한 지표를 산출할 수 있습니다.</p>
          <div className="doc-table-wrap">
            <table className="doc-table">
              <thead><tr><th>필요한 데이터</th><th>단위</th><th>산출할 수 있는 것</th><th>확보처</th></tr></thead>
              <tbody>
                {requests.map((need) => (
                  <tr key={need.id}>
                    <td><b>{need.data_request.data}</b><br /><small>대상: {need.need}</small></td>
                    <td>{need.data_request.granularity}</td>
                    <td>{need.data_request.enables}</td>
                    <td>{need.data_request.where_to_find}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {plan.axes?.length > 0 && (
        <Section number={next('axes')} title="분석 축">
          <div className="doc-table-wrap">
            <table className="doc-table">
              <thead><tr><th>축</th><th>구분</th><th>역할</th><th>정의</th><th>값이 없는 경우</th></tr></thead>
              <tbody>
                {plan.axes.map((axis) => (
                  <tr key={axis.id}>
                    <td><b>{axis.name}</b></td>
                    <td>{axis.status === 'new' ? '새로 만듦' : '기존'}</td>
                    <td>{ROLE_LABEL[axis.role]}</td>
                    <td><code>{axis.formula_display}</code></td>
                    <td>{axis.null_rule}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {plan.new_assets?.length > 0 && (
        <Section number={next('assets')} title="새로 만들 자료">
          <p>실행 후 결과물에서 <b>생성 자료에 저장</b>할 수 있습니다. 저장하지 않으면 남지 않습니다.</p>
          <ul className="deliverable-list">
            {plan.new_assets.map((asset) => (
              <li key={asset.id}><span>{ASSET_KIND_LABEL[asset.kind] ?? asset.kind}</span><b>{asset.name}</b> — {asset.description}</li>
            ))}
          </ul>
        </Section>
      )}

      {plan.deliverables?.length > 0 && (
        <Section number={next('deliverables')} title="만들 결과물">
          <ul className="deliverable-list">
            {plan.deliverables.map((item) => (
              <li key={item.id}><span>{KIND_LABEL[item.kind]}</span><b>{item.title}</b> — {item.purpose}</li>
            ))}
          </ul>
        </Section>
      )}

      {plan.out_of_scope?.length > 0 && (
        <Section number={next('out')} title="할 수 없는 것">
          <ul className="doc-out-of-scope">
            {plan.out_of_scope.map((item) => <li key={item.request}><b>{item.request}</b> — {item.reason}</li>)}
          </ul>
        </Section>
      )}

      <Section number={next('caveat')} title="신뢰도 요약">
        <p className="doc-caveat">{plan.caveat_summary}</p>
      </Section>
    </article>
  )
}
