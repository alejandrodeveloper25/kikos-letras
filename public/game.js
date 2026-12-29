'use strict'

const app = document.querySelector('#app')
const socket = io()
let screen = new URLSearchParams(location.search).get('screen')
const invite = new URLSearchParams(location.search).get('join') || ''
let session = JSON.parse(sessionStorage.getItem('letras') || 'null')
if (screen || invite && invite !== session?.code) session = null
let profile = JSON.parse(localStorage.getItem('letras-profile') || '{"name":"","avatar":0}')
let page = Math.floor(profile.avatar / 12)
let state
let offset = 0
let pending = false
let settingsDraft
let queuedSettings
let noticeTimer
const modes = { classic: 'Clásico', duel: 'Duelo contra Kiko', ladder: 'Escalera de Kiko', elimination: 'Eliminación', chain: 'Cadena de palabras', weekly: 'Reto semanal' }
const solo = mode => mode === 'duel' || mode === 'ladder'
const levels = { easy: 'Fácil', normal: 'Normal', hard: 'Difícil' }
const voice = document.querySelector('#voice')
const teamNames = { red: 'Rojo', blue: 'Azul' }
const bookOptions = { standard: 'Solo bibliotecas', mixed: 'Mezclar temas', only: 'Solo el grupo' }
let spokenTopic
let voiceEnabled
let audio
let recording
let announcement

// Keep the actual control under a finger until its content changes.
const rendered = new WeakMap()
function renderContent(container, markup) {
  if (rendered.get(container) === markup) return
  container.innerHTML = markup
  rendered.set(container, markup)
}

function updateVoice() {
  voice.hidden = !state
  voice.setAttribute('aria-pressed', Boolean(voiceEnabled))
  renderContent(voice, icon(voiceEnabled ? 'volume-2' : 'volume-x', 18) +
    (voiceEnabled ? 'Voz activa' : 'Activar voz'))
}

function prepareVoice() {
  if (!voiceEnabled) return
  if (!window.AudioContext) {
    voiceEnabled = false
    updateVoice()
    return notify('Este navegador no admite la voz de Kiko.')
  }
  audio = gameSound.unlock()
  recording ||= fetch('/assets/temas.m4a')
    .then(response => response.arrayBuffer())
    .then(data => audio.decodeAudioData(data))
    .catch(() => {
      recording = undefined
      notify('No se pudo cargar la voz de Kiko.')
    })
}

function stopVoice() {
  if (spokenTopic) window.speechSynthesis.cancel()
  spokenTopic = undefined
  announcement?.stop()
  announcement = undefined
}

function speak(text) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return
  spokenTopic = new SpeechSynthesisUtterance(text)
  spokenTopic.lang = 'es-MX'
  spokenTopic.rate = 1.12
  window.speechSynthesis.speak(spokenTopic)
}

async function announce() {
  if (!voiceEnabled || state?.phase !== 'intro') return
  if (state.customTheme) {
    speak('El tema es ' + state.theme + (state.challenge ? '. Reto. ' + state.challenge.label : ''))
    return
  }
  if (!recording) return
  const deadline = state.deadline
  const clip = announcements[state.theme]
  const buffer = await recording
  if (!buffer || !clip || !voiceEnabled || state?.phase !== 'intro' || state.deadline !== deadline) return
  const remaining = (deadline - Date.now() - offset) / 1000
  const delay = Math.max(0, remaining - state.introMs / 1000 + .65)
  if (remaining - delay < clip[1] || announcement) return
  announcement = audio.createBufferSource()
  announcement.buffer = buffer
  announcement.connect(audio.destination)
  const example = state.hints && hints[state.theme]
  const extra = state.challenge ? 'Reto. ' + state.challenge.label : example && 'Por ejemplo, ' + example
  if (extra && remaining - delay - clip[1] > 1) {
    announcement.onended = () => {
      if (voiceEnabled && state?.phase === 'intro' && state.deadline === deadline) speak(extra)
    }
  }
  announcement.start(audio.currentTime + delay, ...clip)
}

voice.onclick = () => {
  voiceEnabled = !voiceEnabled
  updateVoice()
  gameSound.update()
  stopVoice()
  if (voiceEnabled) {
    prepareVoice()
    announce()
  }
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char])
}

function icon(name, size = 21) {
  const key = name.replace(/(^|-)([a-z0-9])/g, (_, dash, letter) => letter.toUpperCase())
  const svg = lucide.createElement(lucide.icons[key])
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  svg.setAttribute('aria-hidden', 'true')
  return svg.outerHTML
}

function notify(message) {
  const notice = document.querySelector('#notice')
  clearTimeout(noticeTimer)
  notice.hidden = !message
  notice.textContent = message
  if (message) noticeTimer = setTimeout(() => { notice.hidden = true }, 4000)
}

function send(action, payload = {}) {
  if (!socket.connected) return notify('Reconectando con la sala…')
  if (action === 'create') {
    voiceEnabled = true
    prepareVoice()
  }
  if (pending) {
    if (action === 'configure') queuedSettings = payload
    return
  }
  pending = true
  socket.timeout(8000).emit(action, payload, (error, reply) => {
    pending = false
    if (action === 'configure') {
      const queued = queuedSettings
      queuedSettings = undefined
      if (queued && !error && reply.ok) return send('configure', queued)
      settingsDraft = undefined
      if (error || !reply.ok) restoreSettings()
    }
    if (error) return notify('Se perdió la conexión. Intenta de nuevo.')
    if (!reply.ok) {
      if (action === 'resume' || action === 'watch') reset()
      notify(reply.error)
      return
    }
    if (reply.token) {
      session = { code: reply.code, token: reply.token }
      sessionStorage.setItem('letras', JSON.stringify(session))
      localStorage.setItem('letras-profile', JSON.stringify(profile))
      history.replaceState(null, '', '/?join=' + session.code)
    }
    if (action === 'topic') {
      document.querySelector('#topic-dialog').close()
      notify(payload.topic ? 'Tema guardado en secreto.' : 'Tema retirado.')
    }
    if (action === 'leave') reset()
  })
}

