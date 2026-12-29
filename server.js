'use strict'

const { randomInt } = require('node:crypto')
const { createServer } = require('node:http')
const { networkInterfaces } = require('node:os')
const path = require('node:path')
const express = require('express')
const { Server } = require('socket.io')
const { addPlayer, act, broadcast, newRoom, requireAction, advance, playerLeft } = require('./room')

const assets = {
  'lucide.js': 'lucide/dist/umd/lucide.min.js',
  'fredoka.woff2': '@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2',
  'dm-sans.woff2': '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'
}

function publicUrl(socket, port) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '')
  const origin = socket.handshake.headers.origin
  if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) {
    return origin
  }
  const addresses = Object.values(networkInterfaces()).flat()
    .filter(network => network.family === 'IPv4' && !network.internal)
  const lan = addresses.find(network => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(network.address))
  return 'http://' + ((lan || addresses[0])?.address || 'localhost') + ':' + port
}

function createGame() {
  const app = express()
  const server = createServer(app)
  const io = new Server(server)
  const rooms = new Map()
  app.use(express.static(path.join(__dirname, 'public')))
  for (const [name, file] of Object.entries(assets)) {
    app.get('/assets/' + name, (_, response) => response.sendFile(require.resolve(file)))
  }

  const cleanup = setInterval(() => {
    for (const [code, room] of rooms) {
      if (room.screens.size || room.players.some(player => player.socket) || Date.now() - room.updated < 21600000) continue
      rooms.delete(code)
    }
  }, 60000)
  cleanup.unref()
  server.on('close', () => {
    clearInterval(cleanup)
    for (const room of rooms.values()) {
      clearTimeout(room.timer)
      for (const player of room.players) clearTimeout(player.grace)
    }
  })

  io.on('connection', socket => {
    let room
    let player
    let joining = false

    function detach(leaving) {
      if (!room) return
      if (!player) {
        room.screens.delete(socket)
        room = undefined
        return
      }
      if (player.socket !== socket) return
      const existing = room
      const departing = player
      room = player = undefined
      departing.socket = null
      departing.left = leaving
      function release() {
        departing.grace = null
        if (departing.socket) return
        if (existing.phase === 'lobby') {
          existing.players = existing.players.filter(other => other !== departing)
        }
        if (existing.host === departing.id) {
          existing.host = existing.players.find(other => other.socket)?.id || null
        }
        playerLeft(existing, departing)
        broadcast(existing)
      }
      if (leaving) release()
      else {
        departing.grace = setTimeout(release, 10000)
        broadcast(existing)
      }
    }

    socket.on('disconnect', () => detach(false))
    for (const event of ['create', 'join', 'resume', 'watch']) {
      socket.on(event, async (data, ack) => {
        if (typeof ack !== 'function') return
        if (joining || room) return ack({ ok: false, error: 'Ya tienes una sala abierta.' })
        joining = true
        try {
          let target = rooms.get(data.code)
          let member
          if (event === 'create') {
            let code
            do code = String(randomInt(100000, 1000000))
            while (rooms.has(code))
            target = await newRoom(code, publicUrl(socket, server.address().port), data, true)
            member = target.players[0]
            requireAction(socket.connected && !rooms.has(code), 'Vuelve a crear la sala.')
            rooms.set(code, target)
          } else {
            requireAction(target, 'No encontramos esa sala. Revisa el código.')
            if (event === 'resume') {
              member = target.players.find(other => !other.left && other.token === data.token)
              requireAction(member, 'Tu sesión ya no está disponible.')
              member.socket?.disconnect()
              clearTimeout(member.grace)
              member.grace = null
            } else if (event === 'join') {
              member = addPlayer(target, data)
            }
          }
          room = target
          player = member
          if (player) {
            player.socket = socket
            room.host ||= player.id
          } else {
            room.screens.add(socket)
          }
          ack({ ok: true, code: room.code, token: player?.token })
          broadcast(room)
        } catch (error) {
          ack({ ok: false, error: error.message })
        } finally {
          joining = false
        }
      })
    }

    for (const event of ['configure', 'topic', 'start', 'play', 'steal', 'free', 'review', 'resolve', 'next', 'rematch']) {
      socket.on(event, (data, ack) => {
        if (typeof ack !== 'function') return
        try {
          requireAction(player?.socket === socket)
          if (['intro', 'playing', 'steal'].includes(room.phase) && Date.now() >= room.deadline) {
            advance(room)
            broadcast(room)
            throw new Error('El turno cambió.')
          }
          act(room, player, event, data)
          ack({ ok: true })
          broadcast(room)
        } catch (error) {
          ack({ ok: false, error: error.message })
        }
      })
    }
    socket.on('leave', (_, ack) => {
      detach(true)
      if (typeof ack === 'function') ack({ ok: true })
    })
  })
  return server
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3016)
  createGame().listen(port, '0.0.0.0', () => console.log('Kiko’s Letras · http://localhost:' + port))
}

module.exports = { createGame, assets }
