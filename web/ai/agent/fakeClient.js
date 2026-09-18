// §7 [C] 진단 전용 — Anthropic API 를 전혀 부르지 않는 가짜 모델 클라이언트.
// `AI_FAKE_MODEL=1` 일 때만 agent/loop.js 가 이 팩토리를 쓴다. 이 파일은 `@anthropic-ai/sdk` 를
// import 하지 않고 네트워크 호출을 전혀 하지 않는다 — ANTHROPIC_API_KEY 가 있어도 나갈 길이
// 없다(loop.js 의 createClient 분기 자체가 `new Anthropic(...)` 을 아예 안 만든다).
//
// 매 턴 turnDelayMs 만큼 "생각 중"인 것처럼 지연시킨 뒤 무해한 도구 호출(get_data_inventory)을
// 반환한다. 이 지연 창 동안 클라이언트를 죽여 req/res 의 close 전파와 signal abort 가 실제
// HTTP 요청·응답 객체를 통해 제대로 작동하는지 본다(§7[C] — 실제 모델 호출 없이 서버 자체의
// 연결 종료 처리만 재현). 진짜 @anthropic-ai/sdk 의 MessageStream 계약을 흉내 낸다: 전달받은
// signal 이 abort 되면 finalMessage() 가 AbortError 로 reject 된다.

function makeAbortError() {
  const err = new Error('Request was aborted.')
  err.name = 'AbortError'
  return err
}

export function createFakeMessagesClient({ turnDelayMs = Number(process.env.AI_FAKE_TURN_DELAY_MS) || 8000 } = {}) {
  let turn = 0
  return {
    messages: {
      stream(_params, options = {}) {
        const signal = options.signal
        const myTurn = turn++
        console.error(`[jungcheck-ai][FAKE] stream() 호출 turn=${myTurn} (실제 API 아님, turnDelayMs=${turnDelayMs})`)
        return {
          on() {}, // 이 진단은 텍스트 델타를 쓰지 않는다
          finalMessage() {
            return new Promise((resolve, reject) => {
              if (signal?.aborted) {
                reject(makeAbortError())
                return
              }
              const timer = setTimeout(() => {
                cleanup()
                console.error(`[jungcheck-ai][FAKE] turn=${myTurn} 정상 완료(지연 ${turnDelayMs}ms 다 채움 — abort 안 걸렸다는 뜻)`)
                resolve({
                  stop_reason: 'tool_use',
                  usage: { output_tokens: 50, input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
                  content: [{ type: 'tool_use', id: `fake_t${myTurn}`, name: 'get_data_inventory', input: { scope: 'generated', search: null } }],
                })
              }, turnDelayMs)
              function onAbort() {
                cleanup()
                console.error(`[jungcheck-ai][FAKE] turn=${myTurn} signal abort 로 reject`)
                reject(makeAbortError())
              }
              function cleanup() {
                clearTimeout(timer)
                signal?.removeEventListener('abort', onAbort)
              }
              signal?.addEventListener('abort', onAbort)
            })
          },
        }
      },
    },
  }
}

// §③ message_delta 단위 테스트 전용 — 턴별 텍스트·최종 메시지를 미리 정해둔 스크립트대로
// 그대로 재생한다(지연·abort 시뮬레이션 없음, 즉시 resolve). createFakeMessagesClient 와 달리
// "이 턴에서 정확히 이 텍스트가 나온 뒤 이 도구를 부른다"를 결정적으로 고정해야 하는 테스트
// (예: 마지막 턴에서만 message_delta 가 나가는지)에 쓴다. 이 파일도 실제 API 를 전혀 안 부른다.
// turns: [{ textChunks?: string[], message: {stop_reason, usage, content} }, ...]
export function createScriptedFakeClient(turns) {
  let call = 0
  return {
    messages: {
      stream(_params, options = {}) {
        const signal = options.signal
        if (signal?.aborted) {
          return { on() {}, finalMessage: () => Promise.reject(makeAbortError()) }
        }
        const turn = turns[call]
        call++
        if (!turn) throw new Error(`createScriptedFakeClient: turns(${turns.length}개) 보다 stream() 이 더 호출됨 (call ${call})`)
        return {
          on(event, cb) {
            if (event !== 'text') return
            for (const chunk of turn.textChunks ?? []) cb(chunk)
          },
          finalMessage: () => Promise.resolve(turn.message),
        }
      },
    },
    callCount: () => call,
  }
}