function reset() {
  stopVoice()
  closeDialogs()
  voiceEnabled = undefined
  state = session = screen = null
  updateVoice()
  gameSound.update()
  settingsDraft = queuedSettings = undefined
  sessionStorage.removeItem('letras')
  history.replaceState(null, '', '/')
  landing()
}

function picker() {
  document.querySelector('#avatars').innerHTML = avatars.slice(page * 12, page * 12 + 12).map((name, index) => {
    const id = page * 12 + index
    const selected = id === profile.avatar
    return `<button type="button" class="avatar" data-avatar="${id}" aria-label="${name}" aria-pressed="${selected}" title="${name}">${face(id)}${selected ? icon('check', 14) : ''}</button>`
  }).join('')
  const preview = document.querySelector('.avatar-preview')
  if (preview) preview.innerHTML = `${face(profile.avatar)}<span>${avatars[profile.avatar]}</span>${icon('chevron-right', 18)}`
}

function landing(code = '') {
  document.body.className = 'home'
  document.querySelector('#leave').hidden = true
  rendered.delete(app)
  app.innerHTML = `<div class="cover">
      <h1 class="logo"><img src="/assets/kiko-libro.webp" alt="Kiko’s Letras"></h1>
    </div>
    <form class="paper signup">
      <h2>¡Vamos a jugar!</h2>
      <label for="name">Tu nombre</label>
      <div class="field">${icon('pencil')}<input id="name" required maxlength="20" autocomplete="nickname" placeholder="Escribe tu nombre" value="${esc(profile.name)}"></div>
      <button type="button" class="avatar-preview" data-action="avatars" aria-label="Elige tu avatar"></button>
      <div class="actions" id="entry">
        <button class="primary" value="create">${icon('plus-circle')} Crear sala</button>
        <button class="purple" type="button" data-action="code">${icon('log-in')} Unirme a sala</button>
      </div>
      <button class="duel-button" value="duel" formnovalidate>${face(0)} Duelo contra Kiko</button>
      <button type="button" class="browse" data-action="catalog">
        ${icon('book-open', 18)} Ver temas · ${Object.keys(libraries).length} bibliotecas
      </button>
    </form>`
  picker()
  if (code) showCode(code)
}

function showCode(code = '') {
  document.querySelector('.duel-button').hidden = true
  document.querySelector('#entry').innerHTML = `
    <button type="button" aria-label="Volver" data-action="back">${icon('arrow-left')}</button>
    <input id="code" aria-label="Código de sala" placeholder="Código" maxlength="6" inputmode="numeric" pattern="[0-9]{6}" required value="${esc(code)}">
    <button class="purple" value="join">Entrar ${icon('arrow-right')}</button>`
  if (!code) document.querySelector('#code').focus()
}

function identity(player) {
  return `<span class="identity">${face(player.avatar)}<strong>${esc(player.name)}</strong>${player.id === state.me ? '<small>Tú</small>' : ''}</span>`
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(state.url)
    notify('¡Enlace copiado!')
  } catch {
    const input = document.createElement('input')
    input.value = state.url
    input.readOnly = true
    const copy = document.querySelector('[data-action="copy"]:focus') || document.querySelector('[data-action="copy"]')
    copy.replaceWith(input)
    input.select()
    if (document.execCommand('copy')) notify('¡Enlace copiado!')
  }
}

function invitation() {
  return `<div class="code">${state.code}</div>
    <img class="qr" src="${state.qr}" alt="Escanea para entrar">
    ${screen ? '' : `<button data-action="copy">${icon('link')} Copiar enlace</button>`}`
}

function teamBadge(player) {
  return state.teams ? `<span class="team ${player.team}">${teamNames[player.team]}</span>` : ''
}

function teamScores() {
  if (!state.teams) return ''
  return `<div class="team-scores">${Object.entries(teamNames).map(([key, name]) =>
    `<b class="team ${key}">${name} · ${state.teamScores[key]} pts</b>`).join('')}</div>`
}

function people() {
  return `<div class="people">${state.players.map(player => `<div class="${player.online ? '' : 'offline'}">
    ${identity(player)}${teamBadge(player)}${player.id === state.host ? icon('crown') : ''}</div>`).join('')}</div>`
}

function availableRules(settings) {
  const hintsRule = ['hints', 'Pistas de Kiko', 'El libro muestra un ejemplo que queda reservado.']
  const bookRule = ['challenges', 'Libro de los retos', 'Cada tema trae una condición para todas las palabras, incluida la de Kiko.']
  if (solo(settings.mode)) return [bookRule, hintsRule]
  const rules = [
    bookRule,
    ['teams', 'Por equipos', 'Se alternan los equipos Rojo y Azul.'],
    ['review', '¿Vale esa palabra?', 'El anfitrión puede revisar la última jugada.'],
    ['tiebreak', 'Desempate relámpago', 'Los líderes juegan con 5 segundos por turno.'],
    hintsRule
  ]
  if (settings.mode !== 'chain') rules.push(['freeLetter', 'Letra libre', 'El anfitrión recupera una letra por ronda.'])
  if (settings.mode === 'classic') {
    rules.unshift(['steal', 'Robo de turno', 'Si se acaba el tiempo, pulsa ¡Yo sé! en 3 s para ganar un turno extra.'])
    rules.push(['bonus', 'Letras difíciles', 'Tres letras doradas valen dos puntos.'])
  }
  if (settings.mode === 'elimination') rules.push(['rescue', 'Comodín de rescate', 'Te salva una vez si se acaba tu tiempo.'])
  return rules
}

