'use strict'

const { randomInt, randomUUID } = require('node:crypto')
const QRCode = require('qrcode')

const libraries = require('./public/libraries')
const words = require('./kiko-words')
const { chooseChallenge, matchesChallenge } = require('./challenges')
const options = Object.keys(libraries)
const alphabet = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'
const introMs = 5000
const stealMs = 3000
const kikoMs = 2500
const commonLetters = 'MPCASRTDBL'
const difficult = [...'JKÑQWXYZ']
const teams = ['red', 'blue']
const ladder = [
  { seconds: 20, difficulty: 'easy' },
  { seconds: 15, difficulty: 'easy' },
  { seconds: 12, difficulty: 'normal' },
  { seconds: 10, difficulty: 'hard' },
  { seconds: 8, difficulty: 'hard' }
]
const solo = mode => mode === 'duel' || mode === 'ladder'
const weeklySettings = {
  rounds: 5, seconds: 10, libraries: options, mode: 'classic', book: 'standard',
  review: false, tiebreak: false, teams: false, rescue: false, bonus: false,
  freeLetter: false, hints: false, steal: false, challenges: false
}

function weeklyChallenge() {
  const weekMs = 7 * 86400000
  const monday = Date.UTC(1970, 0, 5)
  const week = Math.floor((Date.now() - monday) / weekMs)
  const id = new Date(monday + week * weekMs).toISOString().slice(0, 10)
  const pool = Object.values(libraries).flat()
  // A stride coprime to the catalog size cycles through the entire set.
  const themes = Array.from({ length: weeklySettings.rounds }, (_, index) =>
    pool[((week * weeklySettings.rounds + index) * 37) % pool.length])
  return { id, themes }
}

function requireAction(condition, message = 'Esta acción ya no está disponible.') {
  if (!condition) throw new Error(message)
}

function activateWeekly(room) {
  room.regularSettings = Object.fromEntries(Object.keys(weeklySettings).map(key => [key, room[key]]))
  Object.assign(room, weeklySettings)
  room.weekly = true
  room.weeklyId = weeklyChallenge().id
}

function applyMode(room, mode) {
  room.mode = mode
  room.steal = mode === 'classic' && Boolean(room.steal)
  if (!solo(mode)) return
  room.book = 'standard'
  if (!room.libraries.length) room.libraries = options
  room.teams = room.review = room.tiebreak = room.rescue = room.bonus = room.freeLetter = false
  if (mode === 'ladder') {
    room.rounds = ladder.length
    room.cleared ??= 0
  }
}

function configure(room, {
  rounds = 5, seconds = 10, libraries: selected = room.libraries || options,
  mode, review = room.review ?? false, tiebreak = room.tiebreak ?? false,
  teams = room.teams ?? false, rescue = room.rescue ?? false, bonus = room.bonus ?? false,
  book = room.book || 'standard', freeLetter = room.freeLetter ?? false,
  hints = room.hints ?? false, weekly = room.weekly ?? false,
  steal = room.steal ?? false, difficulty = room.difficulty || 'normal',
  challenges = room.challenges ?? false
}) {
  requireAction([review, tiebreak, teams, rescue, bonus, freeLetter, hints, weekly, steal, challenges]
    .every(value => typeof value === 'boolean'), 'Revisa las reglas de la sala.')
  if (mode === undefined) mode = room.regularSettings?.mode || room.mode || 'classic'
  requireAction(['classic', 'elimination', 'chain', 'duel', 'ladder'].includes(mode), 'Elige un modo de juego.')
  requireAction(['easy', 'normal', 'hard'].includes(difficulty), 'Elige la dificultad de Kiko.')
  requireAction(!solo(mode) || room.players.filter(player => player.socket || player.grace).length <= 1,
    'Este modo es para una persona. Elige otro modo para jugar en grupo.')
  if (room.weekly) {
    requireAction(!weekly, 'Desactiva el reto semanal para cambiar los ajustes.')
    Object.assign(room, room.regularSettings)
    applyMode(room, mode)
    room.weekly = false
    room.weeklyId = room.weeklyThemes = room.regularSettings = null
    return
  }
  if (weekly && room.mode) return activateWeekly(room)
  requireAction(['standard', 'mixed', 'only'].includes(book), 'Elige el libro de la partida.')
  requireAction(Number.isInteger(rounds) && rounds >= 1 && rounds <= 10, 'Elige entre 1 y 10 rondas.')
  requireAction([10, 15, 20, 30].includes(seconds), 'Elige el tiempo por turno.')
  requireAction(Array.isArray(selected) && (book === 'only' || selected.length > 0) &&
    selected.every(name => options.includes(name)) && new Set(selected).size === selected.length,
    'Elige al menos una biblioteca de temas.')
  room.rounds = rounds
  room.seconds = seconds
  room.libraries = selected
  room.review = review
  room.tiebreak = tiebreak
  room.teams = teams
  room.rescue = rescue
  room.bonus = bonus
  room.book = book
  room.freeLetter = freeLetter
  room.hints = hints
  room.difficulty = difficulty
  room.steal = steal
  room.challenges = challenges
  applyMode(room, mode)
  if (weekly) activateWeekly(room)
}

