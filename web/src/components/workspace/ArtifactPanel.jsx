import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import PlanDocument from './PlanDocument.jsx'
import ChartView from './ChartView.jsx'
import MapArtifactView from './MapArtifactView.jsx'
import SaveAssetButton from './SaveAssetButton.jsx'
import { mapIdForAxis, mapLayersOf } from './mapLayers.js'
import { buildReportMarkdown, downloadText, tableToCsv } from '../../exporters.js'

const TABLE_PREVIEW_ROWS = 100

function ReportView({ artifact }) {
  return (
    <article className="report-view">
      <h2>{artifact.title}</h2>
      {/* AI 가 쓴 마크다운. react-markdown 은 HTML 을 실행하지 않는다. */}
      <div className="markdown-body">
        {/* remark-gfm: 보고서 핵심 표(| 구간 | 격자 수 |…)를 표로 렌더한다. */}
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.markdown}</ReactMarkdown>
      </div>
      {artifact.facts?.length > 0 && (
        <section className="facts">
          <h3>근거 수치</h3>
          <p>보고서의 숫자는 아래 도구 결과에서만 가져왔습니다.</p>
          <dl>
            {artifact.facts.map((fact) => (
              <div key={fact.id}>
                <dt>{fact.label}</dt>
                <dd>
                  {fact.value == null ? <span className="na">값 없음</span> : Number(fact.value).toLocaleString('ko-KR')}
                  {fact.value != null && fact.unit && <small> {fact.unit}</small>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  )
}

function TableView({ artifact, state, dispatch }) {
  const rows = artifact.rows.slice(0, TABLE_PREVIEW_ROWS)
  return (
    <section className="table-view">
      <header>
        <div>
          <h2>{artifact.title}</h2>
          <p>
            전체 {artifact.rows.length.toLocaleString('ko-KR')}행
            {artifact.rows.length > TABLE_PREVIEW_ROWS && ` 중 ${TABLE_PREVIEW_ROWS}행 미리보기`}
          </p>
        </div>
        <div className="view-actions">
          <SaveAssetButton artifact={artifact} state={state} dispatch={dispatch} />
          <button
            type="button"
            className="secondary-action"
            onClick={() => downloadText(artifact.download_name, tableToCsv(artifact), 'text/csv;charset=utf-8')}
          >
            CSV 내려받기
          </button>
        </div>
      </header>
      <div className="doc-table-wrap">
        <table className="doc-table is-data">
          <thead>
            <tr>{artifact.columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.grid_cd ?? index}>
                {artifact.columns.map((column) => (
                  <td key={column.key}>
                    {row[column.key] == null
                      ? <span className="na" title="값 없음 (0 아님)">—</span>
                      : String(row[column.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const formatValue = (value, format) => {
  if (value == null) return '값 없음'
  return format === 'percent' ? `${Math.round(value * 1000) / 10}%` : value.toLocaleString('ko-KR', { maximumFractionDigits: 4 })
}

function AxisView({ artifact, artifacts, state, dispatch }) {
  const { stats } = artifact
  const pct = (value) => formatValue(value, artifact.format)
  const reasons = Object.entries(stats?.null_reasons ?? {})
  return (
    <article className="axis-view">
      <header>
        <div>
          <span className="asset-badge">AI 생성 · 검증 전</span>
          <h2>{artifact.title}</h2>
        </div>
        <div className="view-actions">
          <button
            type="button"
            className="secondary-action"
            onClick={() => dispatch({ type: 'SHOW_MAP_LAYER', id: mapIdForAxis(artifact, artifacts) })}
          >
            지도에서 보기
          </button>
          <SaveAssetButton artifact={artifact} state={state} dispatch={dispatch} />
        </div>
      </header>
      <dl className="doc-kv">
        <div><dt>정의</dt><dd><code>{artifact.formula_display}</code></dd></div>
        <div><dt>대상</dt><dd>{artifact.spec?.population === 'in_daegu' ? '대구 내부 격자' : '분석 대상 격자'}</dd></div>
        <div><dt>값 있음</dt><dd>{stats?.n?.toLocaleString('ko-KR') ?? '확인 필요'}격자</dd></div>
        <div><dt>값 없음</dt><dd>{stats?.n_null?.toLocaleString('ko-KR') ?? '확인 필요'}격자{reasons.length > 0 && ` (${reasons.map(([k, v]) => `${k} ${v}`).join(', ')})`}</dd></div>
      </dl>
      <p className="axis-null-rule">값이 없는 경우: {artifact.null_rule}</p>
      {stats?.quantiles && (
        <ol className="quantile-strip" aria-label="분위수">
          {Object.entries(stats.quantiles).map(([key, value]) => (
            <li key={key}><span>{key.replace('p', '')}%</span><b>{pct(value)}</b></li>
          ))}
        </ol>
      )}
      {artifact.notes?.length > 0 && (
        <ul className="artifact-notes">
          {artifact.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}
    </article>
  )
}

function AssetsView({ artifacts, state, dispatch }) {
  const axes = artifacts.filter((item) => item.kind === 'axis')
  const datasets = artifacts.filter((item) => item.kind !== 'axis' && item.save)
  return (
    <>
      <p className="assets-intro">
        AI가 이번 분석에서 새로 만든 <b>격자 단위 파생 지표(축)</b>입니다. 지도에서 볼 수 있고, 저장하면 왼쪽 레일의 <b>생성 자료</b>에 남아 다음 분석에서 재사용할 수 있습니다.
      </p>
      {axes.map((axis) => <AxisView key={axis.id} artifact={axis} artifacts={artifacts} state={state} dispatch={dispatch} />)}
      {datasets.map((item) => (
        <article key={item.id} className="axis-view">
          <header>
            <div>
              <span className="asset-badge">파생 데이터 · AI 생성</span>
              <h2>{item.save.name}</h2>
              <p>{item.save.description}</p>
            </div>
            <SaveAssetButton artifact={item} state={state} dispatch={dispatch} />
          </header>
        </article>
      ))}
    </>
  )
}

function ExportView({ state }) {
  const run = state.run
  const artifacts = run.execute?.artifacts ?? []
  const table = artifacts.find((item) => item.kind === 'table')
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')

  const items = [
    table && {
      id: 'csv',
      title: `${table.title} (CSV)`,
      description: `${table.rows.length.toLocaleString('ko-KR')}행 · 값이 없는 칸은 빈 칸으로 저장`,
      run: () => downloadText(table.download_name, tableToCsv(table), 'text/csv;charset=utf-8'),
    },
    {
      id: 'md',
      title: '분석 보고서 (Markdown)',
      description: '요청 이해 · 사용한 데이터와 선택 · 분석 축 · 결과 · 근거 수치',
      run: () => downloadText(
        `대구정Check_보고서_${stamp}.md`,
        buildReportMarkdown({ query: state.submittedQuery, plan: run.plan.data, decisions: run.decisions, artifacts }),
        'text/markdown;charset=utf-8',
      ),
    },
    {
      id: 'json',
      title: '분석 계획 (JSON)',
      description: '승인한 계획과 사용자 선택 원본 — AI 연동 점검용',
      run: () => downloadText(
        `대구정Check_계획_${stamp}.json`,
        `${JSON.stringify({ plan: run.plan.data, decisions: run.decisions }, null, 2)}\n`,
        'application/json',
      ),
    },
  ].filter(Boolean)

  return (
    <section className="export-view">
      <h2>내보내기</h2>
      <p>결과는 지원 대상 확정이 아니라 우선 검토 후보입니다.</p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <div>
              <b>{item.title}</b>
              <span>{item.description}</span>
            </div>
            <button type="button" className="primary-action" onClick={item.run}>내려받기</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function ArtifactPanel({ state, dispatch, core, meta, layers, layoutVersion = 0 }) {
  const run = state.run
  const artifacts = run?.execute?.artifacts ?? []
  const byKind = (kind) => artifacts.filter((item) => item.kind === kind)
  const charts = byKind('chart')
  const report = byKind('report')[0]
  const maps = mapLayersOf(artifacts)
  const activeMap = maps.find((item) => item.id === state.mapLayerId) ?? maps[0]
  const table = byKind('table')[0]
  const newAssets = artifacts.filter((item) => item.kind === 'axis' || item.save)

  // count: 탭 안 결과물 수. 번호처럼 보이지 않게 작은 배지로 표시한다(2개 이상일 때만).
  const tabs = [
    { id: 'plan', label: '계획서', show: Boolean(run) },
    { id: 'report', label: '보고서', show: Boolean(report) },
    { id: 'charts', label: '그래프', count: charts.length, show: charts.length > 0 },
    { id: 'map', label: '지도', count: maps.length, show: maps.length > 0 },
    { id: 'table', label: '표', show: Boolean(table) },
    { id: 'assets', label: '새 자료', count: newAssets.length, show: newAssets.length > 0 },
    { id: 'export', label: '내보내기', show: run?.execute?.status === 'done' },
  ].filter((tab) => tab.show)
  const active = tabs.find((tab) => tab.id === state.activeTab)?.id ?? tabs[0]?.id

  return (
    <section className="artifact-panel" aria-label="분석 결과물">
      <nav className="artifact-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === active}
            className={tab.id === active ? 'is-active' : ''}
            onClick={() => dispatch({ type: 'SET_TAB', tab: tab.id })}
            aria-label={tab.count > 1 ? `${tab.label} (${tab.count}개)` : undefined}
          >
            {tab.label}
            {tab.count > 1 && <span className="tab-count" aria-hidden="true">{tab.count}</span>}
          </button>
        ))}
        {run?.execute?.status === 'streaming' && <span className="artifact-tabs-status">결과물 생성 중…</span>}
      </nav>
      <div className={`artifact-body${active === 'map' ? ' is-map' : ''}`} role="tabpanel">
        {active === 'plan' && <PlanDocument phase={run?.plan} plan={run?.plan.data} decisions={run?.decisions} />}
        {active === 'report' && report && <ReportView artifact={report} />}
        {active === 'charts' && charts.map((chart) => <ChartView key={chart.id} artifact={chart} />)}
        {active === 'map' && activeMap && (
          <MapArtifactView
            key={`${activeMap.id}:${layoutVersion}`}
            artifact={activeMap}
            maps={maps}
            core={core}
            meta={meta}
            layers={layers}
            state={state}
            dispatch={dispatch}
          />
        )}
        {active === 'table' && table && <TableView artifact={table} state={state} dispatch={dispatch} />}
        {active === 'assets' && <AssetsView artifacts={artifacts} state={state} dispatch={dispatch} />}
        {active === 'export' && <ExportView state={state} />}
      </div>
    </section>
  )
}