function ruleOptions() {
  const settings = settingsDraft || state
  const rules = availableRules(settings)
  return `<div class="rule-list">${rules.map(([key, label, text]) =>
    `<button data-rule="${key}" aria-pressed="${Boolean(settings[key])}" ${state.host === state.me && !screen ? '' : 'disabled'}>
      ${icon(settings[key] ? 'check-square' : 'square', 21)}
      <span><strong>${label}</strong><small>${text}</small></span>
    </button>`).join('')}</div>`
}

function ladderProgress() {
  const current = state.round || state.cleared + 1
  return `<ol class="ladder" aria-label="Progreso en la Escalera de Kiko">
    ${state.steps.map((step, index) => {
      const number = index + 1
      const passed = number <= state.cleared
      return `<li class="${passed ? 'cleared' : ''}" ${number === current ? 'aria-current="step"' : ''}>
        <b>${passed ? icon('check', 16) : number}</b>
        <span>${step.seconds} s</span>
        <small>${levels[step.difficulty]}</small>
      </li>`
    }).join('')}
  </ol>`
}

function lobby(host) {
  const count = state.players.filter(player => player.online).length
  const settings = settingsDraft || state
  const book = settings.book || 'standard'
  const topicCount = state.topicCount || 0
  const weekly = settings.weekly
  const individual = solo(settings.mode) && !weekly
  const ladder = settings.mode === 'ladder' && !weekly
  const ready = individual || count >= 2
  const bookReady = weekly || book !== 'only' || topicCount >= settings.rounds
  const ruleCount = availableRules(settings).filter(([key]) => settings[key]).length
  const options = (values, current) => values.map(value =>
    `<option ${value === current ? 'selected' : ''}>${value}</option>`).join('')
  return `<div class="lobby ${individual ? 'duel-lobby' : ''}">
    ${individual ? '' : `<section class="invite">
      <h2>Únete a la sala</h2>
      ${invitation()}
    </section>`}
    <section class="settings">
      <h2>${host ? 'Prepara la partida' : 'Sala de espera'}</h2>
      ${!weekly && settings.teams ? '<div class="team-line">Por equipos · ' + (state.me ? teamBadge(state.players.find(p => p.id === state.me)) : 'Rojo y Azul') + '</div>' : ''}
      <div class="round-options">
        <label>Modo ${host ? `<select id="mode">${Object.entries(modes).map(([value, name]) =>
          `<option value="${value}" ${solo(value) && count > 1 ? 'disabled' : ''} ${(weekly ? 'weekly' : settings.mode || 'classic') === value ? 'selected' : ''}>${name}</option>`).join('')}</select>` :
          modes[weekly ? 'weekly' : state.mode || 'classic']}</label>
        ${ladder ? '' : `<label>Rondas ${host && !weekly ? `<select id="rounds">${options(Array.from({ length: 10 }, (_, i) => i + 1), settings.rounds)}</select>` : weekly ? 5 : state.rounds}</label>
        <label>Segundos por turno ${host && !weekly ? `<select id="seconds">${options([10, 15, 20, 30], settings.seconds)}</select>` : weekly ? 10 : state.seconds}</label>`}
      </div>
      ${ladder && state.steps ? `${ladderProgress()}<p class="classic-note">Gana cada duelo para subir. Si empatas o pierdes, repite ese escalón.</p>` : ''}
      ${individual && !ladder ? `<div class="duel-settings">
        <label for="difficulty">Dificultad de Kiko</label>
        ${host ? `<select id="difficulty">${Object.entries(levels).map(([key, name]) =>
          `<option value="${key}" ${settings.difficulty === key ? 'selected' : ''}>${name}</option>`).join('')}</select>` : levels[settings.difficulty]}
      </div>` : ''}
      ${weekly ? '<p class="weekly-note">Cinco temas. Un turno por persona y tema. Comparte la tarjeta al terminar.</p>' :
      `${settings.mode === 'classic' ? `<p class="classic-note">${settings.steal ? 'Robo activo · Pulsa ¡Yo sé! en 3 s si se agota el tiempo.' : 'Los turnos se repiten hasta agotar las letras o pasar todos seguidos.'}</p>` : ''}
      <div class="extra-rules">
        <button data-action="rules">${icon('settings-2', 18)} Reglas · ${ruleCount}</button>
        <button data-action="libraries">${icon('library', 18)} ${book === 'only' ? 'Solo el grupo' : book === 'mixed' ? 'Temas mixtos' : 'Bibliotecas · ' + settings.libraries.length}</button>
      </div>`}
      ${individual ? '' : `<div class="lobby-actions">
        <button class="invite-button" data-action="invite">${icon('qr-code')} Invitar</button>
        <button data-action="people">${icon('users')} Jugadores · ${count}</button>
        ${weekly ? '' : `<button data-action="book" ${screen ? 'disabled' : ''}>${icon('book-open', 20)} Libro del grupo · ${topicCount}${state.topic ? ' ✓' : ''}</button>`}
      </div>`}
      ${host ? `<button class="primary" data-action="start" ${!ready || !bookReady || settingsDraft ? 'disabled' : ''}>${icon('play')} ${ladder ? 'Jugar escalón ' + (state.cleared + 1) : individual ? 'Comenzar duelo' : 'Iniciar partida'}</button>
        ${!ready ? '<p>Invita a otra persona o elige un modo individual.</p>' :
          !bookReady ? `<p>${settings.rounds === 1 ? 'Falta un tema del grupo.' : 'Se necesitan ' + settings.rounds + ' temas distintos.'}</p>` : ''}
        <a class="screen-link" target="_blank" rel="noopener" href="/?screen=${state.code}">${icon('monitor')} ${individual ? 'Ver en otra pantalla' : 'Abrir pantalla del grupo'}</a>` :
        '<p>El anfitrión iniciará la partida.</p>'}
    </section>
  </div>`
}

