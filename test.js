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
  const original = global.setTimeout
  t.mock.method(global, 'setTimeout', (fn, ms, ...args) => original(fn, ms === 5000 ? 20 : ms, ...args))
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

async function passAround(...players) {
  for (const player of players) {
    await until(player, state => state.phase === 'playing' && state.active === state.me)
    await play(player, null)
  }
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
  assert.equal(lobby.mode, 'classic')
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
  const intro = await until(host, state => state.phase === 'intro')
  assert.equal(intro.active, intro.me)
  assert.ok(intro.deadline - intro.now > 4500)
  assert.equal(intro.introMs, 5000)
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.theme, intro.theme)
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
  await passAround(host)
  const result = await until(screen, state => state.phase === 'results')
  assert.deepEqual(result.history.map(move => move.letter), ['Ñ', null, null])
  assert.deepEqual(result.players.map(player => player.score), [1, 0])
  await send(host, 'next', { round: 1 })
  const next = await until(guest, state => state.round === 2 && state.phase === 'playing')
  assert.notEqual(next.theme, first.theme)
  assert.equal(next.active, second.me)
  assert.deepEqual(next.history, [])
  await play(guest, 'Ñ')
  await until(host, state => state.active === state.me && state.round === 2)
  await play(host, 'B')
  const third = await until(guest, state => state.turn > next.turn && state.active === state.me)
  assert.equal(third.theme, next.theme)
  assert.equal(third.round, 2)
  assert.deepEqual(third.usedLetters, ['Ñ', 'B'])
  assert.ok(third.deadline - third.now > 14500)
  await play(guest, 'C')
  await passAround(host, guest)
  const final = await until(screen, state => state.phase === 'final')
  assert.deepEqual(final.players.map(player => player.score), [2, 2])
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
    const state = await until(first, state => state.round === round && state.phase === 'playing' && state.active === state.me)
    assert.ok(allowed.includes(state.theme))
    drawn.add(state.theme)
    await play(first, 'A')
    await until(second, state => state.round === round && state.active === state.me)
    await play(second, 'B')
    await passAround(first, second)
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
  await passAround(resumed, guest)
  await send(resumed, 'next', { round: 1 })
  await until(guest, state => state.round === 2 && state.phase === 'playing')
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
  const intro = await send('start', host.response.token)
  assert.equal(intro.state.phase, 'intro')
  assert.equal((await send('play', host.response.token, { round: 1, turn: intro.state.turn, letter: 'A' })).response.ok, false)
  room.deadline = Date.now() - 1
  const first = await send('sync', host.response.token)
  assert.equal(first.state.phase, 'playing')
  assert.ok(first.state.deadline - first.state.now > 9500)
  assert.equal(first.state.active, first.state.me)
  const letter = { round: 1, turn: first.state.turn, letter: 'Ñ' }
  assert.equal((await send('play', host.response.token, letter)).response.ok, true)
  assert.equal((await send('play', host.response.token, letter)).response.ok, false)
  const second = await send('sync')
  assert.equal(second.state.active, guest.state.me)
  assert.equal(second.state.players[0].score, 1)
  assert.equal((await send('play', guest.response.token, { ...letter, turn: second.state.turn })).response.ok, false)
  const third = await send('play', guest.response.token, { ...letter, turn: second.state.turn, letter: 'B' })
  assert.equal(third.state.active, first.state.me)
  assert.equal(third.state.theme, first.state.theme)
  assert.deepEqual(third.state.usedLetters, ['Ñ', 'B'])
  await send('play', host.response.token, { ...letter, turn: third.state.turn, letter: 'C' })
  room.deadline = Date.now() - 1
  assert.equal((await send('sync')).state.active, first.state.me)
  room.deadline = Date.now() - 1
  const final = await send('sync')
  assert.equal(final.state.phase, 'final')
  assert.deepEqual(final.state.history.map(entry => entry.letter), ['Ñ', 'B', 'C', null, null])
  const again = await send('rematch', host.response.token)
  assert.equal(again.state.phase, 'lobby')
  assert.deepEqual(again.state.players.map(player => player.score), [0, 0])
})

