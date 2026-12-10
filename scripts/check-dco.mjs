/**
 * Require a DCO 1.1 Signed-off-by trailer on each non-merge commit in a range.
 * Pull-request CI passes --base and --head; a local run without flags checks HEAD.
 * Usage: node scripts/check-dco.mjs [--base <sha>] [--head <sha>]
 * @module desktop/scripts/check-dco
 */

import { spawnSync } from 'node:child_process'

const SIGN_OFF = /^Signed-off-by:\s+\S.*\s+<[^>\s]+@[^>\s]+>\s*$/m

function flag(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  if (result.error) {
    console.log('✗ dco: git failed: ' + result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim()
    console.log('✗ dco: git ' + args.join(' ') + (detail ? ': ' + detail : ''))
    process.exit(1)
  }
  return result.stdout
}

const base = flag('--base')
const head = flag('--head') ?? 'HEAD'
const rangeArgs = base === undefined ? ['-1', head] : [base + '..' + head]
const hashes = git(['rev-list', '--no-merges', ...rangeArgs])
  .split('\n')
  .map(line => line.trim())
  .filter(line => line !== '')

if (hashes.length === 0) {
  console.log('✓ dco: no non-merge commits in range')
  process.exit(0)
}

const unsigned = []
for (const hash of hashes) {
  const body = git(['log', '-1', '--format=%B', hash])
  if (!SIGN_OFF.test(body)) unsigned.push(hash.slice(0, 12))
}

if (unsigned.length > 0) {
  console.log('✗ dco: missing Signed-off-by on: ' + unsigned.join(', '))
  console.log('Use `git commit -s` (or `git commit --amend -s` for HEAD). See CONTRIBUTING.md.')
  process.exit(1)
}

console.log('✓ dco: ' + hashes.length + ' commit' + (hashes.length === 1 ? '' : 's') + ' signed-off')
