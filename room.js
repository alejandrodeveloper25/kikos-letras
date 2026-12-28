'use strict'

const { randomInt, randomUUID } = require('node:crypto')
const QRCode = require('qrcode')

const libraries = require('./public/libraries')
const options = Object.keys(libraries)
const alphabet = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'

function requireAction(condition, message = 'Esta acción ya no está disponible.') {
  if (!condition) throw new Error(message)
}

function configure(room, { rounds = 5, seconds = 10, libraries: selected = room.libraries || options }) {
  requireAction(Number.isInteger(rounds) && rounds >= 1 && rounds <= 10, 'Elige entre 1 y 10 rondas.')
  requireAction([10, 15, 20, 30].includes(seconds), 'Elige el tiempo por turno.')
  requireAction(Array.isArray(selected) && selected.length > 0 &&
    selected.every(name => options.includes(name)) && new Set(selected).size === selected.length,
    'Elige al menos una biblioteca de temas.')
  room.rounds = rounds
  room.seconds = seconds
  room.libraries = selected
}

function addPlayer(room, { name, avatar }) {
  requireAction(room.phase === 'lobby', 'La partida ya comenzó.')
  requireAction(room.players.length < 16, 'La sala está llena.')
  requireAction(typeof name === 'string' && name.trim() && name.trim().length <= 20, 'Escribe un nombre de hasta 20 caracteres.')
  requireAction(Number.isInteger(avatar) && avatar >= 0 && avatar < 36, 'Elige un avatar.')
  const player = {
    id: randomUUID(), token: randomUUID(), name: name.trim(), avatar,
    score: 0, points: 0, left: false
  }
  room.players.push(player)
  return player
}

function snapshot(room) {
  return {
    code: room.code, url: room.url, qr: room.qr, host: room.host,
    phase: room.phase, round: room.round, rounds: room.rounds, seconds: room.seconds,
    theme: room.theme, alphabet, options, libraries: room.libraries,
    turn: room.turn, active: room.active,
    deadline: room.deadline, now: Date.now(), history: room.history,
    players: room.players.map(({ id, name, avatar, socket, points, score }) => ({
      id, name, avatar, online: Boolean(socket), points, score
    }))
  }
}

function broadcast(room) {
  room.updated = Date.now()
  const state = snapshot(room)
  for (const player of room.players) player.socket?.emit('state', { ...state, me: player.id })
  for (const screen of room.screens) screen.emit('state', { ...state, me: null })
}

function reset(room) {
  room.phase = 'lobby'
  room.round = 0
  room.theme = ''
  room.history = []
  room.active = null
  room.deadline = 0
  room.players = room.players.filter(player => player.socket)
  for (const player of room.players) {
    player.points = 0
    player.score = 0
  }
}

function startRound(room) {
  room.phase = 'playing'
  room.theme = room.themes.splice(randomInt(room.themes.length), 1)[0]
  room.history = []
  for (const player of room.players) player.points = 0
  const first = room.round % room.players.length
  room.order = [...room.players.slice(first), ...room.players.slice(0, first)].map(player => player.id)
  room.round++
  nextTurn(room)
}

function nextTurn(room) {
  room.active = null
  while (room.order.length && !room.active) {
    const id = room.order.shift()
    if (room.players.some(player => player.id === id && player.socket)) room.active = id
  }
  if (!room.active) {
    room.phase = room.round === room.rounds ? 'final' : 'results'
    room.deadline = 0
    return
  }
  room.turn++
  room.deadline = Date.now() + room.seconds * 1000
  if (!room.local) return
  room.timer = setTimeout(() => {
    finishTurn(room, null)
    broadcast(room)
  }, room.seconds * 1000)
}

function finishTurn(room, letter) {
  clearTimeout(room.timer)
  room.history.push({ id: room.active, letter })
  if (letter !== null) {
    const player = room.players.find(member => member.id === room.active)
    player.points++
    player.score++
  }
  nextTurn(room)
}