test('Eliminación repite turnos y puntúa solo a quien sobrevive a la ronda', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0 })
  await send(guest, 'join', { code, name: 'Mara', avatar: 24 })
  await send(guest, 'configure', { mode: 'elimination' }, false)
  await send(host, 'configure', { mode: 'other' }, false)
  await send(host, 'configure', { mode: 'elimination', rounds: 2 })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.mode, 'elimination')
  await play(host, 'A')
  await until(guest, state => state.active === state.me)
  await play(guest, 'B')
  const third = await until(host, state => state.turn > first.turn && state.active === state.me)
  assert.deepEqual(third.players.map(player => player.score), [0, 0])
  await send(host, 'play', { round: 1, turn: first.turn, letter: 'C' }, false)
  await play(host, 'A', false)
  await play(host, null)
  const result = await until(host, state => state.phase === 'results')
  assert.deepEqual(result.players.map(player => player.eliminated), [true, false])
  assert.deepEqual(result.players.map(player => player.score), [0, 1])
  await send(host, 'next', { round: 1 })
  const second = await until(guest, state => state.round === 2 && state.phase === 'playing')
  assert.equal(second.active, second.me)
  assert.deepEqual(second.players.map(player => player.eliminated), [false, false])
  assert.deepEqual(second.players.map(player => player.points), [0, 0])
  await play(guest, null)
  const final = await until(host, state => state.phase === 'final')
  assert.deepEqual(final.players.map(player => player.score), [1, 1])
  await send(host, 'rematch')
  const lobby = await until(host, state => state.phase === 'lobby')
  assert.equal(lobby.mode, 'elimination')
  assert.deepEqual(lobby.players.map(player => player.eliminated), [false, false])
})

test('En Netlify, agotar las letras da un punto a cada superviviente', async () => {
  const { processRoom } = require('./room')
  let room
  async function request(event, token, payload = {}) {
    const result = await processRoom({
      room: structuredClone(room), event, token, payload, url: 'https://example.org'
    })
    assert.equal(result.response.ok, true, result.response.error)
    room = result.room
    return result
  }
  const host = await request('create', null, { name: 'Kiko', avatar: 0, mode: 'elimination', rounds: 1 })
  const guest = await request('join', null, { name: 'Mara', avatar: 24 })
  await request('start', host.response.token)
  room.deadline = Date.now() - 1
  const first = await request('sync')
  for (const [index, letter] of [...first.state.alphabet].entries()) {
    const token = index % 2 ? guest.response.token : host.response.token
    await request('play', token, { round: 1, turn: room.turn, letter })
  }
  const final = await request('sync')
  assert.equal(final.state.phase, 'final')
  assert.deepEqual(final.state.players.map(player => player.score), [1, 1])
  assert.equal(final.state.history.length, 27)
})

test('Clásico permite jugar las 27 letras y reabre la ronda si se rechaza la última', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0, rounds: 1, review: true })
  await send(guest, 'join', { code, name: 'Mara', avatar: 24 })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  for (const [index, letter] of [...first.alphabet].entries()) {
    const player = index % 2 ? guest : host
    await until(player, state => state.active === state.me)
    await play(player, letter)
  }
  const final = await until(host, state => state.phase === 'final')
  assert.deepEqual(final.players.map(player => player.score), [14, 13])
  await send(host, 'review', { round: 1, turn: final.turn })
  const paused = await until(host, state => state.phase === 'review')
  await send(host, 'resolve', { round: 1, turn: paused.turn, accepted: false })
  const resumed = await until(guest, state => state.phase === 'playing' && state.active === state.me)
  assert.equal(resumed.usedLetters.length, 26)
  assert.equal(resumed.theme, first.theme)
  await play(guest, 'Z')
  const corrected = await until(host, state => state.phase === 'final' && state.turn > paused.turn)
  assert.deepEqual(corrected.players.map(player => player.score), [13, 14])
})