function balanceTeams(room) {
  room.players.forEach((player, index) => { player.team = teams[index % 2] })
}

function addPlayer(room, { name, avatar }) {
  requireAction(room.phase === 'lobby', 'La partida ya comenzó.')
  requireAction(!solo(room.mode) || !room.players.length, 'Esta sala está en modo individual.')
  requireAction(room.players.length < 16, 'La sala está llena.')
  requireAction(typeof name === 'string' && name.trim() && name.trim().length <= 20, 'Escribe un nombre de hasta 20 caracteres.')
  requireAction(Number.isInteger(avatar) && avatar >= 0 && avatar < 36, 'Elige un avatar.')
  const player = {
    id: randomUUID(), token: randomUUID(), name: name.trim(), avatar,
    score: 0, points: 0, left: false, eliminated: false, rescueUsed: false, topic: ''
  }
  room.players.push(player)
  balanceTeams(room)
  return player
}

function setTopic(room, player, { topic }) {
  requireAction(room.phase === 'lobby' && !room.weekly)
  requireAction(typeof topic === 'string' && topic.length <= 48, 'Usa hasta 48 caracteres para el tema.')
  player.topic = topic.trim().replace(/\s+/g, ' ')
}

function uniqueTopics(topics) {
  const names = new Map()
  for (const topic of topics) {
    if (topic) names.set(topic.normalize().toLocaleLowerCase('es'), topic)
  }
  return [...names.values()]
}

function groupTopics(room) {
  return uniqueTopics(room.players.filter(player => player.socket).map(player => player.topic))
}

function prepareThemes(room) {
  if (room.weekly) {
    const challenge = weeklyChallenge()
    room.weeklyId = challenge.id
    room.weeklyThemes = challenge.themes
    room.themes = [...challenge.themes]
    room.customTopics = []
    return
  }
  const standard = room.book === 'only' ? [] : room.libraries.flatMap(name => libraries[name])
  const custom = room.book === 'standard' ? [] : groupTopics(room)
  requireAction(room.book !== 'only' || custom.length >= room.rounds,
    'Se necesita un tema distinto del grupo por cada ronda.')
  room.pool = uniqueTopics([...standard, ...custom])
  room.customTopics = custom
  room.themes = [...room.pool]
}

function teamTotals() {
  return { red: 0, blue: 0 }
}

function winnerTeam(room) {
  if (!room.teams || room.teamScores.red === room.teamScores.blue) return null
  return room.teamScores.red > room.teamScores.blue ? 'red' : 'blue'
}

function leaders(room) {
  if (room.teams) {
    if (winnerTeam(room)) return []
    return room.players.filter(player => player.socket || player.grace).map(player => player.id)
  }
  const score = Math.max(...room.players.map(player => player.score))
  return room.players.filter(player => player.score === score && (player.socket || player.grace)).map(player => player.id)
}

