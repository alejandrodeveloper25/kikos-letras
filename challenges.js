'use strict'

const { randomInt } = require('node:crypto')
const words = require('./kiko-words')
const hints = require('./public/hints')

// Names and titles in these categories often have non-Spanish pronunciations.
const nameTopics = new Set([
  'Libros', 'Películas', 'Videojuegos', 'Cantantes y bandas', 'Series de televisión',
  'Personajes de ficción', 'Personajes de dibujos animados', 'Superhéroes', 'Villanos',
  'Deportistas', 'Actores y actrices', 'Equipos deportivos', 'Canciones'
])

// Count vowel nuclei in the Spanish vocabulary. Accented weak vowels
// form a hiatus, while the u in que, qui, gue and gui is silent.
function twoSyllables(word) {
  if (word.includes(' ')) return false
  const spelling = word.replace(/([qg])u(?=[eéií])/g, '$1').replace(/y$/, 'i')
  const nuclei = spelling.match(/[iuü]?[aáeéoó][iuü]?|iu|[uü]i|[iuüíú]/g)
  return nuclei?.length === 2
}

const cards = [
  { id: 'two', label: 'Dos sílabas', test: twoSyllables },
  { id: 'short', label: 'Hasta 5 letras', test: word => word.replace(/ /g, '').length <= 5 },
  { id: 'long', label: '6 letras o más', test: word => word.replace(/ /g, '').length >= 6 },
  { id: 'a', label: 'Contiene la A', test: word => /[aá]/.test(word) },
  { id: 'e', label: 'Contiene la E', test: word => /[eé]/.test(word) },
  { id: 'o', label: 'Contiene la O', test: word => /[oó]/.test(word) },
  { id: 'consonant', label: 'Empieza con consonante', test: word => !/^[aáeéiíoóuúü]/.test(word) }
]

function matchesChallenge(challenge, word) {
  const card = cards.find(item => item.id === challenge.id)
  const value = word.trim().toLowerCase().normalize()
  return Boolean(card && /^[a-záéíóúüñ ]+$/.test(value) && card.test(value))
}

function chooseChallenge(theme, previous) {
  const vocabulary = words[theme]
  const playable = []
  for (const card of cards) {
    if (card.id === 'two' && nameTopics.has(theme)) continue
    let example = ''
    if (Array.isArray(vocabulary)) {
      const answers = vocabulary.filter(word => matchesChallenge(card, word))
      const hint = hints[theme]
      example = matchesChallenge(card, hint) ? hint : answers[0]
      const initials = new Set(answers.filter(word => word !== example).map(word => word[0]))
      if (initials.size < 5) continue
    }
    playable.push({ id: card.id, label: card.label, example })
  }
  const fresh = playable.filter(card => card.id !== previous?.id)
  const pool = fresh.length ? fresh : playable
  return pool[randomInt(pool.length)]
}

module.exports = { chooseChallenge, matchesChallenge }