test('Solo el anfitrión puede revisar la última letra y el reloj conserva el tiempo', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0 })
  await send(guest, 'join', { code, name: 'Mara', avatar: 24 })
  await send(host, 'configure', { review: 'yes' }, false)
  await send(host, 'configure', { tiebreak: 1 }, false)
  await send(host, 'configure', { review: true, rounds: 1 })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.reviewMove, null)
  await play(host, 'A')
  const second = await until(guest, state => state.active === state.me)
  const action = { round: second.round, turn: second.turn }
  await send(guest, 'review', action, false)
  await send(host, 'review', { ...action, turn: first.turn }, false)
  await send(host, 'review', action)
  const paused = await until(guest, state => state.phase === 'review')
  assert.equal(paused.deadline, 0)
  assert.deepEqual(paused.reviewMove, { id: first.me, letter: 'A' })
  await play(guest, 'B', false)
  const verdict = { round: paused.round, turn: paused.turn, accepted: false }
  await send(guest, 'resolve', verdict, false)
  await send(host, 'resolve', { ...verdict, accepted: null }, false)
  await send(host, 'resolve', verdict)
  const resumed = await until(guest, state => state.phase === 'playing' && state.turn > paused.turn)
  assert.equal(resumed.active, second.active)
  assert.ok(resumed.deadline - resumed.now > 9500)
  assert.equal(resumed.reviewMove, null)
  assert.equal(resumed.players[0].score, 0)
  await send(host, 'resolve', verdict, false)
  await send(guest, 'play', { ...action, letter: 'A' }, false)
  await play(guest, 'A')
  await passAround(host, guest)
  const final = await until(host, state => state.phase === 'final')
  assert.deepEqual(final.players.map(player => player.score), [0, 1])
  await send(host, 'review', { round: 1, turn: final.turn }, false)
})

test('Desempate con líderes, cinco segundos, revisión de la última letra y revancha', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const other = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0, rounds: 1, tiebreak: true, review: true })
  await send(guest, 'join', { code, name: 'Mara', avatar: 24 })
  await send(other, 'join', { code, name: 'Nilo', avatar: 25 })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  await play(host, null)
  await until(guest, state => state.me === state.active)
  await play(guest, 'A')
  await until(other, state => state.me === state.active)
  await play(other, 'B')
  await passAround(host, guest, other)
  const tied = await until(host, state => state.tiePending)
  assert.equal(tied.phase, 'results')
  assert.deepEqual(tied.tiePlayers, [guest.state.me, other.state.me])
  await send(host, 'next', { round: 1 })
  const extra = await until(host, state => state.phase === 'playing' && state.tieBreak)
  assert.equal(extra.mode, 'elimination')
  assert.equal(extra.seconds, 5)
  assert.ok(extra.deadline - extra.now > 4500)
  assert.notEqual(extra.theme, first.theme)
  await play(host, 'A', false)
  const active = extra.active === guest.state.me ? guest : other
  await until(active, state => state.phase === 'playing' && state.tieBreak)
  await play(active, 'Ñ')
  const move = await until(host, state => state.reviewMove?.letter === 'Ñ')
  await send(host, 'review', { round: 2, turn: move.turn })
  const paused = await until(host, state => state.phase === 'review')
  await send(host, 'resolve', { round: 2, turn: paused.turn, accepted: false })
  const final = await until(host, state => state.phase === 'final')
  assert.equal(final.players.find(player => player.id === extra.active).eliminated, true)
  assert.deepEqual(final.players.map(player => player.score).sort(), [0, 1, 2])
  await send(host, 'rematch')
  const lobby = await until(host, state => state.phase === 'lobby')
  assert.equal(lobby.tieBreak, false)
  assert.equal(lobby.mode, 'classic')
  assert.equal(lobby.seconds, 10)
  assert.equal(lobby.review, true)
  assert.equal(lobby.tiebreak, true)
})

test('En Netlify una revisión guarda el tiempo restante y puede deshacer un empate', async () => {
  const { processRoom } = require('./room')
  let room
  async function request(event, token, payload = {}) {
    const result = await processRoom({ room: structuredClone(room), event, token, payload, url: 'https://example.org' })
    assert.equal(result.response.ok, true, result.response.error)
    room = result.room
    return result
  }
  const host = await request('create', null, { name: 'Kiko', avatar: 0, rounds: 1, review: true, tiebreak: true })
  const guest = await request('join', null, { name: 'Mara', avatar: 24 })
  const token = host.response.token
  await request('start', token)
  room.deadline = Date.now() - 1
  await request('sync')
  await request('play', token, { round: 1, turn: room.turn, letter: 'A' })
  room.deadline = Date.now() + 2000
  await request('review', token, { round: 1, turn: room.turn })
  assert.equal((await request('sync')).state.phase, 'review')
  await request('resolve', token, { round: 1, turn: room.turn, accepted: true })
  assert.ok(room.deadline - Date.now() <= 2000)
  await request('play', guest.response.token, { round: 1, turn: room.turn, letter: 'B' })
  assert.equal(room.phase, 'playing')
  await request('review', token, { round: 1, turn: room.turn })
  const corrected = await request('resolve', token, { round: 1, turn: room.turn, accepted: false })
  assert.equal(corrected.state.phase, 'playing')
  assert.equal(corrected.state.tiePending, false)
  assert.deepEqual(corrected.state.players.map(player => player.score), [1, 0])
  assert.deepEqual(corrected.state.usedLetters, ['A'])
})