function reviewMove(room) {
  const last = room.history.at(-1)
  if (!room.review || room.reviewed || !last?.letter || !['playing', 'results', 'final', 'review'].includes(room.phase)) return null
  return { id: last.id, letter: last.letter }
}

function isChain(room) {
  return room.mode === 'chain' && !room.tieBreak
}

function continuousClassic(room) {
  return (room.mode === 'classic' || solo(room.mode)) && !room.weekly && !room.tieBreak
}

function availablePlayers(room) {
  return room.players.filter(player => player.socket || player.grace || player.bot)
}

function usedLetters(room) {
  if (isChain(room)) return []
  return room.history.filter(entry => entry.letter && !entry.released).map(entry => entry.letter)
}

function snapshot(room) {
  const step = room.mode === 'ladder' ? ladder[room.round ? room.round - 1 : room.cleared] : null
  return {
    code: room.code, url: room.url, qr: room.qr, host: room.host,
    phase: room.phase, round: room.round, rounds: room.rounds, seconds: room.tieBreak ? 5 : step?.seconds ?? room.seconds,
    theme: room.theme, alphabet, options, libraries: room.libraries, mode: room.tieBreak ? 'elimination' : room.mode || 'classic', introMs,
    review: Boolean(room.review), reviewMove: reviewMove(room), tiebreak: Boolean(room.tiebreak),
    teams: Boolean(room.teams), teamScores: room.teamScores || teamTotals(), teamPoints: room.teamPoints || teamTotals(),
    winnerTeam: winnerTeam(room), rescue: Boolean(room.rescue), bonus: Boolean(room.bonus),
    bonusLetters: room.bonusLetters || [], book: room.book || 'standard',
    topicCount: groupTopics(room).length, customTheme: Boolean(room.customTheme),
    hints: Boolean(room.hints), freeLetter: Boolean(room.freeLetter) && !isChain(room),
    difficulty: step?.difficulty || room.difficulty || 'normal', steal: Boolean(room.steal),
    challenges: Boolean(room.challenges), challenge: room.roundChallenge ?? null,
    cleared: room.mode === 'ladder' ? room.cleared : 0,
    ...(step ? { steps: ladder } : {}),
    stolenFrom: room.stolenFrom ?? null,
    freedLetter: room.freedLetter ?? null,
    usedLetters: usedLetters(room),
    requiredLetter: isChain(room) ? room.history.findLast(entry => entry.letter)?.letter ?? null : null,
    weekly: Boolean(room.weekly), weeklyId: room.weeklyId ?? null,
    weeklyThemes: room.weekly && room.phase === 'final' ? room.weeklyThemes : [],
    tiePending: Boolean(room.tiePending), tieBreak: Boolean(room.tieBreak),
    tiePlayers: room.tieBreak ? room.tiePlayers : room.tiePending ? leaders(room) : [],
    turn: room.turn, active: room.active,
    deadline: room.deadline, now: Date.now(), history: room.history,
    players: room.players.map(({ id, name, avatar, socket, points, score, eliminated, team, rescueUsed, bot }) => ({
      id, name, avatar, online: Boolean(socket || bot), points, score, eliminated: Boolean(eliminated), team, rescueUsed: Boolean(rescueUsed),
      ...(bot ? { bot: true } : {})
    }))
  }
}

function broadcast(room) {
  room.updated = Date.now()
  const state = snapshot(room)
  for (const player of room.players) player.socket?.emit('state', { ...state, me: player.id, topic: player.topic || '' })
  for (const screen of room.screens) screen.emit('state', { ...state, me: null, topic: '' })
}

function reset(room) {
  if (room.mode === 'ladder' && room.cleared === ladder.length) room.cleared = 0
  if (room.weekly) {
    room.weeklyId = weeklyChallenge().id
    room.weeklyThemes = null
  }
  room.tiePending = room.tieBreak = room.reviewed = false
  room.tiePlayers = []
  room.challenge = null
  room.roundChallenge = null
  room.phase = 'lobby'
  room.teamScores = teamTotals()
  room.teamPoints = teamTotals()
  room.bonusLetters = []
  room.customTheme = false
  room.round = 0
  room.theme = ''
  room.history = []
  room.stolenFrom = null
  room.freedLetter = null
  room.active = null
  room.deadline = 0
  room.players = room.players.filter(player => player.socket)
  balanceTeams(room)
  for (const player of room.players) {
    player.points = 0
    player.score = 0
    player.eliminated = false
    player.rescueUsed = false
  }
}