const details = document.querySelector('#details')
function showDetails(title, content) {
  details.querySelector('h2').textContent = title
  const body = details.querySelector('.details-body')
  renderContent(body, content)
  body.scrollTop = 0
  details.showModal()
}

function libraryOptions() {
  const host = state.host === state.me && !screen
  const settings = settingsDraft || state
  const sources = solo(settings.mode) ? '' : `<div class="sources">${Object.entries(bookOptions).map(([key, name]) =>
    `<button data-book="${key}" aria-pressed="${(settings.book || 'standard') === key}" ${host ? '' : 'disabled'}>${name}</button>`).join('')}</div>`
  if (settings.book === 'only') return sources + '<p>Un tema secreto por persona. Se necesita un tema distinto por ronda.</p>'
  return `${sources}<div class="libraries">${state.options.map(name => {
    const selected = settings.libraries.includes(name)
    return `<button data-library="${esc(name)}" aria-pressed="${selected}" ${host ? '' : 'disabled'}>
      ${icon(selected ? 'check-circle-2' : 'circle', 18)}
      <span><strong>${esc(name)}</strong><small>${libraries[name].slice(0, 2).join(' · ')}</small></span>
    </button>`
  }).join('')}</div>
  <button class="browse" data-action="catalog">${icon('book-open', 18)} Ver temas</button>`
}

function currentLibrary() {
  if (state.customTheme) return 'Libro del grupo'
  return state.libraries.find(name => libraries[name].includes(state.theme))
}

function catalog() {
  const dialog = document.querySelector('#catalog')
  const names = state?.options || Object.keys(libraries)
  const expanded = state && (currentLibrary() || state.libraries[0])
  dialog.querySelector('.topics').innerHTML = names.map(name => `
    <details ${name === expanded ? 'open' : ''}>
      <summary>${esc(name)} <small>${libraries[name].length} temas${state ? (state.libraries.includes(name) ? ' · Activa' : ' · Sin elegir') : ''}</small></summary>
      <ul>${libraries[name].map(topic => `<li>${esc(topic)}</li>`).join('')}</ul>
    </details>`).join('')
  dialog.showModal()
}

function wheel() {
  const mine = state.phase === 'playing' && state.me === state.active
  const used = new Set(state.usedLetters || state.history.map(entry => entry.letter))
  const chain = state.mode === 'chain'
  return `<div class="wheel">
    ${[...state.alphabet].map((letter, index) => {
      const inner = index >= 18
      const angle = inner ? (index - 18) * 40 : index * 20
      const taken = used.has(letter)
      const bonus = state.bonusLetters?.includes(letter)
      const required = chain && state.requiredLetter === letter
      return `<button class="key ${inner ? 'inner' : ''} ${taken ? 'taken' : ''} ${bonus ? 'bonus' : ''} ${required ? 'required' : ''}" style="--angle:${angle}deg" data-letter="${letter}"
        aria-label="${letter}${required ? ', inicial obligatoria' : ''}${bonus ? ', dos puntos' : ''}${taken ? ', usada' : ''}" ${mine && !taken ? '' : 'disabled'}>${letter}</button>`
    }).join('')}
    <div class="hub">
      ${state.challenge ? `<button class="challenge-label" data-action="challenge" aria-haspopup="dialog">${esc(state.challenge.label)}</button>` : ''}
      ${chain ? `<span>${state.requiredLetter ? 'Empieza con ' + state.requiredLetter : 'Inicial libre'}</span>` :
        state.challenge ? '' : `<span>${esc(currentLibrary())}</span>`}
      <h2 class="${state.theme.length > 36 ? 'very-long' : state.theme.length > 20 ? 'long' : ''}">${esc(state.theme)}</h2>
      <div id="clock" role="timer"></div>
    </div>
  </div>`
}

function standings(players) {
  return `<ol class="standings">${players.map(player => {
    const entry = state.history.findLast(item => item.id === player.id)
    const spectator = state.tieBreak && !state.tiePlayers.includes(player.id)
    const eliminated = player.eliminated && state.mode === 'elimination' && !spectator
    return `<li class="${player.id === state.active ? 'active' : ''} ${player.online ? '' : 'offline'} ${eliminated ? 'eliminated' : ''}">
      ${identity(player)}${teamBadge(player)}
      ${spectator ? '<span class="spectator">Público</span>' : eliminated ? '<span class="out">Fuera</span>' : entry?.rescued ? '<span class="rescued">Rescate</span>' : entry ? `<span class="played">${entry.letter || '—'}</span>` : ''}
      ${!state.teams && state.mode === 'elimination' && player.points ? '<span class="round-point">+1</span>' : ''}
      ${state.teams && state.mode === 'elimination' ? '' : `<b>${player.score} pts</b>`}
    </li>`
  }).join('')}</ol>`
}

function reviewButton(host) {
  return host && state.reviewMove ? `<button class="review-button" data-action="review">
    ${icon('pause', 16)} ¿Vale esa palabra?
  </button>` : ''
}