test('El libro del grupo mantiene el secreto y exige temas distintos para cada ronda', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const screen = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0 })
  await send(guest, 'join', { name: 'Mara', avatar: 24, code })
  await send(screen, 'watch', { code })
  await send(host, 'configure', { book: 'only', libraries: [], rounds: 2 })
  await send(guest, 'topic', { topic: '  Palabras   de Colombia  ' })
  await send(host, 'topic', { topic: 'palabras de colombia' })
  await send(host, 'start', {}, false)
  await send(screen, 'topic', { topic: 'Otro' }, false)
  await send(host, 'topic', { topic: 'A'.repeat(49) }, false)
  await send(host, 'topic', { topic: 'Cosas del patio' })
  const lobby = await until(screen, state => state.topicCount === 2)
  assert.equal(lobby.topic, '')
  assert.equal(JSON.stringify(lobby).includes('Colombia'), false)
  assert.equal(JSON.stringify(lobby).includes('patio'), false)
  assert.equal((await until(guest, state => state.topicCount === 2)).topic, 'Palabras de Colombia')
  assert.equal((await until(host, state => state.topicCount === 2)).topic, 'Cosas del patio')
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.customTheme, true)
  await send(guest, 'topic', { topic: 'Nuevo' }, false)
  await play(host, 'A')
  await until(guest, state => state.me === state.active)
  await play(guest, 'B')
  await passAround(host, guest)
  await until(host, state => state.phase === 'results')
  await send(host, 'next', { round: 1 })
  const second = await until(guest, state => state.round === 2 && state.phase === 'playing')
  assert.equal(second.customTheme, true)
  assert.deepEqual(new Set([first.theme, second.theme]), new Set(['Palabras de Colombia', 'Cosas del patio']))
})

test('Equipos alternan integrantes y descuentan dos puntos al rechazar una letra difícil', async t => {
  const connect = await setup(t)
  const members = await Promise.all([connect(), connect(), connect(), connect()])
  const [host, ...guests] = members
  const { code } = await send(host, 'create', {
    name: 'Kiko', avatar: 0, rounds: 1, teams: true, review: true, bonus: true, tiebreak: true
  })
  for (const [i, guest] of guests.entries()) await send(guest, 'join', { name: 'Mara ' + i, avatar: i, code })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.deepEqual(first.players.map(player => player.team), ['red', 'blue', 'red', 'blue'])
  assert.equal(new Set(first.bonusLetters).size, 3)
  await play(host, first.bonusLetters[0])
  const second = await until(guests[0], state => state.active === state.me)
  assert.deepEqual(second.teamScores, { red: 2, blue: 0 })
  await send(host, 'review', { round: 1, turn: second.turn })
  const paused = await until(host, state => state.phase === 'review')
  await send(host, 'resolve', { round: 1, turn: paused.turn, accepted: false })
  for (const [i, guest] of guests.entries()) {
    const next = await until(guest, state => state.phase === 'playing' && state.active === state.me)
    if (!i) assert.deepEqual(next.teamScores, { red: 0, blue: 0 })
    await play(guest, ['A', 'B', null][i])
  }
  await passAround(host, guests[0], guests[1])
  const tied = await until(host, state => state.tiePending)
  assert.deepEqual(tied.teamScores, { red: 1, blue: 1 })
  assert.equal(tied.tiePlayers.length, 4)
  await send(host, 'next', { round: 1 })
  const extra = await until(guests[2], state => state.phase === 'playing' && state.tieBreak)
  assert.equal(extra.active, extra.me)
  assert.deepEqual(extra.bonusLetters, [])
  await play(guests[2], null)
  await until(members[2], state => state.active === state.me && state.tieBreak)
  await play(members[2], 'L')
  await until(members[1], state => state.active === state.me && state.tieBreak)
  await play(members[1], null)
  const result = await until(host, state => state.phase === 'final')
  assert.equal(result.winnerTeam, 'red')
  assert.deepEqual(result.teamScores, { red: 2, blue: 1 })
  assert.deepEqual(result.teamPoints, { red: 1, blue: 0 })
})