function startRound(room) {
  if (room.tiePending) {
    const candidates = leaders(room)
    if (room.teams) {
      const sides = new Set(room.players.filter(player => candidates.includes(player.id)).map(player => player.team))
      if (sides.size < 2) {
        for (const team of sides) room.teamScores[team]++
        return finishRound(room)
      }
    } else if (candidates.length < 2) {
      if (candidates.length === 1) room.players.find(player => player.id === candidates[0]).score++
      return finishRound(room)
    }
    room.tieBreak = true
    room.tiePlayers = candidates
    room.tiePending = false
  }
  room.phase = 'intro'
  if (!room.themes.length) {
    const pool = room.pool || room.libraries.flatMap(name => libraries[name])
    room.themes = pool.filter(theme => pool.length === 1 || theme !== room.theme)
  }
  room.theme = room.weekly ? room.themes.shift() : room.themes.splice(randomInt(room.themes.length), 1)[0]
  room.customTheme = room.customTopics?.includes(room.theme) || false
  room.roundChallenge = room.challenges ? chooseChallenge(room.customTheme ? null : room.theme, room.roundChallenge) : null
  room.bonusLetters = []
  if (room.bonus && room.mode === 'classic' && !room.tieBreak) {
    const choices = [...difficult]
    while (room.bonusLetters.length < 3) room.bonusLetters.push(choices.splice(randomInt(choices.length), 1)[0])
  }
  room.teamPoints = teamTotals()
  room.history = []
  room.stolenFrom = null
  room.freedLetter = null
  room.reviewed = false
  for (const player of room.players) {
    player.points = 0
    if (room.mode === 'ladder') player.score = 0
    player.eliminated = (room.tieBreak || room.mode === 'elimination') && !player.socket
  }
  const ids = room.tieBreak ? room.tiePlayers : room.players.map(player => player.id)
  if (room.teams) {
    const sides = teams.map(team => {
      const members = room.players.filter(player => player.team === team && ids.includes(player.id))
      const first = room.round % members.length
      return [...members.slice(first), ...members.slice(0, first)].map(player => player.id)
    })
    room.order = []
    let side = room.round % 2
    while (sides.some(members => members.length)) {
      if (sides[side].length) room.order.push(sides[side].shift())
      side = 1 - side
    }
  } else {
    const first = room.round % ids.length
    room.order = [...ids.slice(first), ...ids.slice(0, first)]
  }
  room.round++
  room.active = room.order.find(id => room.players.some(player => player.id === id && (player.socket || player.bot))) || null
  schedule(room, introMs)
}

function schedule(room, duration) {
  clearTimeout(room.timer)
  room.deadline = Date.now() + duration
  if (!room.local) return
  room.timer = setTimeout(() => {
    advance(room)
    broadcast(room)
  }, duration)
}

function kikoAnswer(room) {
  const used = usedLetters(room)
  const challenge = room.roundChallenge
  const choices = words[room.theme].filter(word => !used.includes(word[0]) &&
    (!challenge || (word !== challenge.example && matchesChallenge(challenge, word))))
  if (!choices.length) return null
  const difficulty = room.mode === 'ladder' ? ladder[room.round - 1].difficulty : room.difficulty
  const common = choices.filter(word => commonLetters.includes(word[0]))
  const pool = difficulty === 'hard' && common.length ? common : choices
  if (difficulty === 'easy' && randomInt(room.mode === 'ladder' && room.round === 1 ? 2 : 3) === 0) return null
  if (room.mode === 'ladder' && room.round === ladder.length && common.length) {
    return common.reduce((best, word) => commonLetters.indexOf(word[0]) < commonLetters.indexOf(best[0]) ? word : best)
  }
  return pool[randomInt(pool.length)]
}

