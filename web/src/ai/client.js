// AI 어댑터. docs/AI_HANDOFF.md §3 — mock / replay / live 세 모드가 같은 이벤트 객체를 onEvent 로 넘긴다.
// 화면 코드는 이 파일의 startPlan / startExecute 만 쓴다. live 구현이 계약을 지키면 화면은 바뀌지 않는다.
import { postEventStream } from './sse.js'

export const AI_MODE = import.meta.env.VITE_AI_MODE ?? 'mock'

// fixture 는 필요할 때만 불러온다(실행 fixture 는 후보 목록 때문에 200KB 안팎).
const FIXTURES = import.meta.glob('./fixtures/*.json', { import: 'default' })
const loadFixture = (name) => FIXTURES[`./fixtures/${name}`]()

// mock 모드에서 질문을 준비된 시나리오에 연결한다. 실제 AI 에서는 쓰지 않는다.
function pickScenario(query) {
  if (/효과|매출|늘어|늘까|증가량/.test(query)) return 'effect'
  if (/유동\s?인구|방문객/.test(query)) return 'footfall'
  if (/캐시백/.test(query) && /차등|우선|지원|검토/.test(query)) return 'representative'
  return 'unsupported'
}

const PLAN_FIXTURE = {
  representative: 'plan.representative.json',
  footfall: 'plan.footfall.json',
  effect: 'plan.effect.json',
  unsupported: 'plan.unsupported.json',
}

// 실행 fixture. null 이면 실행할 수 없는 계획(또는 선택)이다.
function executeFixture(scenario, decisions) {
  if (scenario === 'representative') {
    return decisions?.need_payment === 'exclude'
      ? 'execute.representative.no-payment.json'
      : 'execute.representative.json'
  }
  if (scenario === 'footfall') {
    return decisions?.need_footfall === 'exclude' ? null : 'execute.footfall.json'
  }
  return null
}

const EXECUTE_BLOCKED_MESSAGE = {
  footfall: '유동인구 대체 지표를 빼면 분석할 데이터가 남지 않습니다. 대체 지표를 사용하거나 필요한 데이터를 확보한 뒤 다시 요청해 주세요.',
}

// 녹화·fixture 이벤트를 t(ms) 간격대로 재생한다. speed: 숫자 배율 또는 'instant'.
function playEvents(events, { onEvent, signal, speed, patch }) {
  return new Promise((resolve) => {
    const timers = []
    const finish = () => {
      timers.forEach(clearTimeout)
      resolve()
    }
    if (signal?.aborted) {
      resolve()
      return
    }
    signal?.addEventListener('abort', finish, { once: true })
    if (speed === 'instant') {
      for (const event of events) {
        if (signal?.aborted) break
        onEvent(patch ? patch(event) : event)
      }
      finish()
      return
    }
    const factor = Number(speed) > 0 ? Number(speed) : 1
    events.forEach((event, index) => {
      timers.push(setTimeout(() => {
        if (signal?.aborted) return
        onEvent(patch ? patch(event) : event)
        if (index === events.length - 1) finish()
      }, event.t / factor))
    })
    if (!events.length) finish()
  })
}

// 준비된 질문과 조금 다르게 입력해도 화면에는 사용자가 입력한 질문이 보이게 한다.
const withQuery = (query) => (event) => {
  if (event.type === 'run_started') return { ...event, query }
  if (event.type === 'plan') return { ...event, plan: { ...event.plan, query } }
  return event
}

async function replayFile(name) {
  const res = await fetch(`${import.meta.env.BASE_URL}ai-recordings/${name}`)
  if (!res.ok) throw new Error(`녹화 파일을 찾을 수 없습니다: ${name}`)
  return (await res.json()).events
}

/**
 * 해석 → 분석 계획 스트림을 시작한다.
 * @returns {{ scenario: string|null, executable: boolean, done: Promise<void> }}
 */
export function startPlan({ query, attachments = [], savedAssets = [] }, { onEvent, signal, speed = 1 }) {
  if (AI_MODE === 'live') {
    // 사용자가 생성 자료에 저장한 축·데이터는 요약만 보내 AI 가 재사용 여부를 판단하게 한다(§4.1).
    const saved_assets = savedAssets.map(({ id, kind, name, description, definition }) => ({ id, kind, name, description, definition }))
    const done = postEventStream(
      '/api/ai/plan',
      { query, attachments, history: [], saved_assets, record: import.meta.env.VITE_AI_RECORD === 'true' },
      { onEvent, signal },
    )
    return { scenario: null, executable: true, done }
  }
  if (AI_MODE === 'replay') {
    const done = replayFile(import.meta.env.VITE_AI_REPLAY_PLAN)
      .then((events) => playEvents(events, { onEvent, signal, speed }))
    return { scenario: 'replay', executable: Boolean(import.meta.env.VITE_AI_REPLAY_EXECUTE), done }
  }
  const scenario = pickScenario(query)
  const done = loadFixture(PLAN_FIXTURE[scenario])
    .then((fixture) => playEvents(fixture.events, { onEvent, signal, speed, patch: withQuery(query) }))
  return { scenario, executable: executeFixture(scenario, {}) != null, done }
}

/**
 * 승인된 계획의 실행 스트림을 시작한다.
 * @returns {{ done: Promise<void> }}
 */
export function startExecute({ plan, decisions, scenario }, { onEvent, signal, speed = 1 }) {
  if (AI_MODE === 'live') {
    const done = postEventStream(
      '/api/ai/execute',
      { plan, decisions, record: import.meta.env.VITE_AI_RECORD === 'true' },
      { onEvent, signal },
    )
    return { done }
  }
  if (AI_MODE === 'replay') {
    const done = replayFile(import.meta.env.VITE_AI_REPLAY_EXECUTE)
      .then((events) => playEvents(events, { onEvent, signal, speed }))
    return { done }
  }
  const name = executeFixture(scenario, decisions)
  if (!name) {
    const message = EXECUTE_BLOCKED_MESSAGE[scenario] ?? '시연 모드에서는 이 계획의 실행 결과가 준비돼 있지 않습니다.'
    return { done: Promise.reject(Object.assign(new Error(message), { retryable: false })) }
  }
  const done = loadFixture(name).then((fixture) => playEvents(fixture.events, { onEvent, signal, speed }))
  return { done }
}
