import { zipSync } from 'fflate'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
const files = {}
await mkdir('dist/extension', { recursive: true })
for (const file of [
  ...(await readdir('extension')),
  'signals.js',
  'audit.js',
]) {
  if (file.startsWith('.')) continue
  const data = await readFile(
    (['signals.js', 'audit.js'].includes(file) ? 'src/' : 'extension/') + file,
  )
  files[file] = data
  await writeFile('dist/extension/' + file, data)
}
await writeFile('public/pixel-police.zip', zipSync(files))
