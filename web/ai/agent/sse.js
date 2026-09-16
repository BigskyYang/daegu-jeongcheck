// SSE 프레이밍(§4.2) + 공통 이벤트 필드(§4.3: v, run_id, seq, t) 부여.
// `event: <type>` 줄 + `data: <JSON 한 줄>` + 빈 줄. 15초마다 `: ping` 주석으로 연결을 유지한다.

export function createSseEmitter(res, { runId, record = false }) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })

  const startedAt = Date.now()
  let seq = 0
  let ended = false
  const recorded = record ? [] : null

  function safeWrite(chunk) {
    if (ended || res.writableEnded || res.destroyed) return
    try {
      res.write(chunk)
    } catch {
      // 클라이언트가 이미 끊었을 수 있다 — 조용히 무시한다(§4.2 "연결을 끊으면 중단").
    }
  }

  function emit(event) {
    const full = { v: 1, run_id: runId, seq: seq++, t: Date.now() - startedAt, ...event }
    safeWrite(`event: ${full.type}\n`)
    safeWrite(`data: ${JSON.stringify(full)}\n\n`)
    if (recorded) recorded.push(full)
    return full
  }

  const pingTimer = setInterval(() => {
    safeWrite(': ping\n\n')
  }, 15000)

  function end() {
    if (ended) return
    ended = true
    clearInterval(pingTimer)
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.end()
      } catch {
        // 이미 닫힌 연결
      }
    }
  }

  return { emit, end, recorded, startedAt }
}