function canSteal(room, player) {
  if (!player.socket || player.id === room.active) return false
  return !room.teams || player.team !== room.players.find(member => member.id === room.active).team
}

function advance(room) {
  if (room.phase === 'intro') {
    room.phase = 'playing'
    nextTurn(room)
    return
  }
  if (room.phase === 'steal') {
    room.phase = 'playing'
    nextTurn(room)
    return
  }
  const player = room.players.find(member => member.id === room.active)
  if (player.bot) {
    const word = kikoAnswer(room)
    finishTurn(room, word?.[0] ?? null, { word })
    return
  }
  if (room.steal && continuousClassic(room) && !room.stolenFrom && player.socket &&
      room.players.some(member => canSteal(room, member))) {
    room.history.push({ id: player.id, letter: null })
    room.order.push(player.id)
    room.phase = 'steal'
    room.turn++
    schedule(room, stealMs)
    return
  }
  const rescued = Boolean(room.rescue && (room.mode === 'elimination' || room.tieBreak) &&
    player.socket && !player.rescueUsed)
  finishTurn(room, null, { rescued })
}

function claimSteal(room, player, { round, turn }) {
  requireAction(room.phase === 'steal' && room.round === round && room.turn === turn, 'El robo de turno ya terminó.')
  requireAction(canSteal(room, player), 'Este turno es para los demás jugadores.')
  room.stolenFrom = room.active
  room.active = player.id
  room.phase = 'playing'
  room.turn++
  schedule(room, room.seconds * 1000)
}

function finishRound(room) {
  clearTimeout(room.timer)
  room.active = null
  room.stolenFrom = null
  room.deadline = 0
  if (room.mode === 'ladder') {
    const [human, kiko] = room.players
    if (human.socket && human.score > kiko.score) room.cleared = room.round
    room.phase = room.cleared === room.round && room.round < ladder.length ? 'results' : 'final'
    return
  }
  const last = room.round >= room.rounds
  const tied = room.teams ? !winnerTeam(room) &&
    new Set(room.players.filter(member => member.socket || member.grace).map(member => member.team)).size === 2
    : leaders(room).length > 1
  room.tiePending = Boolean(last && room.tiebreak && tied)
  room.phase = last && !room.tiePending ? 'final' : 'results'
}

function survivors(room) {
  return room.players.filter(player => !player.eliminated && (player.socket || player.grace) &&
    (!room.tieBreak || room.tiePlayers.includes(player.id)))
}

function finishElimination(room) {
  const remaining = survivors(room)
  const count = room.teams ? new Set(remaining.map(player => player.team)).size : remaining.length
  if (count > 1 && usedLetters(room).length < alphabet.length) return false
  for (const player of remaining) {
    if (!player.socket) continue
    player.points = 1
    if (room.teams) {
      if (!room.teamPoints[player.team]) room.teamScores[player.team]++
      room.teamPoints[player.team] = 1
    } else player.score++
  }
  finishRound(room)
  return true
}

function nextTurn(room) {
  if ((room.tieBreak || room.mode === 'elimination') && finishElimination(room)) return
  if (continuousClassic(room)) {
    const players = availablePlayers(room)
    // A missed bonus attempt cannot count as the claimant's regular pass.
    const lastTurns = room.history.filter(move => !move.stolen || move.letter).slice(-players.length)
    const everyonePassed = players.every(player => lastTurns.some(move => move.id === player.id && !move.letter))
    if (players.length < 2 || everyonePassed || usedLetters(room).length === alphabet.length) return finishRound(room)
  }
  if (room.teams && room.history.length && room.active) {
    const current = room.players.find(member => member.id === room.active)
    const opponent = room.order.findIndex(id => room.players.some(player =>
      player.id === id && player.team !== current.team && !player.eliminated && (player.socket || player.grace)))
    if (opponent > 0) room.order.unshift(room.order.splice(opponent, 1)[0])
  }
  while (room.order.length) {
    const id = room.order.shift()
    const player = room.players.find(member => member.id === id)
    if (player.eliminated || (!player.socket && !player.grace && !player.bot)) continue
    room.active = id
    room.turn++
    const seconds = room.mode === 'ladder' ? ladder[room.round - 1].seconds : room.seconds
    schedule(room, player.bot ? kikoMs : room.tieBreak ? 5000 : seconds * 1000)
    return
  }
  finishRound(room)
}