async function newRoom(code, url, data, local) {
  const room = { code, local, players: [], turn: 0 }
  if (local) room.screens = new Set()
  configure(room, data)
  reset(room)
  const player = addPlayer(room, data)
  room.host = player.id
  room.url = url + '/?join=' + code
  room.qr = await QRCode.toDataURL(room.url, { width: 420, margin: 2 })
  return room
}

function act(room, player, event, data) {
  requireAction(player && (event === 'play' || room.host === player.id))
  switch (event) {
    case 'configure':
      requireAction(room.phase === 'lobby')
      configure(room, data)
      break
    case 'start':
      requireAction(room.phase === 'lobby')
      requireAction(room.players.filter(other => other.socket).length >= 2, 'Se necesitan al menos dos jugadores.')
      room.players = room.players.filter(other => other.socket)
      room.themes = room.libraries.flatMap(name => libraries[name])
      startRound(room)
      break
    case 'play': {
      const { round, turn, letter } = data
      requireAction(room.phase === 'playing' && round === room.round && turn === room.turn)
      requireAction(room.active === player.id, 'Espera tu turno.')
      if (letter !== null) {
        requireAction(typeof letter === 'string' && letter.length === 1 && alphabet.includes(letter), 'Elige una letra.')
        requireAction(!room.history.some(entry => entry.letter === letter), 'Esa letra ya se usó.')
      }
      finishTurn(room, letter)
      break
    }
    case 'next':
      requireAction(room.phase === 'results' && data.round === room.round)
      startRound(room)
      break
    case 'rematch':
      requireAction(room.phase === 'final')
      reset(room)
      break
    default:
      throw new Error('Acción desconocida.')
  }
}

// On Netlify each request gets a fresh JSON snapshot. Polls advance the
// deadline and refresh presence in place of timers and Socket.IO connections.
async function processRoom({ room, event, payload, token, url }) {
  let player
  let changed = false
  let response = { ok: true }
  const now = Date.now()
  try {
    if (event === 'create') {
      room = await newRoom(String(randomInt(100000, 1000000)), url, payload, false)
      player = room.players[0]
    } else if (event === 'join') {
      if (room.phase === 'lobby') {
        room.players = room.players.filter(member => !member.left && now - member.lastSeen < 10000)
      }
      player = addPlayer(room, payload)
    } else if (event !== 'watch' && !(event === 'sync' && !token)) {
      player = room.players.find(member => !member.left && member.token === token)
      requireAction(player, 'Tu sesión ya no está disponible.')
    }
    if (event === 'leave') {
      player.left = true
      changed = true
    } else if (player && (event !== 'sync' || now - player.lastSeen >= 4000 || !player.socket)) {
      player.lastSeen = now
      changed = true
    }
    for (const member of room.players) {
      const online = !member.left && now - member.lastSeen < 10000
      if (member.socket !== online) {
        member.socket = online
        changed = true
      }
    }
    if (room.phase === 'lobby') room.players = room.players.filter(member => member.socket)
    if (!room.players.some(member => member.id === room.host && member.socket)) {
      const host = room.players.find(member => member.socket)?.id || null
      if (host !== room.host) changed = true
      room.host = host
    }
    const expired = room.phase === 'playing' && now >= room.deadline
    if (room.phase === 'playing' && (expired ||
        !room.players.some(member => member.id === room.active && member.socket))) {
      finishTurn(room, null)
      changed = true
    }
    if (['create', 'join', 'resume'].includes(event)) {
      response = { ok: true, code: room.code, token: player.token }
    } else if (!['sync', 'watch', 'leave'].includes(event)) {
      requireAction(!expired, 'Se acabó el tiempo.')
      act(room, player, event, payload)
      changed = true
    }
  } catch (error) {
    response = { ok: false, error: error.message }
  }
  if (!response.ok && !player) return { response }
  if (changed) room.updated = now
  const state = event === 'leave' ? undefined : { ...snapshot(room), me: player?.id ?? null }
  return { room, response, state, changed }
}

module.exports = { addPlayer, act, broadcast, newRoom, requireAction, finishTurn, processRoom }
