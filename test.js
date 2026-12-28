'use strict'

const assert = require('node:assert/strict')
const { once } = require('node:events')
const { test } = require('node:test')
const { io } = require('socket.io-client')
const { createGame } = require('./server')
const libraries = require('./public/libraries')

test('Todas las bibliotecas tienen temas distintos y suficientes para una partida', () => {
  const themes = Object.values(libraries).flat()
  assert.equal(new Set(themes).size, themes.length)
  for (const topics of Object.values(libraries)) assert.ok(topics.length >= 10)
})

async function setup(t) {
  const server = createGame().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const clients = []
  t.after(() => {
    clients.forEach(client => client.disconnect())
    server.close()
  })
  async function connect() {
    const client = io(url, { transports: ['websocket'], reconnection: false })
    clients.push(client)
    await once(client, 'connect')
    client.on('state', state => { client.state = state })
    return client
  }
  return connect
}

async function send(client, event, payload = {}, expected = true) {
  const response = await client.timeout(2000).emitWithAck(event, payload)
  assert.equal(response.ok, expected, event + ': ' + response.error)
  return response
}

async function until(client, predicate) {
  const signal = AbortSignal.timeout(2000)
  while (!client.state || !predicate(client.state)) await once(client, 'state', { signal })
  return client.state
}

async function play(client, letter, expected = true) {
  const { round, turn } = client.state
  return send(client, 'play', { round, turn, letter }, expected)
}

test('Sala, pantalla de grupo, turnos, letras únicas y revancha', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const screen = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0 })
  await send(host, 'start', {}, false)
  await send(screen, 'watch', { code })
  const lobby = await until(screen, state => state.phase === 'lobby')
  assert.equal(lobby.me, null)
  assert.equal(lobby.players.length, 1)
  assert.equal(lobby.players[0].token, undefined)
  assert.match(lobby.qr, /^data:image\/png;base64,/)
  assert.equal(lobby.alphabet, 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ')
  assert.deepEqual(lobby.libraries, lobby.options)
  assert.deepEqual(lobby.options, Object.keys(libraries))
  const settings = { rounds: 2, seconds: 15, libraries: ['Viajes', 'Naturaleza'] }
  await send(screen, 'configure', settings, false)
  await send(host, 'configure', { ...settings, libraries: [] }, false)
  await send(host, 'configure', { ...settings, libraries: ['Inexistente'] }, false)
  await send(host, 'configure', settings)
  await send(guest, 'join', { code, name: 'Mara', avatar: 24 })
  await send(guest, 'start', {}, false)
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.active, first.me)
  assert.ok(first.deadline - first.now > 14500 && first.deadline - first.now <= 15000)
  assert.deepEqual(first.libraries, settings.libraries)
  await until(guest, state => state.phase === 'playing')
  await until(screen, state => state.phase === 'playing')
  await play(screen, 'A', false)
  await play(guest, 'A', false)
  await play(host, 'AB', false)
  await play(host, 'Ñ')
  const second = await until(guest, state => state.active === state.me)
  await play(guest, 'Ñ', false)
  await play(guest, null)
  const result = await until(screen, state => state.phase === 'results')
  assert.deepEqual(result.history, [{ id: first.me, letter: 'Ñ' }, { id: second.me, letter: null }])
  assert.deepEqual(result.players.map(player => player.score), [1, 0])
  await send(host, 'next', { round: 1 })
  const next = await until(guest, state => state.round === 2)
  assert.notEqual(next.theme, first.theme)
  assert.equal(next.active, second.me)
  assert.deepEqual(next.history, [])
  await play(guest, 'Ñ')
  await until(host, state => state.active === state.me && state.round === 2)
  await play(host, 'B')
  const final = await until(screen, state => state.phase === 'final')
  assert.deepEqual(final.players.map(player => player.score), [2, 1])
  await send(host, 'rematch')
  const again = await until(host, state => state.phase === 'lobby')
  assert.deepEqual(again.players.map(player => player.score), [0, 0])
  assert.deepEqual(again.libraries, settings.libraries)
  await send(host, 'start')
  await send(host, 'play', { round: 1, turn: first.turn, letter: 'A' }, false)
})

