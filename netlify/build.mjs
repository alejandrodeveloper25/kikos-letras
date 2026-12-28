import { copyFile, cp, mkdir } from 'node:fs/promises'
import { assets } from '../server.js'

await cp('public', 'dist', { recursive: true })
await mkdir('dist/socket.io', { recursive: true })
await copyFile('netlify/client.js', 'dist/socket.io/socket.io.js')
for (const [name, file] of Object.entries(assets)) {
  await copyFile('node_modules/' + file, 'dist/assets/' + name)
}