test('El comodín solo se consume por tiempo y una vez por partida en Netlify', async () => {
  const { processRoom } = require('./room')
  let room
  async function request(event, token, payload = {}) {
    const result = await processRoom({ room: structuredClone(room), event, token, payload, url: 'https://example.org' })
    assert.equal(result.response.ok, true, result.response.error)
    room = result.room
    return result
  }
  const host = await request('create', null, { name: 'Kiko', avatar: 0, rounds: 2, rescue: true, mode: 'elimination' })
  const guest = await request('join', null, { name: 'Mara', avatar: 24 })
  const token = host.response.token
  await request('topic', guest.response.token, { topic: 'Cosas de mi barrio' })
  assert.equal((await request('watch')).state.topic, '')
  assert.equal((await request('sync', token)).state.topic, '')
  assert.equal((await request('sync', guest.response.token)).state.topic, 'Cosas de mi barrio')
  await request('start', token)
  room.deadline = Date.now() - 1
  await request('sync')
  room.deadline = Date.now() - 1
  const rescued = await request('sync')
  assert.equal(rescued.state.history[0].rescued, true)
  assert.equal(rescued.state.players[0].rescueUsed, true)
  assert.equal(rescued.state.players[0].eliminated, false)
  await request('play', guest.response.token, { round: 1, turn: room.turn, letter: null })
  assert.equal(room.players[1].rescueUsed, false)
  await request('next', token, { round: 1 })
  room.deadline = Date.now() - 1
  await request('sync')
  await request('play', guest.response.token, { round: 2, turn: room.turn, letter: 'A' })
  room.deadline = Date.now() - 1
  const result = await request('sync')
  assert.equal(result.state.phase, 'final')
  assert.equal(result.state.players[0].eliminated, true)
  assert.deepEqual(result.state.players.map(player => player.score), [1, 1])
  const lobby = await request('rematch', token)
  assert.deepEqual(lobby.state.players.map(player => player.rescueUsed), [false, false])
})

test('Cadena permite repetir letras y conserva la inicial tras un pase o rechazo', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const third = await connect()
  const { code } = await send(host, 'create', {
    name: 'Kiko', avatar: 0, rounds: 1, mode: 'chain', review: true, hints: true, freeLetter: true
  })
  await send(guest, 'join', { name: 'Mara', avatar: 24, code })
  await send(third, 'join', { name: 'Nilo', avatar: 25, code })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  assert.equal(first.requiredLetter, null)
  assert.equal(first.hints, true)
  assert.equal(first.freeLetter, false)
  await play(host, 'O')
  const second = await until(guest, state => state.active === state.me)
  assert.equal(second.requiredLetter, 'O')
  assert.deepEqual(second.usedLetters, [])
  await send(host, 'free', { round: 1, turn: second.turn, letter: 'O' }, false)
  await play(guest, 'O')
  const last = await until(third, state => state.active === state.me)
  assert.equal(last.requiredLetter, 'O')
  await play(third, 'A')
  const final = await until(host, state => state.phase === 'final')
  assert.equal(final.requiredLetter, 'A')
  assert.deepEqual(final.players.map(player => player.score), [1, 1, 1])
  await send(host, 'review', { round: 1, turn: final.turn })
  const paused = await until(host, state => state.phase === 'review')
  await send(host, 'resolve', { round: 1, turn: paused.turn, accepted: false })
  const corrected = await until(host, state => state.phase === 'final' && state.turn > paused.turn)
  assert.equal(corrected.requiredLetter, 'O')
  assert.deepEqual(corrected.players.map(player => player.score), [1, 1, 0])
  await send(host, 'rematch')
  await until(host, state => state.phase === 'lobby')
  await send(host, 'start')
  await until(host, state => state.phase === 'playing')
  await play(host, 'Ñ')
  await until(guest, state => state.active === state.me)
  await play(guest, null)
  assert.equal((await until(third, state => state.active === state.me)).requiredLetter, 'Ñ')
})