function scoreLetter(room, player, letter, sign) {
  const amount = (room.bonusLetters?.includes(letter) ? 2 : 1) * sign
  player.points += amount
  player.score += amount
  if (room.teams) {
    room.teamPoints[player.team] += amount
    room.teamScores[player.team] += amount
  }
}

function releaseLetter(room, { round, turn, letter }) {
  requireAction(room.phase === 'playing' && round === room.round && turn === room.turn)
  requireAction(room.freeLetter && !isChain(room), 'Letra libre no está disponible.')
  requireAction(!room.freedLetter, 'Ya se liberó una letra en esta ronda.')
  const entry = room.history.find(item => item.letter && item.letter === letter)
  requireAction(entry, 'Elige una letra usada.')
  entry.released = true
  room.freedLetter = letter
  room.turn++
}

function finishTurn(room, letter, { rescued, word } = {}) {
  room.reviewed = false
  const move = { id: room.active, letter }
  if (rescued) move.rescued = true
  if (word) move.word = word
  if (room.stolenFrom) move.stolen = true
  room.history.push(move)
  const player = room.players.find(member => member.id === room.active)
  if (room.tieBreak || room.mode === 'elimination') {
    if (rescued) player.rescueUsed = true
    player.eliminated = letter === null && !rescued
    if (!player.eliminated) room.order.push(player.id)
  } else {
    if (letter !== null) scoreLetter(room, player, letter, 1)
    if (room.stolenFrom) {
      room.active = room.stolenFrom
      room.stolenFrom = null
    } else if (continuousClassic(room) && (player.socket || player.grace || player.bot)) {
      room.order.push(player.id)
    }
  }
  nextTurn(room)
}

function playerLeft(room, player) {
  if (player.bot) return
  if (room.phase === 'lobby') balanceTeams(room)
  if (room.phase === 'steal') {
    if (availablePlayers(room).length < 2) finishRound(room)
    return
  }
  if (room.phase !== 'intro' && room.phase !== 'playing') return
  if (room.tieBreak && !room.tiePlayers.includes(player.id)) return
  if (room.tieBreak || room.mode === 'elimination') player.eliminated = true
  if (room.phase === 'intro') {
    if (solo(room.mode) && availablePlayers(room).length < 2) return finishRound(room)
    if (room.active === player.id) {
      room.active = room.order.find(id => room.players.some(member => member.id === id && member.socket)) || null
    }
    return
  }
  if (room.active === player.id) finishTurn(room, null)
  else if (room.tieBreak || room.mode === 'elimination') finishElimination(room)
  else if (continuousClassic(room) && availablePlayers(room).length < 2) finishRound(room)
}

function pauseForReview(room, { round, turn }) {
  requireAction(round === room.round && turn === room.turn && room.phase !== 'review' && reviewMove(room))
  room.challenge = { phase: room.phase, remaining: Math.max(0, room.deadline - Date.now()) }
  clearTimeout(room.timer)
  room.phase = 'review'
  room.deadline = 0
  room.turn++
}

