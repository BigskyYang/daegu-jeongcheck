// routes/plan.js · routes/execute.js 를 실제 HTTP 소켓 없이 그대로 호출해 테스트하기 위한
// 최소 req/res 흉내. Node http.IncomingMessage/ServerResponse 가 제공하는 것 중 두 라우트가
// 실제로 쓰는 부분(readJsonBody 의 data/end/error, wireAbortOnDisconnect 의 res.on('close')·
// writableEnded, createSseEmitter 의 writeHead/write/end)만 구현한다 — 실제 네트워크·서버는
// 전혀 뜨지 않는다(이 파일 자체가 "라이브 /api/ai/* 호출 금지" 제약 안에서 라우트 핸들러를
// 테스트하는 방법이다).

import { EventEmitter } from 'node:events'

export function makeFakeReq(bodyObj) {
  const req = new EventEmitter()
  // readJsonBody 는 'data'(청크) 뒤 'end' 를 기다린다 — 다음 tick 에 흘려보낸다(동기로 emit 하면
  // 호출부가 리스너를 붙이기 전에 이벤트가 지나갈 수 있다).
  queueMicrotask(() => {
    req.emit('data', Buffer.from(JSON.stringify(bodyObj)))
    req.emit('end')
  })
  return req
}

export function makeFakeRes() {
  const res = new EventEmitter()
  const chunks = []
  res.writableEnded = false
  res.destroyed = false
  res.headersSent = false
  res.writeHead = (status, headers) => {
    res.headersSent = true
    res.statusCode = status
    res.headers = headers
  }
  res.write = (chunk) => {
    chunks.push(chunk)
    return true
  }
  res.end = (chunk) => {
    if (chunk) chunks.push(chunk)
    res.writableEnded = true
    res.emit('close') // Node 의 실제 동작과 같다 — end() 뒤에도 결국 'close' 가 뜬다(§7[C]).
  }
  // 테스트가 "클라이언트가 먼저 끊었다"를 흉내 낼 때 쓴다 — writableEnded 를 건드리지 않고
  // 바로 'close' 를 emit 한다(routes/_shared.js 의 wireAbortOnDisconnect 가 이 차이로
  // "우리가 끝낸 종료"와 "클라이언트가 끊은 종료"를 가른다).
  res.simulateClientDisconnect = () => res.emit('close')
  res.getChunks = () => chunks
  res.getText = () => chunks.join('')
  res.getEvents = () => {
    // SSE 프레이밍(§4.2: "event: <type>\ndata: <json>\n\n")을 그대로 파싱한다.
    const text = chunks.join('')
    const events = []
    for (const block of text.split('\n\n')) {
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '))
      if (!dataLine) continue
      try {
        events.push(JSON.parse(dataLine.slice('data: '.length)))
      } catch {
        // ping 등 JSON 이 아닌 줄은 건너뛴다
      }
    }
    return events
  }
  return res
}