test('Letra libre desbloquea una sola letra sin alterar el reloj ni el puntaje', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const { code } = await send(host, 'create', { name: 'Kiko', avatar: 0, rounds: 2, freeLetter: true })
  await send(guest, 'join', { name: 'Mara', avatar: 24, code })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  await play(host, 'A')
  const next = await until(guest, state => state.active === state.me)
  const action = { round: 1, turn: next.turn, letter: 'A' }
  await send(guest, 'free', action, false)
  await send(host, 'free', { ...action, turn: first.turn }, false)
  await send(host, 'free', { ...action, letter: 'B' }, false)
  await send(host, 'free', action)
  const released = await until(guest, state => state.freedLetter === 'A')
  assert.equal(released.deadline, next.deadline)
  assert.equal(released.players[0].score, 1)
  assert.deepEqual(released.usedLetters, [])
  await send(host, 'free', { ...action, turn: released.turn }, false)
  await play(guest, 'A')
  await passAround(host, guest)
  const result = await until(host, state => state.phase === 'results')
  assert.deepEqual(result.usedLetters, ['A'])
  assert.deepEqual(result.players.map(player => player.score), [1, 1])
  await send(host, 'next', { round: 1 })
  const second = await until(guest, state => state.round === 2 && state.phase === 'playing')
  assert.equal(second.freedLetter, null)
  assert.deepEqual(second.usedLetters, [])
})

test('Reto semanal usa cinco temas iguales, bloquea ajustes y conserva la configuración anterior', async t => {
  const { processRoom } = require('./room')
  let now = Date.UTC(2026, 11, 27, 23, 59)
  t.mock.method(Date, 'now', () => now)
  async function challenge() {
    let room
    async function request(event, token, payload = {}, ok = true) {
      const result = await processRoom({ room: structuredClone(room), event, token, payload, url: 'https://example.org' })
      assert.equal(result.response.ok, ok, result.response.error)
      room = result.room
      return result
    }
    const host = await request('create', null, {
      name: 'Kiko', avatar: 0, rounds: 2, mode: 'chain', hints: true, teams: true, seconds: 20
    })
    const guest = await request('join', null, { name: 'Mara', avatar: 24 })
    const token = host.response.token
    await request('configure', guest.response.token, { weekly: true }, false)
    const lobby = await request('configure', token, { weekly: true })
    assert.equal(lobby.state.weekly, true)
    assert.equal(lobby.state.mode, 'classic')
    assert.equal(lobby.state.teams, false)
    assert.equal(lobby.state.hints, false)
    assert.equal(lobby.state.rounds, 5)
    assert.equal(lobby.state.seconds, 10)
    await request('configure', token, { rounds: 1 }, false)
    await request('topic', token, { topic: 'Cosas del patio' }, false)
    await request('start', token)
    const themes = []
    for (let round = 1; round <= 5; round++) {
      now = room.deadline + 1
      const first = await request('sync', token)
      themes.push(first.state.theme)
      assert.deepEqual(first.state.weeklyThemes, [])
      const order = [token, guest.response.token]
      if (round % 2 === 0) order.reverse()
      for (const [i, player] of order.entries()) {
        await request('play', player, { round, turn: room.turn, letter: i ? 'A' : 'B' })
      }
      if (round < 5) await request('next', token, { round })
    }
    const final = await request('sync', token)
    assert.equal(final.state.phase, 'final')
    assert.deepEqual(final.state.weeklyThemes, themes)
    assert.equal(new Set(themes).size, 5)
    const again = await request('rematch', token)
    assert.equal(again.state.weekly, true)
    const restored = await request('configure', token, { weekly: false })
    assert.equal(restored.state.weeklyId, null)
    assert.equal(restored.state.mode, 'chain')
    assert.equal(restored.state.hints, true)
    assert.equal(restored.state.teams, true)
    assert.equal(restored.state.rounds, 2)
    assert.equal(restored.state.seconds, 20)
    return { id: final.state.weeklyId, themes }
  }
  const first = await challenge()
  assert.equal(first.id, '2026-12-21')
  assert.deepEqual(await challenge(), first)
  now = Date.UTC(2026, 11, 28)
  const next = await challenge()
  assert.equal(next.id, '2026-12-28')
  assert.notDeepEqual(next.themes, first.themes)
})