function rejectMove(room) {
  const last = room.history.at(-1)
  const letter = last.letter
  last.letter = null
  const player = room.players.find(member => member.id === last.id)
  if (room.tieBreak || room.mode === 'elimination') {
    player.eliminated = true
    room.order = room.order.filter(id => id !== player.id)
    // The last letter may have ended the round and awarded points to all survivors.
    if (room.phase !== 'playing') {
      for (const member of room.players) {
        if (!room.teams) member.score -= member.points
        member.points = 0
      }
      if (room.teams) {
        for (const team of teams) room.teamScores[team] -= room.teamPoints[team]
        room.teamPoints = teamTotals()
      }
      room.tiePending = false
      room.phase = 'playing'
      nextTurn(room)
    } else {
      finishElimination(room)
    }
  } else {
    scoreLetter(room, player, letter, -1)
    if (continuousClassic(room) && room.phase !== 'playing' && availablePlayers(room).length > 1) {
      room.phase = 'playing'
      room.tiePending = false
      nextTurn(room)
    } else if (room.phase !== 'playing') finishRound(room)
  }
}

function resolveReview(room, { round, turn, accepted }) {
  requireAction(room.phase === 'review' && round === room.round && turn === room.turn)
  requireAction(typeof accepted === 'boolean', 'Elige si la palabra vale.')
  const { phase, remaining } = room.challenge
  room.phase = phase
  room.challenge = null
  room.reviewed = true
  room.turn++
  if (!accepted) rejectMove(room)
  if (room.phase !== 'playing') return
  if (phase === 'playing') schedule(room, remaining)
  for (const player of room.players) {
    if (!player.socket && !player.grace) playerLeft(room, player)
  }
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

function startGame(room) {
  requireAction(room.phase === 'lobby')
  requireAction(solo(room.mode) || room.players.filter(other => other.socket).length >= 2, 'Se necesitan al menos dos jugadores.')
  prepareThemes(room)
  room.players = room.players.filter(other => other.socket)
  if (solo(room.mode)) {
    if (room.mode === 'ladder') room.round = room.cleared
    room.players.push({ id: randomUUID(), name: 'Kiko', avatar: 0, bot: true, score: 0, points: 0 })
  }
  balanceTeams(room)
  startRound(room)
}

function act(room, player, event, data) {
  requireAction(player && (['play', 'topic', 'steal'].includes(event) || room.host === player.id))
  switch (event) {
    case 'topic':
      setTopic(room, player, data)
      break
    case 'configure':
      requireAction(room.phase === 'lobby')
      configure(room, data)
      break
    case 'start':
      startGame(room)
      break
    case 'play': {
      const { round, turn, letter } = data
      requireAction(room.phase === 'playing' && round === room.round && turn === room.turn)
      requireAction(room.active === player.id, 'Espera tu turno.')
      if (letter !== null) {
        requireAction(typeof letter === 'string' && letter.length === 1 && alphabet.includes(letter), 'Elige una letra.')
        requireAction(!usedLetters(room).includes(letter), 'Esa letra ya se usó.')
      }
      finishTurn(room, letter)
      break
    }
    case 'steal':
      claimSteal(room, player, data)
      break
    case 'free':
      releaseLetter(room, data)
      break
    case 'review':
      pauseForReview(room, data)
      break
    case 'resolve':
      resolveReview(room, data)
      break
    case 'next':
      requireAction(room.phase === 'results' && data.round === room.round)
      startRound(room)
      break
    case 'rematch':
      requireAction(room.phase === 'final')
      const retry = data?.retry === true && room.mode === 'ladder' && room.cleared < room.round
      reset(room)
      if (retry) startGame(room)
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
    if (room.phase === 'lobby') {
      room.players = room.players.filter(member => member.socket)
      balanceTeams(room)
    }
    if (!room.players.some(member => member.id === room.host && member.socket)) {
      const host = room.players.find(member => member.socket)?.id || null
      if (host !== room.host) changed = true
      room.host = host
    }
    const expired = ['playing', 'steal'].includes(room.phase) && now >= room.deadline
    for (const member of room.players) {
      if (!member.socket) playerLeft(room, member)
    }
    if (['intro', 'playing', 'steal'].includes(room.phase) && now >= room.deadline) {
      advance(room)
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
  const state = event === 'leave' ? undefined : { ...snapshot(room), me: player?.id ?? null, topic: player?.topic || '' }
  return { room, response, state, changed }
}

module.exports = { addPlayer, act, broadcast, newRoom, requireAction, advance, playerLeft, processRoom }