function review(host) {
  const { id, letter } = state.reviewMove
  const player = state.players.find(member => member.id === id)
  const points = state.bonusLetters?.includes(letter) ? 'dos puntos' : 'un punto'
  return `<section class="review-card" aria-live="polite">
    <h2>¿Vale esa palabra?</h2>
    <div class="review-topic">${esc(state.theme)}</div>
    ${state.challenge ? `<p class="challenge-note">${esc(state.challenge.label)}</p>` : ''}
    <div class="review-player">${identity(player)}<b class="played">${esc(letter)}</b></div>
    ${host ? `<p>${state.mode === 'elimination' ? 'Si la rechazas, el jugador queda fuera de la ronda.' : 'Si la rechazas, pierde ' + points + '.'} ${state.mode === 'chain' ? 'Se recupera la inicial anterior.' : 'La letra vuelve a la ruleta.'}</p>
      <div class="actions">
        <button data-action="reject">${icon('x', 18)} Rechazar</button>
        <button class="purple" data-action="accept">${icon('check', 18)} Sí, vale</button>
      </div>` : '<p>Partida en pausa. El anfitrión decidirá si la palabra vale.</p>'}
  </section>`
}

function intro() {
  const first = state.players.find(player => player.id === state.active)
  const example = state.challenge?.example || (state.hints && !state.customTheme && hints[state.theme])
  const reserved = state.hints && example === hints[state.theme]
  return `<section class="story" aria-live="polite">
    <div class="storybook">
      <div class="reader" role="img" aria-label="Kiko"></div>
      <div class="pages">
        <span>${esc(currentLibrary())}</span>
        <h2 class="${state.theme.length > 30 ? 'long' : ''}">${esc(state.theme)}</h2>
        ${state.challenge ? `<strong class="challenge-note">${esc(state.challenge.label)}</strong>` : ''}
        ${example ? `<small class="example">Ejemplo${reserved ? ' reservado' : ''} · ${esc(example)}</small>` : ''}
        <div class="cover-page" aria-hidden="true">${icon('book-open', 48)}</div>
      </div>
    </div>
    <div class="turn-title">${first ? face(first.avatar) + '<strong>Empieza ' + esc(first.name) + '</strong>' : ''}</div>
    ${state.tieBreak ? '<p class="tie-note">Solo los líderes juegan · 5 s por turno</p>' : ''}
    ${state.bonusLetters?.length ? `<p class="bonus-note">${state.bonusLetters.join(' · ')} valen 2 puntos</p>` : ''}
  </section>`
}

function playing(host) {
  const active = state.players.find(player => player.id === state.active)
  const mine = active.id === state.me
  const me = state.players.find(player => player.id === state.me)
  const stealing = state.phase === 'steal'
  const canSteal = stealing && me && !mine && (!state.teams || me.team !== active.team)
  const last = state.history.at(-1)
  const kiko = solo(state.mode) && state.players.find(player => player.bot)
  const answer = kiko && last?.id === kiko.id
  const title = stealing ? '¡Robo de turno!' : active.bot ? 'Kiko está pensando…' :
    state.stolenFrom ? (mine ? '¡Ganaste el turno extra!' : 'Turno extra de ' + esc(active.name)) :
    mine ? '¡Tu turno!' : 'Turno de ' + esc(active.name)
  const out = me?.eliminated
  const elimination = state.mode === 'elimination'
  const spectator = state.tieBreak && state.me && !state.tiePlayers.includes(state.me)
  const check = reviewButton(host)
  const chain = state.mode === 'chain'
  const prompt = chain ? 'Toca la última letra.' : elimination ? 'Si pasas, sales de la ronda.' : 'Di la palabra y toca su inicial.'
  const canFree = host && state.freeLetter && !chain && !state.freedLetter && state.usedLetters?.length
  const rescued = state.history.at(-1)?.rescued
  const rescue = elimination && state.rescue && me && !out && !spectator
  const hint = chain ? prompt : rescued ? '¡Comodín de rescate!' : rescue ? (me.rescueUsed ? 'Rescate usado' : 'Rescate disponible') :
    state.bonusLetters?.length ? 'Letras doradas · 2 pts' : ''
  return `<div class="board">
    <section class="turn">
      <div class="turn-title" aria-live="polite">${face(active.avatar)}
        <strong>${title}</strong>${teamBadge(active)}
      </div>
      ${wheel()}
      <div class="board-controls">
        ${stealing ? canSteal ? '<button class="primary steal-button" data-action="steal">¡Yo sé!</button>' :
          '<span>Esperando a quien reclame el turno…</span>' :
          active.bot ? '<span>Kiko busca una letra libre.</span>' : `
        ${check}
        ${canFree ? `<button class="free-button" data-action="free">${icon('unlock', 16)} Letra libre</button>` : ''}
        ${answer ? `<span class="kiko-answer">${face(0)} Kiko${last.word ? ' · ' + esc(last.word) : ' pasó'}</span>` : ''}
        ${mine ? `${check || canFree || answer ? '' : `<span>${hint || prompt}</span>`}<button data-action="pass">Pasar</button>` :
          check || canFree ? '' : spectator ? '<span>Estás viendo el desempate.</span>' :
          out ? '<span>Fuera de esta ronda.</span>' :
          answer ? '' : `<span>${hint || 'Quien tiene el turno dice una palabra y toca su inicial.'}</span>`}`}
      </div>
      <button class="score-button" data-action="scores">${icon('trophy')} ${state.teams ? 'Rojo ' + state.teamScores.red + ' · Azul ' + state.teamScores.blue : 'Marcador'}</button>
    </section>
    <section class="scores">
      <h3>${icon('trophy')} Marcador</h3>
      ${teamScores()}
      ${standings(state.players)}
    </section>
  </div>`
}

