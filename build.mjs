import { build } from 'vite'
import './pack.mjs'
import { copyFile, mkdir } from 'node:fs/promises'
await mkdir('public/traces', { recursive: true })
for (const name of [
  'channels',
  'clean',
  'conflict',
  'duplicate',
  'failed',
  'missing',
]) {
  await copyFile(
    'recordings/' + name + '.har',
    'public/traces/' + name + '.har',
  )
}
await build()