test('En la sala, solo el primer rival que reclama el robo recibe el turno extra', async t => {
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const other = await connect()
  const { code } = await send(host, 'create', { name: 'Luz', avatar: 0 })
  await send(guest, 'join', { code, name: 'Mara', avatar: 1 })
  await send(other, 'join', { code, name: 'Nilo', avatar: 2 })
  await send(host, 'configure', { steal: true, seconds: 20 })
  const original = global.setTimeout
  let expire
  t.mock.method(global, 'setTimeout', (fn, ms, ...args) => {
    if (ms === 20000) expire = fn
    return original(fn, ms, ...args)
  })
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'playing')
  await send(guest, 'steal', { round: 1, turn: first.turn }, false)
  expire()
  const window = await until(host, state => state.phase === 'steal')
  assert.equal(window.active, first.me)
  assert.ok(window.deadline - window.now > 2900 && window.deadline - window.now <= 3000)
  const claim = { round: window.round, turn: window.turn }
  await send(host, 'steal', claim, false)
  const contenders = [guest, other]
  const replies = await Promise.all(contenders.map(player => player.timeout(2000).emitWithAck('steal', claim)))
  assert.equal(replies.filter(reply => reply.ok).length, 1)
  const winner = contenders[replies.findIndex(reply => reply.ok)]
  const bonus = await until(winner, state => state.phase === 'playing' && state.active === state.me)
  assert.ok(bonus.deadline - bonus.now > 19000)
  await send(winner, 'play', { ...claim, letter: 'A' }, false)
  await play(winner, 'A')
  const next = await until(guest, state => state.turn > bonus.turn)
  assert.equal(next.active, next.me)
  assert.deepEqual(next.history.map(move => move.letter), [null, 'A'])
  assert.equal(next.players.find(player => player.id === bonus.me).score, 1)
})

test('En Netlify, el robo expira sin reclamo y el turno extra no abre otro robo', async t => {
  const { processRoom } = require('./room')
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let room
  async function request(event, token, payload = {}, ok = true) {
    const result = await processRoom({ room: structuredClone(room), event, token, payload, url: 'https://example.org' })
    assert.equal(result.response.ok, ok, result.response.error)
    room = result.room
    return result
  }
  const host = await request('create', null, { name: 'Luz', avatar: 0, rounds: 1, steal: true })
  const guest = await request('join', null, { name: 'Mara', avatar: 1 })
  const a = host.response.token
  const b = guest.response.token
  await request('start', a)
  now = room.deadline
  await request('sync', a)
  await request('play', a, { round: 1, turn: room.turn, letter: null })
  assert.equal(room.phase, 'playing')
  await request('play', b, { round: 1, turn: room.turn, letter: 'A' })
  now += 5000
  await request('sync', b)
  now = room.deadline
  await request('sync', a)
  assert.equal(room.phase, 'steal')
  const claim = { round: 1, turn: room.turn }
  now = room.deadline
  await request('steal', b, claim, false)
  assert.equal(room.phase, 'playing')
  assert.equal(room.active, guest.state.me)
  await request('play', b, { round: 1, turn: room.turn, letter: 'B' })
  now += 5000
  await request('sync', b)
  now = room.deadline
  await request('sync', a)
  await request('steal', b, claim, false)
  await request('steal', b, { round: 1, turn: room.turn })
  now += 5000
  await request('sync', a)
  now = room.deadline
  await request('sync', b)
  assert.equal(room.phase, 'playing')
  assert.equal(room.active, guest.state.me)
  assert.deepEqual(room.history.map(move => move.letter), [null, 'A', null, 'B', null, null])
})

async function soloRoom(t, settings) {
  const { processRoom } = require('./room')
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let room
  let token
  async function request(event, payload = {}) {
    const result = await processRoom({ room: structuredClone(room), event, token, payload, url: 'https://example.org' })
    assert.equal(result.response.ok, true, result.response.error)
    room = result.room
    token ||= result.response.token
    return result.state
  }
  const host = await request('create', { name: 'Luz', avatar: 0 })
  await request('configure', settings)
  return {
    host, request,
    async advance() {
      now = room.deadline
      return request('sync')
    }
  }
}

test('Duelo en Netlify: Kiko responde con una inicial libre y sale de la sala al pedir revancha', async t => {
  const { host, request, advance } = await soloRoom(t, { mode: 'duel', rounds: 1 })
  const intro = await request('start')
  const bot = intro.players.find(player => player.bot)
  assert.equal(bot.name, 'Kiko')
  assert.equal(intro.players.length, 2)
  const first = await advance()
  assert.equal(first.active, host.me)
  const thinking = await request('play', { round: 1, turn: first.turn, letter: 'A' })
  assert.equal(thinking.active, bot.id)
  let state = await advance()
  const move = state.history.at(-1)
  assert.equal(move.id, bot.id)
  assert.equal(move.letter, move.word[0].toUpperCase().normalize('NFD').replace(/\u0301/g, '').normalize())
  assert.notEqual(move.letter, 'A')
  assert.deepEqual(state.usedLetters, ['A', move.letter])
  assert.equal(state.active, host.me)
  assert.equal(state.theme, first.theme)
  assert.deepEqual(state.players.map(player => player.score), [1, 1])
  for (let i = 0; state.phase === 'playing' && i <= first.alphabet.length; i++) {
    state = await request('play', { round: 1, turn: state.turn, letter: null })
    if (state.phase === 'playing') state = await advance()
  }
  assert.equal(state.phase, 'final')
  const lobby = await request('rematch')
  assert.equal(lobby.phase, 'lobby')
  assert.equal(lobby.players.length, 1)
  assert.equal(lobby.players[0].id, host.me)
})

