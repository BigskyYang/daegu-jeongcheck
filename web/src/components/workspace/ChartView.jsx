import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { CLASS_PALETTE, RATE_PALETTE, TYPE_PALETTE } from '../../palette.js'

// 의미가 정해진 구간은 지도와 같은 색을 쓴다. 그 외 계열은 유형 팔레트를 돌려 쓴다.
const KNOWN_COLORS = {
  '+5%p': RATE_PALETTE['0.05'],
  '+3%p': RATE_PALETTE['0.03'],
  '0%p': RATE_PALETTE['0'],
  '압박 2요인': CLASS_PALETTE['高'],
  '압박 1요인': RATE_PALETTE['0.03'],
  '압박 없음': CLASS_PALETTE['低'],
}
const colorOf = (key, index) => KNOWN_COLORS[key] ?? TYPE_PALETTE[index % TYPE_PALETTE.length]
const PRIMARY = '#33704a'
const number = (value) => (value == null ? '값 없음' : Number(value).toLocaleString('ko-KR'))

// 마우스를 대도 막대·배경을 가리지 않고, 포인터 옆에 수치만 작게 띄운다.
const tooltipProps = (unit) => ({
  cursor: false,
  isAnimationActive: false,
  offset: 12,
  formatter: (value) => `${number(value)}${unit}`,
  contentStyle: {
    padding: '6px 10px',
    border: '1px solid #dce4e1',
    borderRadius: 8,
    boxShadow: '0 4px 12px rgba(38, 50, 58, 0.12)',
    fontSize: 13,
  },
  labelStyle: { marginBottom: 2, color: '#6f7b82', fontSize: 12 },
  itemStyle: { padding: 0 },
})

// long 형식 → 계열별 열을 가진 wide 형식 (누적 막대용)
function pivot(data, xField, seriesField, yField) {
  const seriesKeys = []
  const rows = new Map()
  for (const item of data) {
    const x = item[xField]
    const series = item[seriesField]
    if (!seriesKeys.includes(series)) seriesKeys.push(series)
    if (!rows.has(x)) rows.set(x, { [xField]: x })
    rows.get(x)[series] = item[yField]
  }
  return { rows: [...rows.values()], seriesKeys }
}

export default function ChartView({ artifact }) {
  const { chart } = artifact
  const { x, y, series } = chart
  const unit = y.unit ? ` ${y.unit}` : ''

  let body
  if (chart.type === 'stacked_bar' && series) {
    const { rows, seriesKeys } = pivot(chart.data, x.field, series.field, y.field)
    body = (
      <ResponsiveContainer width="100%" height={Math.max(300, rows.length * 42 + 80)}>
        <BarChart data={rows} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="#e5ebe7" />
          <XAxis type="number" tickFormatter={number} />
          <YAxis type="category" dataKey={x.field} width={170} tick={{ fontSize: 13 }} />
          <Tooltip {...tooltipProps(unit)} />
          <Legend />
          {seriesKeys.map((key, index) => (
            <Bar key={key} dataKey={key} name={key} stackId="stack" fill={colorOf(key, index)} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    )
  } else if (chart.type === 'line') {
    body = (
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={chart.data} margin={{ top: 16, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid stroke="#e5ebe7" />
          <XAxis dataKey={x.field} />
          <YAxis tickFormatter={number} />
          <Tooltip {...tooltipProps(unit)} />
          <Line type="monotone" dataKey={y.field} name={y.label} stroke={PRIMARY} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    )
  } else {
    // bar · histogram
    body = (
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={chart.data} margin={{ top: 24, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid vertical={false} stroke="#e5ebe7" />
          <XAxis dataKey={x.field} tick={{ fontSize: 13 }} />
          <YAxis tickFormatter={number} />
          <Tooltip {...tooltipProps(unit)} />
          <Bar dataKey={y.field} name={y.label} radius={[6, 6, 0, 0]}>
            {chart.data.map((item, index) => (
              <Cell key={String(item[x.field])} fill={colorOf(item[x.field], index)} />
            ))}
            <LabelList dataKey={y.field} position="top" formatter={number} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    )
  }

  return (
    <figure className="chart-card">
      <figcaption>
        <b>{artifact.title}</b>
        <span>{y.label}{unit && ` (${y.unit})`} · {x.label}{series ? ` · ${series.label}` : ''}</span>
      </figcaption>
      {body}
      {artifact.notes?.length > 0 && (
        <ul className="artifact-notes">
          {artifact.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}
    </figure>
  )
}