function groupScore() {
  return state.players.reduce((sum, player) => sum + player.score, 0)
}

const weeklyCard = document.querySelector('#weekly-card')
async function showCard() {
  const canvas = weeklyCard.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const logo = new Image()
  logo.src = '/assets/kiko-libro.webp'
  await Promise.all([logo.decode(), document.fonts.ready])
  if (state?.phase !== 'final' || !state.weekly) return
  ctx.fillStyle = '#47203d'
  ctx.fillRect(0, 0, 800, 850)
  ctx.fillStyle = '#fff5da'
  ctx.fillRect(22, 22, 756, 806)
  ctx.strokeStyle = '#be8235'
  ctx.lineWidth = 3
  ctx.strokeRect(36, 36, 728, 778)
  ctx.drawImage(logo, 245, 48, 310, 232)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#522240'
  ctx.font = '600 48px Fredoka, sans-serif'
  ctx.fillText('Reto de la semana', 400, 330)
  ctx.font = '700 25px "DM Sans", sans-serif'
  ctx.fillText('Semana del ' + state.weeklyId.split('-').reverse().join('/'), 400, 369)
  ctx.fillStyle = '#176061'
  ctx.font = '700 64px Fredoka, sans-serif'
  ctx.fillText(groupScore() + ' de ' + state.players.length * 5 + ' puntos', 400, 452)
  ctx.font = '700 26px "DM Sans", sans-serif'
  ctx.fillText(state.players.length + ' jugadores · 5 rondas · 10 s por turno', 400, 495)
  ctx.fillStyle = '#522240'
  ctx.font = '600 28px "DM Sans", sans-serif'
  state.weeklyThemes.forEach((theme, index) => ctx.fillText(theme, 400, 552 + index * 38, 690))
  ctx.font = '600 35px Fredoka, sans-serif'
  ctx.fillText('¿Pueden superar nuestro resultado?', 400, 758)
  ctx.font = '700 22px "DM Sans", sans-serif'
  ctx.fillText('kikos-letras.netlify.app', 400, 791)
  weeklyCard.showModal()
}