test('El libro de los retos se activa desde la sala y todos ven la misma condición', async t => {
  const { matchesChallenge } = require('./challenges')
  const connect = await setup(t)
  const host = await connect()
  const guest = await connect()
  const screen = await connect()
  const { code } = await send(host, 'create', { name: 'Luz', avatar: 0 })
  await send(guest, 'join', { code, name: 'Mara', avatar: 1 })
  await send(screen, 'watch', { code })
  await send(guest, 'configure', { challenges: true }, false)
  await send(host, 'configure', { challenges: true, rounds: 2 })
  const lobby = await until(guest, state => state.challenges)
  assert.ok(!lobby.challenge)
  await send(host, 'start')
  const first = await until(host, state => state.phase === 'intro')
  assert.ok(first.challenge.label)
  assert.ok(matchesChallenge(first.challenge, first.challenge.example))
  for (const client of [guest, screen]) {
    const intro = await until(client, state => state.phase === 'intro')
    assert.deepEqual(intro.challenge, first.challenge)
  }
  await passAround(host, guest)
  await send(host, 'next', { round: 1 })
  const second = await until(screen, state => state.round === 2 && state.phase === 'intro')
  assert.notEqual(second.challenge.id, first.challenge.id)
})

test('En el duelo Kiko respeta la condición y reserva el ejemplo del libro', async t => {
  const { matchesChallenge } = require('./challenges')
  const { request, advance } = await soloRoom(t, { mode: 'duel', challenges: true, rounds: 1 })
  const intro = await request('start')
  const first = await advance()
  await request('play', { round: 1, turn: first.turn, letter: 'A' })
  const reply = await advance()
  const answer = reply.history.at(-1)
  assert.deepEqual(reply.challenge, intro.challenge)
  assert.ok(matchesChallenge(reply.challenge, answer.word))
  assert.notEqual(answer.word, reply.challenge.example)
  assert.notEqual(answer.letter, 'A')
})

test('La escalera conserva el último escalón superado y reinicia tras ganar los cinco', async t => {
  const words = require('./kiko-words')
  const { request, advance } = await soloRoom(t, { mode: 'ladder' })
  async function duel(round, win, event = 'next') {
    const intro = await request(event, { round: round - 1 })
    assert.equal(intro.round, round)
    assert.equal(intro.rounds, 5)
    assert.equal(intro.seconds, [20, 15, 12, 10, 8][round - 1])
    assert.equal(intro.difficulty, ['easy', 'easy', 'normal', 'hard', 'hard'][round - 1])
    assert.deepEqual(intro.players.map(player => player.score), [0, 0])
    let state = await advance()
    // Reservar las iniciales que conoce Kiko permite ganar sin fijar el sorteo.
    const letters = words[intro.theme].map(word => word[0]).join('') + intro.alphabet
    for (let turn = 0; state.phase === 'playing' && turn < 60; turn++) {
      if (state.active !== state.me) {
        state = await advance()
        continue
      }
      assert.equal(state.deadline - state.now, intro.seconds * 1000)
      const letter = win ? [...letters].find(key => !state.usedLetters.includes(key)) : null
      state = await request('play', { round, turn: state.turn, letter })
    }
    assert.equal(state.phase, win && round < 5 ? 'results' : 'final')
    assert.equal(state.cleared, win ? round : round - 1)
  }
  await duel(1, true, 'start')
  await duel(2, true)
  await duel(3, false)
  const lobby = await request('rematch')
  assert.equal(lobby.cleared, 2)
  await duel(3, true, 'start')
  await duel(4, true)
  await duel(5, true)
  await request('rematch')
  assert.equal((await request('start')).round, 1)
})
