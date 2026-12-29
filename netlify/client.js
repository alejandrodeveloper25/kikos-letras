// The hosted client keeps the game's Socket.IO API and polls the room function.
function io() {
  const handlers = new Map()
  const queue = []
  let member
  let revision
  let phase
  let sending = false
  let poll
  let disconnected = false

  function start() {
    socket.connected = true
    handlers.get('connect')?.()
  }

  function schedule() {
    clearTimeout(poll)
    if (!member) return
    const delay = phase === 'intro' || phase === 'steal' ? 350 : ['playing', 'review'].includes(phase) ? 750 : 1500
    poll = setTimeout(() => enqueue('sync', {}), delay)
  }

  async function send({ event, payload, ack }) {
    const code = payload.code || member?.code
    const token = payload.token || member?.token
    const response = await fetch('/.netlify/functions/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, payload, code, token, revision }),
      signal: AbortSignal.timeout(8000)
    })
    if (!response.ok) throw new Error('Error de conexión')
    const result = await response.json()
    const reply = result.response
    disconnected = false
    if (reply.token || (event === 'watch' && reply.ok)) member = { code: reply.code || code, token: reply.token }
    if (event === 'leave' || (event === 'sync' && !reply.ok)) {
      member = revision = phase = undefined
      if (event === 'sync') handlers.get('disconnect')?.('io server disconnect')
    }
    ack?.(null, reply)
    if (result.state) {
      phase = result.state.phase
      handlers.get('state')?.(result.state)
    }
    if (member) revision = result.revision
  }

  async function drain() {
    if (sending) return
    sending = true
    clearTimeout(poll)
    while (queue.length) {
      const request = queue.shift()
      try {
        await send(request)
      } catch (error) {
        if (!disconnected && member) handlers.get('disconnect')?.('transport error')
        disconnected = true
        request.ack?.(error)
        if (!member && ['watch', 'resume'].includes(request.event)) {
          poll = setTimeout(() => enqueue(request.event, request.payload, request.ack), 2000)
        }
      }
    }
    sending = false
    if (member) schedule()
  }

  function enqueue(event, payload, ack) {
    queue.push({ event, payload, ack })
    drain()
  }

  const socket = {
    connected: false,
    on(event, callback) { handlers.set(event, callback) },
    timeout() { return socket },
    emit: enqueue,
    connect: start
  }
  setTimeout(start, 0)
  return socket
}
