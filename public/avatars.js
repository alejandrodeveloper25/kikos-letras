'use strict'

const avatars = [
  'Kiko', 'Zorro', 'Ajolote', 'Robot', 'Rana', 'Cerdito', 'Panda', 'Tiburón', 'Perezoso', 'Pulpo', 'Murciélago', 'Gato',
  'Exploradora espacial', 'Alien DJ', 'Vampiro', 'Mapache superhéroe', 'Rockero', 'Gamer',
  'Ninja', 'Reina disco', 'Pirata', 'Mago', 'Gato detective', 'Dragón',
  'Mara', 'Nilo', 'Sira', 'Pipo', 'Beto', 'Mimo', 'Brisa', 'Cobalto', 'Taro', 'Nox', 'Ayla', 'Sol'
]
const sheets = ['avatars', 'avatars-pop', 'avatars-adventures']

// Eye centers and dimensions in each 192 × 192 sprite cell.
const eyelids = [
  ['#ffcb43', [73, 81, 48, 48]],
  ['#db7839', [77, 103, 38, 30], [139, 95, 36, 30]],
  ['#b880da', [64, 102, 31, 31], [135, 92, 28, 29]],
  ['#172838', [69, 94, 33, 19], [119, 99, 33, 19]],
  ['#92bf24', [69, 60, 54, 44], [151, 56, 40, 45]],
  ['#f29a9c', [66, 78, 35, 32], [139, 68, 31, 31]],
  ['#383231', [74, 77, 40, 34], [138, 72, 37, 35]],
  ['#28212b', [47, 64, 44, 35], [110, 64, 48, 35]],
  ['#b18254', [72, 97, 41, 32], [144, 82, 35, 34]],
  ['#ec7c9c', [69, 107, 37, 31], [138, 94, 33, 34]],
  ['#9256ae', [67, 91, 42, 36], [140, 83, 38, 33]],
  ['#f1d6c3', [68, 90, 40, 34], [138, 84, 37, 36]],
  ['#ebad86', [76, 90, 41, 35], [134, 82, 32, 32]],
  ['#a3c54a', [71, 82, 41, 34], [138, 77, 35, 34], [103, 54, 39, 32]],
  ['#ceb1d8', [77, 89, 41, 33], [142, 83, 34, 35]],
  ['#1c9d9d', [71, 86, 45, 38], [141, 80, 41, 35]],
  ['#edb28c', [80, 94, 41, 36], [138, 84, 34, 33]],
  ['#ecc0a6', [78, 83, 42, 35], [142, 74, 34, 34]],
  ['#e7a77a', [75, 89, 44, 36], [138, 84, 35, 32]],
  ['#702550', [80, 88, 40, 32], [141, 78, 34, 31]],
  ['#bd835b', [84, 97, 37, 32], [140, 85, 36, 33]],
  ['#f7e4c3', [82, 90, 36, 30], [137, 82, 31, 31]],
  ['#322c38', [72, 95, 44, 36], [139, 85, 37, 36]],
  ['#da6f52', [75, 81, 43, 40], [149, 72, 37, 36]],
  ['#b9633e', [82, 93, 32, 24], [126, 83, 29, 24]],
  ['#eca16d', [86, 89, 28, 23], [125, 77, 23, 23]],
  ['#e4a27f', [100, 91, 28, 24], [136, 101, 24, 24]],
  ['#efa472', [82, 96, 30, 25], [114, 80, 26, 28]],
  ['#efa77a', [83, 82, 29, 21]],
  ['#dfc7ef', [86, 80, 32, 22], [132, 64, 25, 22]],
  ['#e4a151', [101, 94, 34, 23], [143, 81, 25, 23]],
  ['#262635', [89, 87, 31, 24], [130, 82, 28, 23]],
  ['#965235', [66, 58, 28, 21], [112, 52, 27, 22]],
  ['#8363a0', [75, 78, 34, 29], [136, 95, 29, 29]],
  ['#c07a55', [90, 78, 31, 22], [133, 75, 22, 22]],
  ['#eda37a', [69, 77, 30, 28], [124, 66, 27, 27]]
]

function blink(id) {
  const [color, ...eyes] = eyelids[id]
  return eyes.map(([x, y, width, height]) =>
    `<span class="eyelid" aria-hidden="true" style="left:${x/1.92}%;top:${y/1.92}%;width:${width/1.92}%;height:${height/1.92}%;--lid:${color};--delay:${-(id * .67)}s"></span>`
  ).join('')
}

function face(id) {
  if (!avatars[id]) return ''
  if (id === 0) return `<span class="face face-kiko" role="img" aria-label="Kiko">${blink(id)}</span>`
  const x = (id % 4) * 100 / 3
  const y = Math.floor((id % 12) / 4) * 50
  const sheet = sheets[Math.floor(id / 12)]
  return `<span class="face" role="img" aria-label="${avatars[id]}" style="background-image:url('/assets/${sheet}.png');background-position:${x}% ${y}%">${blink(id)}</span>`
}
