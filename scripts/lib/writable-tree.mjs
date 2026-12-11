import { existsSync } from 'node:fs'
import { chmod, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export async function makeTreeWritable(rootDir) {
  if (!existsSync(rootDir)) return
  if (process.platform !== 'win32') await chmod(rootDir, 0o755).catch(() => {})
  const entries = await readdir(rootDir, { withFileTypes: true }).catch(() => [])
  const files = []
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = join(rootDir, entry.name)
    if (entry.isDirectory()) await makeTreeWritable(full)
    else if (entry.isFile()) files.push(full)
  }
  const mode = process.platform === 'win32' ? 0o666 : 0o644
  for (let i = 0; i < files.length; i += 64) {
    await Promise.all(files.slice(i, i + 64).map(file => chmod(file, mode).catch(() => {})))
  }
}
