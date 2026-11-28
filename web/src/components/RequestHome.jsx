import RequestPanel from './RequestPanel.jsx'
import { REPRESENTATIVE_QUESTION } from '../demoScenario.js'

// 첫 화면 기능 안내. 메뉴 이름이 아니라 앱이 수행하는 기능을 보여준다.
// 구현되지 않은 기능(효과 예측, 그래프 등)은 넣지 않는다.
const CAPABILITIES = [
  { id: 'interpret', title: '요청 해석', tone: 'orange' },
  { id: 'review', title: '데이터 검토', tone: 'teal' },
  { id: 'analysis', title: '데이터 분석', tone: 'green' },
  { id: 'types', title: '상권 유형화', tone: 'blue' },
  { id: 'priority', title: '우선순위 산정', tone: 'rose' },
  { id: 'map', title: '지도 시각화', tone: 'slate' },
  { id: 'grid', title: '격자 조회', tone: 'purple' },
  { id: 'generate', title: '자료 생성', tone: 'amber' },
]

const CAPABILITY_ICONS = {
  interpret: <><path d="M20 12a7.5 7.5 0 0 1-7.5 7.5H8l-4 2.5.9-3.4A7.5 7.5 0 0 1 12.5 4.5 7.5 7.5 0 0 1 20 12z" /><path d="M9 11h7M9 14h4" /></>,
  review: <><ellipse cx="11" cy="6" rx="6" ry="2.5" /><path d="M5 6v9c0 1.4 2.7 2.5 6 2.5M17 6v4" /><circle cx="17" cy="16" r="3" /><path d="m19.2 18.2 1.8 1.8" /></>,
  analysis: <><path d="M4 20h16" /><path d="M7 16v-5M12 16V7M17 16v-8" /></>,
  types: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  priority: <><path d="M4 6h10M4 12h7M4 18h4" /><path d="M18 5v14M15 16l3 3 3-3" /></>,
  map: <><path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5V4l-6 2.5z" /><path d="M9 4v13M15 6.5v13" /></>,
  grid: <><path d="M4 4h12v12H4zM4 8h12M4 12h12M8 4v12M12 4v12" /><path d="m17.5 17.5 3 3" /></>,
  generate: <><path d="m11 3.5 7.5 3.75L11 11 3.5 7.25z" /><path d="m3.5 11.5 7.5 3.75M3.5 15.75 11 19.5" /><path d="M18 14v6M15 17h6" /></>,
}

function CapabilityIcon({ type }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{CAPABILITY_ICONS[type]}</svg>
}

function CapabilitySet({ hidden = false }) {
  return (
    <div className="capability-set" aria-hidden={hidden || undefined}>
      {CAPABILITIES.map((item) => (
        <div key={item.id} className={`capability-item tone-${item.tone}`}>
          <span className="capability-icon"><CapabilityIcon type={item.id} /></span>
          <strong>{item.title}</strong>
        </div>
      ))}
    </div>
  )
}

export default function RequestHome({ state, dispatch }) {
  return (
    <main className="request-home">
      <section className="request-home-content" aria-label="정Check 정책 질문">
        <h1 className="request-title">
          상권{' '}
          {/* 시연용 숨은 트리거: '정책'을 누르면 대표 질문이 입력된다. 버튼처럼 보이지 않게 둔다. */}
          <span
            className="demo-query-trigger"
            onClick={() => dispatch({ type: 'USE_RECOMMENDED_QUERY', query: REPRESENTATIVE_QUESTION })}
          >
            정책
          </span>
          , <b>AI</b>로 검색하세요.
        </h1>
        <RequestPanel state={state} dispatch={dispatch} />
        {/* 앱 기능 안내. 같은 목록을 두 번 이어 붙여 왼쪽으로 끊김 없이 흐르게 한다. */}
        <section className="capability-marquee" aria-label="정Check 주요 기능">
          <div className="capability-track">
            <CapabilitySet />
            <CapabilitySet hidden />
          </div>
        </section>
      </section>
    </main>
  )
}
