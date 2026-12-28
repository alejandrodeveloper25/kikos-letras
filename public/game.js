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
    if (action === 'leave') reset()
  })
}

function reset() {
  state = session = screen = null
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
      <button type="button" class="browse" data-action="catalog">
        ${icon('book-open', 18)} Ver temas · ${Object.keys(libraries).length} bibliotecas
      </button>
    </form>`
  picker()
  if (code) showCode(code)
}

function showCode(code = '') {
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

function people() {
  return `<div class="people">${state.players.map(player => `<div class="${player.online ? '' : 'offline'}">
    ${identity(player)}${player.id === state.host ? icon('crown') : ''}</div>`).join('')}</div>`
}

function lobby(host) {
  const count = state.players.filter(player => player.online).length
  const settings = settingsDraft || state
  const options = (values, current) => values.map(value =>
    `<option ${value === current ? 'selected' : ''}>${value}</option>`).join('')
  return `<div class="lobby">
    <section class="invite">
      <h2>Únete a la sala</h2>
      ${invitation()}
    </section>
    <section class="settings">
      <h2>${host ? 'Prepara la partida' : 'Sala de espera'}</h2>
      <div class="round-options">
        <label>Rondas ${host ? `<select id="rounds">${options(Array.from({ length: 10 }, (_, i) => i + 1), settings.rounds)}</select>` : state.rounds}</label>
        <label>Segundos por turno ${host ? `<select id="seconds">${options([10, 15, 20, 30], settings.seconds)}</select>` : state.seconds}</label>
      </div>
      <div class="lobby-actions">
        <button class="invite-button" data-action="invite">${icon('qr-code')} Invitar</button>
        <button data-action="people">${icon('users')} Jugadores · ${count}</button>
        <button data-action="libraries">${icon('library', 20)} Bibliotecas · ${settings.libraries.length} de ${state.options.length}</button>
      </div>
      ${host ? `<button class="primary" data-action="start" ${count < 2 || settingsDraft ? 'disabled' : ''}>${icon('play')} Iniciar partida</button>
        ${count < 2 ? '<p>Invita a otra persona para empezar.</p>' : ''}
        <a class="screen-link" target="_blank" rel="noopener" href="/?screen=${state.code}">${icon('monitor')} Abrir pantalla del grupo</a>` :
        '<p>El anfitrión iniciará la partida.</p>'}
    </section>
  </div>`
}

const details = document.querySelector('#details')
function showDetails(title, content) {
  details.querySelector('h2').textContent = title
  details.querySelector('.details-body').innerHTML = content
  details.showModal()
}

function libraryOptions() {
  const host = state.host === state.me
  return `<div class="libraries">${state.options.map(name => {
    const selected = (settingsDraft || state).libraries.includes(name)
    return `<button data-library="${esc(name)}" aria-pressed="${selected}" ${host ? '' : 'disabled'}>
      ${icon(selected ? 'check-circle-2' : 'circle', 18)}
      <span><strong>${esc(name)}</strong><small>${libraries[name].slice(0, 2).join(' · ')}</small></span>
    </button>`
  }).join('')}</div>
  <button class="browse" data-action="catalog">${icon('book-open', 18)} Ver temas</button>`
}

function currentLibrary() {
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
  const mine = state.me === state.active
  const used = new Set(state.history.map(entry => entry.letter))
  return `<div class="wheel">
    ${[...state.alphabet].map((letter, index) => {
      const inner = index >= 18
      const angle = inner ? (index - 18) * 40 : index * 20
      const taken = used.has(letter)
      return `<button class="key ${inner ? 'inner' : ''} ${taken ? 'taken' : ''}" style="--angle:${angle}deg" data-letter="${letter}"
        aria-label="${letter}${taken ? ', usada' : ''}" ${mine && !taken ? '' : 'disabled'}>${letter}</button>`
    }).join('')}
    <div class="hub">
      <span>${esc(currentLibrary())}</span>
      <h2 class="${state.theme.length > 20 ? 'long' : ''}">${esc(state.theme)}</h2>
      <div id="clock" role="timer"></div>
    </div>
  </div>`
}

function standings(players) {
  return `<ol class="standings">${players.map(player => {
    const entry = state.history.find(item => item.id === player.id)
    return `<li class="${player.id === state.active ? 'active' : ''} ${player.online ? '' : 'offline'}">
      ${identity(player)}
      ${entry ? `<span class="played">${entry.letter || '—'}</span>` : ''}
      <b>${player.score} pts</b>
    </li>`
  }).join('')}</ol>`
}

function playing() {
  const active = state.players.find(player => player.id === state.active)
  const mine = active.id === state.me
  return `<div class="board">
    <section class="turn">
      <div class="turn-title" aria-live="polite">${face(active.avatar)}
        <strong>${mine ? '¡Tu turno!' : 'Turno de ' + esc(active.name)}</strong>
      </div>
      ${wheel()}
      <div class="board-controls">
        ${mine ? `<span>Di la palabra y toca su inicial.</span><button data-action="pass">Pasar</button>` :
          '<span>Quien tiene el turno dice una palabra y toca su inicial.</span>'}
      </div>
    </section>
    <section class="scores">
      <h3>${icon('trophy')} Marcador</h3>
      ${standings(state.players)}
    </section>
    <button class="score-button" data-action="scores">${icon('trophy')} Marcador</button>
  </div>`
}

function results(host) {
  const final = state.phase === 'final'
  const sorted = [...state.players].sort((a, b) => b.score - a.score)
  const title = sorted[0].score === sorted[1]?.score ? '¡Empate!' : '¡Ganó ' + esc(sorted[0].name) + '!'
  return `<div class="results">
    <h2>${final ? '¡Fin de la partida!' : 'Fin de la ronda'}</h2>
    ${final ? `<div class="winner"><img src="/assets/kiko-win.webp" alt=""><b>${title}</b></div>` : ''}
    <h3><small>${esc(currentLibrary())}</small>${esc(state.theme)}</h3>
    <div class="summary-scores">${standings(sorted.slice(0, 3))}</div>
    <button class="score-button" data-action="scores">${icon('trophy')} Ver marcador · ${sorted.length} jugadores</button>
    ${host ? `<button class="primary" data-action="${final ? 'rematch' : 'next'}">
      ${final ? 'Revancha' : 'Siguiente ronda'} ${icon('arrow-right')}</button>` : '<p>Esperando al anfitrión…</p>'}
  </div>`
}

function tick() {
  const clock = document.querySelector('#clock')
  if (!clock) return
  const remaining = Math.max(0, Math.ceil((state.deadline - Date.now() - offset) / 1000))
  clock.textContent = remaining + ' s'
  clock.classList.toggle('urgent', remaining <= 3)
}

socket.on('state', next => {
  const changed = state?.phase !== next.phase || state?.round !== next.round
  state = next
  if (changed) {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  }
  if (details.open && details.querySelector('.standings')) {
    details.querySelector('.details-body').innerHTML = standings(next.players)
  }
  if (details.open && details.querySelector('.people')) {
    details.querySelector('.details-body').innerHTML = people()
  }
  if (details.open && details.querySelector('.libraries')) {
    for (const button of details.querySelectorAll('[data-library]')) {
      const selected = (settingsDraft || next).libraries.includes(button.dataset.library)
      button.setAttribute('aria-pressed', selected)
      button.querySelector('svg').outerHTML = icon(selected ? 'check-circle-2' : 'circle', 18)
      button.disabled = next.host !== next.me
    }
  }
  offset = next.now - Date.now()
  document.body.className = next.phase + (screen ? ' screen' : '')
  document.querySelector('#leave').hidden = Boolean(screen)
  const me = next.players.find(player => player.id === next.me)
  const views = { lobby, playing, results, final: results }
  app.innerHTML = `<article class="paper game">
    <div class="game-bar">
      ${me ? identity(me) : '<strong>Kiko’s Letras</strong>'}
      ${next.round ? `<button class="library-button" data-action="catalog">${icon('book-open', 17)} Temas</button>` : ''}
      <b>${next.round ? 'Ronda ' + next.round + ' / ' + next.rounds : 'Sala ' + next.code}</b>
      ${me ? `<span>${icon('trophy')} ${me.score} pts</span>` : ''}
    </div>
    ${views[next.phase](next.host === next.me && Boolean(me))}
  </article>`
  tick()
  if (changed) window.scrollTo(0, 0)
})

socket.on('connect', () => {
  notify('')
  if (screen) send('watch', { code: screen })
  else if (session) send('resume', session)
})
socket.on('disconnect', reason => {
  pending = false
  settingsDraft = queuedSettings = undefined
  if (reason === 'io server disconnect') {
    reset()
    notify('La sesión se abrió en otra pestaña.')
    socket.connect()
    return
  }
  notify('Reconectando con la sala…')
})

app.addEventListener('input', event => {
  if (event.target.id === 'name') profile.name = event.target.value
  if (event.target.id === 'code') event.target.value = event.target.value.replace(/\D/g, '')
})

app.addEventListener('submit', event => {
  event.preventDefault()
  const code = document.querySelector('#code')?.value
  send(code ? 'join' : 'create', { ...profile, code })
})

function configure(libraries = (settingsDraft || state).libraries) {
  if (!socket.connected) return notify('Reconectando con la sala…')
  settingsDraft = {
    rounds: Number(document.querySelector('#rounds').value),
    seconds: Number(document.querySelector('#seconds').value),
    libraries
  }
  document.querySelector('[data-action="start"]').disabled = true
  send('configure', settingsDraft)
}

app.addEventListener('change', event => {
  if (event.target.matches('select')) configure()
})

document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button) return
  const { avatar, page: direction, library, letter, action } = button.dataset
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
    configure(libraries)
  }
  if (action === 'avatars') document.querySelector('#avatars-dialog').showModal()
  if (action === 'invite') showDetails('Invitar a la sala', `<div class="invite">${invitation()}</div>`)
  if (action === 'people') showDetails('Jugadores', people())
  if (action === 'libraries') showDetails('Bibliotecas', libraryOptions())
  if (action === 'scores') {
    const players = state.phase === 'playing' ? state.players : [...state.players].sort((a, b) => b.score - a.score)
    showDetails('Marcador', standings(players))
  }
  if (action === 'catalog') catalog()
  if (action === 'copy') copyLink()
  if (action === 'code') showCode()
  if (action === 'back') landing()
  if (letter || action === 'pass') send('play', { round: state.round, turn: state.turn, letter: letter || null })
  if (action === 'next') send('next', { round: state.round })
  if (action === 'start' || action === 'rematch') send(action)
})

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
setInterval(tick, 200)