async function exportCard(share) {
  const canvas = weeklyCard.querySelector('canvas')
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return notify('No se pudo guardar la tarjeta.')
  const file = new File([blob], 'kikos-letras-' + state.weeklyId + '.png', { type: 'image/png' })
  if (share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Kiko’s Letras', text: '¡Les retamos a jugar el reto semanal!' })
      return
    } catch (error) {
      if (error.name === 'AbortError') return
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function ladderResults(host) {
  const won = state.cleared === state.round
  const complete = won && state.round === state.rounds
  const tied = state.players[0].score === state.players[1].score
  const title = complete ? '¡Escalera completa!' : won ? '¡Escalón superado!' : tied ? '¡Empate!' : '¡Ganó Kiko!'
  const next = state.round + 1
  return `<div class="results ladder-results">
    <h2>${title}</h2>
    ${ladderProgress()}
    <h3>${esc(state.theme)}${state.challenge ? `<small>${esc(state.challenge.label)}</small>` : ''}</h3>
    <div class="summary-scores">${standings(state.players)}</div>
    ${host ? `<button class="primary" data-action="${won && !complete ? 'next' : 'rematch'}">
      ${complete ? 'Volver a empezar' : won ? 'Subir al escalón ' + next : 'Reintentar escalón ' + state.round}
      ${icon('arrow-right')}</button>` : '<p>Esperando al jugador…</p>'}
    ${host && !won ? '<button class="browse" data-action="ladder-lobby">Volver a la sala</button>' : ''}
  </div>`
}

function results(host) {
  if (state.mode === 'ladder') return ladderResults(host)
  const final = state.phase === 'final'
  const sorted = [...state.players].sort((a, b) => b.score - a.score)
  const title = state.teams ? (state.winnerTeam ? '¡Ganó el equipo ' + teamNames[state.winnerTeam] + '!' : '¡Empate!') :
    sorted[0].score === sorted[1]?.score ? '¡Empate!' : '¡Ganó ' + esc(sorted[0].name) + '!'
  const winners = sorted.filter(player => player.points)
  const roundTeam = state.teams && Object.keys(teamNames).find(key => state.teamPoints[key] && !state.teamPoints[key === 'red' ? 'blue' : 'red'])
  const roundTitle = roundTeam ? '¡Ganó el equipo ' + teamNames[roundTeam] + '!' :
    winners.length === 1 ? '¡Ganó ' + esc(winners[0].name) + '!' :
    winners.length > 1 ? '¡Se agotaron las letras!' : 'Fin de la ronda'
  const leaders = sorted.filter(player => player.score === sorted[0].score)
  const summary = state.tiePending ? leaders : !final && state.mode === 'elimination' ? winners : sorted
  return `<div class="results">
    <h2>${final && state.weekly ? 'Reto de la semana' : final ? '¡Fin de la partida!' : state.tiePending ? 'Empate en el primer lugar' : state.mode === 'elimination' ? roundTitle : 'Fin de la ronda'}</h2>
    ${final ? `<div class="winner"><img src="/assets/kiko-win.webp" alt=""><b>${state.weekly ? groupScore() + ' puntos en grupo' : title}</b></div>` : ''}
    <h3>${state.tiePending ? 'Desempate relámpago · 5 s' : `<small>${esc(currentLibrary())}</small>${esc(state.theme)}`}</h3>
    ${['classic', 'duel'].includes(state.mode) && !state.weekly && !state.tiePending ? `<p class="round-reason">${state.usedLetters.length === state.alphabet.length ? '¡Se usaron todas las letras!' :
      state.players.filter(player => player.online).length < 2 ? 'Quedó un solo jugador.' : 'Todos pasaron o se quedaron sin tiempo seguidos.'}</p>` : ''}
    ${state.teams ? teamScores() : `<div class="summary-scores">${standings(summary.slice(0, 3))}</div>`}
    <div class="result-actions">
      ${final && state.weekly ? `<button data-action="card">${icon('share-2', 17)} Compartir tarjeta</button>` : ''}
      ${reviewButton(host)}
      <button class="score-button" data-action="scores">${icon('trophy')} Ver marcador</button>
    </div>
    ${host ? `<button class="primary" data-action="${final ? 'rematch' : 'next'}">
      ${final ? 'Revancha' : state.tiePending ? 'Iniciar desempate' : 'Siguiente ronda'} ${icon('arrow-right')}</button>` : '<p>Esperando al anfitrión…</p>'}
  </div>`
}

function tick() {
  const clock = document.querySelector('#clock')
  if (!clock) return
  const remaining = Math.max(0, Math.ceil((state.deadline - Date.now() - offset) / 1000))
  clock.textContent = remaining + ' s'
  clock.classList.toggle('urgent', remaining <= 3)
  const claim = document.querySelector('[data-action="steal"]')
  if (claim) claim.disabled = !remaining
  gameSound.countdown(remaining)
}

function closeDialogs() {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
}

function restoreSettings() {
  if (state?.phase !== 'lobby') return
  rendered.delete(app)
  renderRoom()
}

socket.on('state', next => {
  const changed = state?.phase !== next.phase || state?.round !== next.round
  offset = next.now - Date.now()
  const sameReader = state?.active === next.active
  if (voiceEnabled === undefined) voiceEnabled = Boolean(next.me && next.host === next.me)
  const previous = state
  state = next
  gameSound.transition(previous, next)
  updateVoice()
  if (changed) {
    stopVoice()
    if (next.phase === 'intro') announce()
  } else if (next.phase === 'intro' && sameReader) {
    return
  }
  const last = next.history.at(-1)
  if (voiceEnabled && solo(next.mode) && last?.word && previous?.round === next.round &&
      previous.history.length < next.history.length) {
    stopVoice()
    speak(last.word)
  }
  const myTurn = next.phase === 'playing' && next.me && next.me === next.active && !sameReader
  if (changed || myTurn) closeDialogs()
  renderRoom()
  if (changed) window.scrollTo(0, 0)
})

function renderRoom() {
  const next = state
  if (details.open) {
    const body = details.querySelector('.details-body')
    if (body.querySelector('.standings')) renderContent(body, teamScores() + standings(next.players))
    if (body.querySelector('.people')) renderContent(body, people())
    if (body.querySelector('.rule-list')) renderContent(body, ruleOptions())
    if (body.querySelector('.libraries, .sources')) renderContent(body, libraryOptions())
  }
  if (details.open && details.querySelector('.release-options') &&
      (next.freedLetter || Number(details.dataset.turn) !== next.turn)) details.close()
  document.body.className = (next.phase === 'steal' ? 'playing steal' : next.phase) + (screen ? ' screen' : '')
  document.querySelector('#leave').hidden = Boolean(screen)
  const me = next.players.find(player => player.id === next.me)
  const views = { lobby, intro, playing, steal: playing, review, results, final: results }
  renderContent(app, `<article class="paper game">
    <div class="game-bar">
      ${me ? identity(me) : '<strong>Kiko’s Letras</strong>'}
      ${next.round ? `<button class="library-button" data-action="catalog">${icon('book-open', 17)} Temas</button>` : ''}
      <b>${next.mode === 'ladder' ? 'Escalón ' + (next.round || next.cleared + 1) + ' / ' + next.rounds :
        next.tieBreak ? 'Desempate ' + (next.round - next.rounds) : next.round ? 'Ronda ' + next.round + ' / ' + next.rounds : next.mode === 'duel' ? 'Duelo' : 'Sala ' + next.code}</b>
      ${me ? `<span>${icon('trophy')} ${next.teams ? next.teamScores[me.team] : me.score} pts</span>` : ''}
    </div>
    ${views[next.phase](next.host === next.me && Boolean(me))}
  </article>`)
  tick()
}

socket.on('connect', () => {
  notify('')
  if (screen) send('watch', { code: screen })
  else if (session) send('resume', session)
})
socket.on('disconnect', reason => {
  pending = false
  const configuring = Boolean(settingsDraft)
  settingsDraft = queuedSettings = undefined
  if (reason === 'io server disconnect') {
    reset()
    notify('La sesión se abrió en otra pestaña.')
    socket.connect()
    return
  }
  if (configuring) restoreSettings()
  notify('Reconectando con la sala…')
})

app.addEventListener('input', event => {
  if (event.target.id === 'name') profile.name = event.target.value
  if (event.target.id === 'code') event.target.value = event.target.value.replace(/\D/g, '')
})

app.addEventListener('submit', event => {
  event.preventDefault()
  if (event.submitter?.value === 'duel') {
    profile.name = profile.name.trim() || 'Jugador'
    send('create', { ...profile, mode: 'duel' })
    return
  }
  const code = document.querySelector('#code')?.value
  send(code ? 'join' : 'create', { ...profile, code })
})

function configure(changes = {}) {
  if (!socket.connected) return notify('Reconectando con la sala…')
  const current = settingsDraft || state
  const mode = document.querySelector('#mode').value
  rendered.delete(app)
  document.querySelector('[data-action="start"]').disabled = true
  if (mode === 'weekly' || current.weekly) {
    const weekly = mode === 'weekly'
    settingsDraft = { ...current, weekly }
    send('configure', weekly ? { weekly } : { weekly, mode })
    return
  }
  settingsDraft = {
    challenges: Boolean(current.challenges),
    steal: Boolean(current.steal),
    difficulty: document.querySelector('#difficulty')?.value || current.difficulty || 'normal',
    hints: Boolean(current.hints),
    freeLetter: Boolean(current.freeLetter),
    teams: Boolean(current.teams),
    rescue: Boolean(current.rescue),
    bonus: Boolean(current.bonus),
    book: solo(mode) ? 'standard' : current.book || 'standard',
    review: Boolean(current.review),
    tiebreak: Boolean(current.tiebreak),
    libraries: solo(mode) && !current.libraries.length ? state.options : current.libraries,
    mode,
    rounds: Number(document.querySelector('#rounds')?.value || current.rounds),
    seconds: Number(document.querySelector('#seconds')?.value || 10),
    ...changes
  }
  send('configure', settingsDraft)
}

app.addEventListener('change', event => {
  if (event.target.matches('select')) configure()
})

document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button) return
  const { avatar, page: direction, library, letter, action, rule, book } = button.dataset
  if (avatar !== undefined) {
    profile.avatar = Number(avatar)
    picker()
  }
  if (direction) {
    page = (page + Number(direction) + sheets.length) % sheets.length
    picker()
  }
  if (library) {
    const current = (settingsDraft || state).libraries
    const libraries = current.includes(library)
      ? current.filter(name => name !== library)
      : state.options.filter(name => current.includes(name) || name === library)
    if (!libraries.length) return notify('Elige al menos una biblioteca.')
    configure({ libraries })
  }
  if (book) {
    const current = settingsDraft || state
    configure({ book, libraries: current.libraries.length ? current.libraries : state.options })
  }
  if (rule) configure({ [rule]: !(settingsDraft || state)[rule] })
  if (action === 'review') send('review', { round: state.round, turn: state.turn })
  if (action === 'steal') send('steal', { round: state.round, turn: state.turn })
  if (action === 'free') {
    details.dataset.turn = state.turn
    showDetails('Letra libre', `<div class="release-options">${state.usedLetters.map(key =>
      `<button data-release="${key}">${key}</button>`).join('')}</div>
      <p>Elige una letra para volver a usarla. El reloj sigue corriendo.</p>`)
  }
  if (button.dataset.release) {
    send('free', { round: state.round, turn: Number(details.dataset.turn), letter: button.dataset.release })
    details.close()
  }
  if (action === 'card') showCard()
  if (action === 'share-card' || action === 'save-card') exportCard(action === 'share-card')
  if (action === 'accept' || action === 'reject') {
    send('resolve', { round: state.round, turn: state.turn, accepted: action === 'accept' })
  }
  if (action === 'avatars') document.querySelector('#avatars-dialog').showModal()
  if (action === 'invite') showDetails('Invitar a la sala', `<div class="invite">${invitation()}</div>`)
  if (action === 'people') showDetails('Jugadores', people())
  if (action === 'rules') showDetails('Reglas de la partida', ruleOptions())
  if (action === 'challenge') {
    const { label, example } = state.challenge
    showDetails('Libro de los retos', `<div class="challenge-details">
      <h3>${esc(state.theme)}</h3>
      <strong>${esc(label)}</strong>
      ${example ? `<p>Ejemplo${state.hints && example === hints[state.theme] ? ' reservado' : ''} · ${esc(example)}</p>` : ''}
      <p>El reloj sigue corriendo.</p>
    </div>`)
  }
  if (action === 'book') {
    const dialog = document.querySelector('#topic-dialog')
    dialog.querySelector('input').value = state.topic || ''
    dialog.querySelector('[data-action="remove-topic"]').hidden = !state.topic
    dialog.showModal()
  }
  if (action === 'remove-topic') send('topic', { topic: '' })
  if (action === 'cancel-topic') document.querySelector('#topic-dialog').close()
  if (action === 'libraries') showDetails('Bibliotecas', libraryOptions())
  if (action === 'scores') {
    const players = state.phase === 'playing' ? state.players : [...state.players].sort((a, b) => b.score - a.score)
    showDetails('Marcador', teamScores() + standings(players))
  }
  if (action === 'catalog') catalog()
  if (action === 'copy') copyLink()
  if (action === 'code') showCode()
  if (action === 'back') landing()
  if (letter || action === 'pass') send('play', { round: state.round, turn: state.turn, letter: letter || null })
  if (action === 'next' || action === 'start') {
    prepareVoice()
    send(action, { round: state.round })
  }
  if (action === 'ladder-lobby') send('rematch')
  if (action === 'rematch') {
    const retry = state.mode === 'ladder' && state.cleared < state.round
    if (retry) prepareVoice()
    send(action, { retry })
  }
})

document.querySelector('#topic-dialog form').onsubmit = event => {
  event.preventDefault()
  const topic = event.target.elements.topic.value.trim()
  if (topic) send('topic', { topic })
}
const exit = document.querySelector('#exit')
document.querySelector('#help').insertAdjacentHTML('afterbegin', icon('circle-help'))
document.querySelector('#help').onclick = () => document.querySelector('#rules').showModal()
document.querySelector('#leave').onclick = () => exit.showModal()
exit.addEventListener('close', () => {
  if (exit.returnValue === 'leave') send('leave')
  exit.returnValue = ''
})
document.querySelector('[data-page="-1"]').innerHTML = icon('chevron-left')
document.querySelector('[data-page="1"]').innerHTML = icon('chevron-right')
landing(invite)
gameSound.update()
setInterval(tick, 200)