test('Una biblioteca limita el sorteo a sus temas sin repetirlos', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0 })
  await send(guest, 'join', { code, name: 'Nilo', avatar: 25 })
  await send(host, 'configure', { rounds: 10, seconds: 10, libraries: ['Viajes'] })
  await send(host, 'start')
  const allowed = libraries.Viajes
  const drawn = new Set()
  for (let round = 1; round <= 10; round++) {
    const [first, second] = round % 2 ? [host, guest] : [guest, host]
    const state = await until(first, state => state.round === round && state.active === state.me)
    assert.ok(allowed.includes(state.theme))
    drawn.add(state.theme)
    await play(first, 'A')
    await until(second, state => state.round === round && state.active === state.me)
    await play(second, 'B')
    if (round < 10) await send(host, 'next', { round })
  }
  assert.equal(drawn.size, 10)
})

test('Reconexión durante el turno, vencimiento y cambio de anfitrión', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const session = await send(host, 'create', { name: 'Kiko', avatar: 0, rounds: 2, seconds: 20 })
  await send(guest, 'join', { code: session.code, name: 'Nilo', avatar: 25 })
  const original = global.setTimeout
  let expire
  t.mock.method(global, 'setTimeout', (fn, ms, ...args) => {
    if (ms === 20000 && !expire) expire = fn
    return original(fn, ms, ...args)
  })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  host.disconnect()
  await until(guest, state => !state.players[0].online)
  const resumed = await connect()
  await send(resumed, 'resume', session)
  const restored = await until(resumed, state => state.phase === 'playing')
  assert.equal(restored.deadline, first.deadline)
  assert.equal(restored.active, first.me)
  expire()
  const second = await until(guest, state => state.active === state.me)
  assert.deepEqual(second.history, [{ id: first.me, letter: null }])
  await play(guest, 'C')
  await send(resumed, 'next', { round: 1 })
  await until(guest, state => state.round === 2)
  await play(guest, 'A')
  await until(resumed, state => state.active === state.me)
  await send(resumed, 'leave')
  const final = await until(guest, state => state.phase === 'final')
  assert.equal(final.host, second.me)
  assert.deepEqual(final.players.map(player => player.score), [0, 2])
})

test('Funciones de Netlify conservan los turnos y la pantalla del grupo entre solicitudes', async t => {
  const { processRoom } = require('./room')
  let room
  async function send(event, token, payload = {}) {
    const result = await processRoom({
      room: JSON.parse(JSON.stringify(room || null)), event, token, payload, url: 'https://example.org'
    })
    if (result.changed) room = result.room
    return result
  }
  const host = await send('create', null, { name: 'Kiko', avatar: 0, rounds: 1 })
  const guest = await send('join', null, { name: 'Mara', avatar: 24 })
  const screen = await send('watch')
  assert.equal(screen.state.me, null)
  assert.equal(screen.state.players[0].token, undefined)
  assert.equal(screen.state.url, 'https://example.org/?join=' + host.response.code)
  assert.equal((await send('start')).response.ok, false)
  assert.equal((await send('start', guest.response.token)).response.ok, false)
  const first = await send('start', host.response.token)
  assert.equal(first.state.active, first.state.me)
  const letter = { round: 1, turn: first.state.turn, letter: 'Ñ' }
  assert.equal((await send('play', host.response.token, letter)).response.ok, true)
  assert.equal((await send('play', host.response.token, letter)).response.ok, false)
  const second = await send('sync')
  assert.equal(second.state.active, guest.state.me)
  assert.equal(second.state.players[0].score, 1)
  assert.equal((await send('play', guest.response.token, { ...letter, turn: second.state.turn })).response.ok, false)
  room.deadline = Date.now() - 1
  const final = await send('sync')
  assert.equal(final.state.phase, 'final')
  assert.deepEqual(final.state.history.map(entry => entry.letter), ['Ñ', null])
  const again = await send('rematch', host.response.token)
  assert.equal(again.state.phase, 'lobby')
  assert.deepEqual(again.state.players.map(player => player.score), [0, 0])
})
