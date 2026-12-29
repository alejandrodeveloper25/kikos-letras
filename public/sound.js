'use strict'

const gameSound = (() => {
  const button = document.querySelector('#sound')
  const music = document.querySelector('#music')
  const effects = document.querySelector('#effects')
  const clips = {
    tap: 'click_002.wav', join: 'select_005.wav', book: 'book.mp3',
    letter: 'pluck_001.wav', bonus: 'glass_003.wav', tick: 'tick_001.wav',
    miss: 'error_003.wav', round: 'maximize_006.wav', win: 'confirmation_002.wav'
  }
  const buffers = new Map()
  let context, musicGain, effectGain, loop, lastTick, currentIcon
  effects.checked = sessionStorage.getItem('letras-effects') !== 'off'

  function load(file) {
    if (!buffers.has(file)) {
      buffers.set(file, fetch('/sounds/' + file)
        .then(response => response.arrayBuffer())
        .then(data => context.decodeAudioData(data))
        .catch(() => buffers.delete(file)))
    }
    return buffers.get(file)
  }

  async function play(name) {
    if (!context || !effects.checked || document.hidden) return
    const time = context.currentTime
    const buffer = await load(clips[name])
    if (!buffer || !effects.checked || document.hidden || context.currentTime - time > .5) return
    const source = context.createBufferSource()
    source.buffer = buffer
    const level = context.createGain()
    level.gain.value = name === 'book' ? 1.3 : name === 'tick' ? .22 : .46
    source.connect(level).connect(effectGain)
    source.start()
  }

  async function update() {
    const preference = sessionStorage.getItem('letras-music')
    music.checked = preference ? preference === 'on' : !state || Boolean(state.me && state.me === state.host)
    const symbol = music.checked || effects.checked || voiceEnabled ? 'audio-lines' : 'volume-x'
    if (currentIcon !== symbol) {
      currentIcon = symbol
      button.innerHTML = icon(symbol)
    }
    if (!context) return
    const visible = !document.hidden
    effectGain.gain.value = visible && effects.checked ? 1 : 0
    const speaking = voiceEnabled && (state?.phase === 'intro' || state?.history.at(-1)?.word)
    const volume = speaking ? .06 : ['playing', 'steal'].includes(state?.phase) ? .22 : .46
    musicGain.gain.setTargetAtTime(visible && music.checked ? volume : 0, context.currentTime, .08)
    if (!visible || !music.checked || loop) return
    const buffer = await load('library.mp3')
    if (!buffer || loop || !music.checked || document.hidden) return
    loop = context.createBufferSource()
    loop.buffer = buffer
    loop.loop = true
    loop.connect(musicGain)
    loop.start()
  }

  function unlock() {
    if (!window.AudioContext) return
    if (!context) {
      context = new AudioContext()
      musicGain = context.createGain()
      musicGain.gain.value = 0
      musicGain.connect(context.destination)
      effectGain = context.createGain()
      effectGain.connect(context.destination)
      if (effects.checked) Object.values(clips).forEach(load)
    }
    if (context.state !== 'running') context.resume().catch(() => {})
    update()
    return context
  }

  function transition(previous, next) {
    update()
    if (previous?.phase === 'lobby' && next.phase === 'lobby' && next.players.length > previous.players.length) {
      play('join')
    }
    if (next.phase === 'intro' && (previous?.phase !== 'intro' || previous.round !== next.round)) play('book')
    if (!previous || previous.round !== next.round) return
    const move = next.history.at(-1)
    if (next.history.length > previous.history.length && next.phase === 'playing') {
      if (move.rescued) play('join')
      else if (!move.letter) play('miss')
      else play(next.bonusLetters?.includes(move.letter) ? 'bonus' : 'letter')
    }
    if (next.freedLetter && !previous.freedLetter) play('join')
    if (next.phase === previous.phase) return
    if (next.phase === 'steal' || next.stolenFrom) play('bonus')
    if (next.phase === 'review') play('join')
    if (previous.phase === 'review' && next.phase === 'playing') play(move?.letter ? 'bonus' : 'miss')
    if (next.phase === 'results') play('round')
    if (next.phase === 'final') play(next.mode === 'ladder' && next.cleared < next.round ? 'miss' : 'win')
  }

  function countdown(seconds) {
    if (seconds < 1 || seconds > 3 || !['playing', 'steal'].includes(state.phase)) return
    if (state.players.some(player => player.bot && player.id === state.active)) return
    const key = [state.round, state.turn, seconds].join('/')
    if (key === lastTick) return
    lastTick = key
    play('tick')
  }

  button.onclick = () => document.querySelector('#sound-dialog').showModal()
  music.onchange = () => {
    sessionStorage.setItem('letras-music', music.checked ? 'on' : 'off')
    update()
  }
  effects.onchange = () => {
    sessionStorage.setItem('letras-effects', effects.checked ? 'on' : 'off')
    update()
    play('bonus')
  }
  document.addEventListener('visibilitychange', update)
  document.addEventListener('click', event => {
    unlock()
    if (event.target.closest('button:enabled:not([data-letter], [data-action="pass"], #voice)')) play('tap')
  }, true)
  document.addEventListener('keydown', unlock, { once: true })
  return { unlock, update, transition, countdown }
})()
