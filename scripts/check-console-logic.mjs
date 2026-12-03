/**
 * Console pure-logic checks: smart paste, MCP JSON import, organization-tree
 * cycle safety, plugin install specs, and the line diff's edit-script invariant.
 */
import assert from 'node:assert/strict'

Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'zh', setItem: () => undefined } })
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' } })
Object.defineProperty(globalThis, 'document', { value: { documentElement: {}, cookie: '' } })

const { parsePastedConfig } = await import('../apps/console/paste.js')
const { parseMcpJson } = await import('../apps/console/mcp-json.js')
const { loc } = await import('../apps/console/localized.js')
const { buildOrgTree } = await import('../apps/console/org-tree.js')
const { sameDirtyScope } = await import('../apps/console/hash-scope.js')
const { diffLines } = await import('../apps/console/ui.js')
const { installSpec } = await import('../apps/console/page-profiles.js')

// Smart paste: curl, dotenv/OpenAI-style variables, OpenCode JSON and labelled plain text.
const curl = parsePastedConfig('curl https://api.deepseek.com/chat/completions -H "Authorization: Bearer sk-test123456789" -d \'{"model":"deepseek-chat"}\'')
assert.equal(curl.baseUrl, 'https://api.deepseek.com')
assert.equal(curl.apiKey, 'sk-test123456789')
assert.deepEqual(curl.models, ['deepseek-chat'])

const env = parsePastedConfig('OPENAI_BASE_URL=https://api.openai.com/v1\nOPENAI_API_KEY=sk-env123456789\nOPENAI_MODEL=gpt-4o')
assert.deepEqual([env.baseUrl, env.apiKey, env.models], ['https://api.openai.com/v1', 'sk-env123456789', ['gpt-4o']])

const openCode = parsePastedConfig('{"provider":{"acme":{"options":{"baseURL":"https://llm.example.com/v1","apiKey":"sk-json123456789"},"models":{"chat":{}}}}}')
assert.deepEqual([openCode.baseUrl, openCode.apiKey, openCode.models], ['https://llm.example.com/v1', 'sk-json123456789', ['chat']])

const plain = parsePastedConfig('Base URL: https://llm.example.com/v1\nAPI Key: sk-plain123456789\nModel: chat')
assert.deepEqual([plain.baseUrl, plain.apiKey, plain.models], ['https://llm.example.com/v1', 'sk-plain123456789', ['chat']])
console.log('✓ smart paste extracts curl, env, OpenCode JSON and labelled plain-text provider configuration')

// MCP JSON accepts the standard container forms, normalizes both transports and tolerates trailing commas.
const mcp = parseMcpJson('{"mcpServers":{"context7":{"url":"https://mcp.context7.com/mcp",},"fs":{"command":"npx","args":["-y","server-filesystem"],"env":{"ROOT":"."},},},}')
assert.equal(mcp.length, 2)
assert.equal(mcp.find(item => item.name === 'context7').config.transport, 'streamable-http')
assert.equal(mcp.find(item => item.name === 'fs').config.transport, 'stdio')
assert.deepEqual(mcp.find(item => item.name === 'fs').config.env, { ROOT: '.' })
assert.equal(parseMcpJson('not json at all'), null)
const literalArgs = ['literal,]', 'quoted ",}', 'escaped \\,]']
const literalMcp = JSON.stringify({ mcpServers: { example: { command: 'demo', args: literalArgs } } })
assert.deepEqual(parseMcpJson(literalMcp)[0].config.args, literalArgs)
assert.deepEqual(parseMcpJson(literalMcp.slice(0, -1) + ',}')[0].config.args, literalArgs, 'trailing-comma repair preserves quoted data')
console.log('✓ MCP JSON import handles streamable HTTP, stdio, environment maps and trailing commas')

// Organization-tree descendants remain finite and correct even when imported directory data contains a cycle.
const tree = buildOrgTree([
  { id: 'root', parent_id: null, name: 'Root' },
  { id: 'child', parent_id: 'root', name: 'Child' },
], [
  { id: 'u1', name: 'Alice', status: 'active', department_id: 'child' },
  { id: 'u2', name: 'Bob', status: 'active', department_id: 'root' },
])
assert.deepEqual([...tree.descendantIds('root')].sort(), ['child', 'root'])
assert.equal(tree.totalUserCount('root'), 2)
assert.equal(tree.deptPath('child'), 'Root / Child')
const cyclic = buildOrgTree([
  { id: 'a', parent_id: 'b', name: 'A' },
  { id: 'b', parent_id: 'a', name: 'B' },
], [])
assert.deepEqual([...cyclic.descendantIds('a')].sort(), ['a', 'b'])
console.log('✓ organization tree computes paths/counts and terminates on cyclic directory data')

// Localized text falls back predictably in Chinese mode.
assert.equal(loc({ zh: '中文', en: 'English' }), '中文')
assert.equal(loc({ en: 'English' }), 'English')
assert.equal(loc('plain'), 'plain')

// Git install specs are canonical whether the administrator pasted the repository with or without .git.
for (const url of ['https://git.example.com/team/plugin', 'https://git.example.com/team/plugin.git', 'https://git.example.com/team/plugin.git/']) {
  assert.equal(
    installSpec({ name: 'plugin', version: { version: '1.0.0', source: { type: 'git', url, commit: 'a'.repeat(40), path: 'packages/plugin' } } }),
    'git+https://git.example.com/team/plugin.git#' + 'a'.repeat(40) + '&path:/packages/plugin',
  )
}
assert.equal(installSpec({ name: 'plugin', version: { version: '1.2.3', source: { type: 'npm' } } }), 'plugin@1.2.3')
console.log('✓ localized text and plugin install specs are canonical')

assert.equal(sameDirtyScope('#/profiles/prg_1', '#/profiles/prg_1'), true)
assert.equal(sameDirtyScope('#/profiles/prg_1', '#/profiles/prg_1/tools'), true)
assert.equal(sameDirtyScope('#/profiles/prg_1', '#/profiles/prg_1?x=1'), true)
assert.equal(sameDirtyScope('#/profiles/prg_1', '#/profiles/prg_10'), false)
assert.equal(sameDirtyScope('', '#/profiles/prg_1'), false)
console.log('✓ dirty-editor route scopes respect exact segment boundaries')



// A diff edit script must reconstruct both inputs after removing additions or deletions.
function assertEditScript(before, after) {
  const ops = diffLines(before, after)
  assert.equal(ops.filter(([kind]) => kind !== 'add').map(([, line]) => line).join('\n'), before)
  assert.equal(ops.filter(([kind]) => kind !== 'del').map(([, line]) => line).join('\n'), after)
}
for (const [before, after] of [
  ['', ''],
  ['a\nb\nc', 'a\nx\nc'],
  ['a\nb', 'x\na\nb\ny'],
  ['same\nold\nsame', 'same\nnew\nsame'],
]) assertEditScript(before, after)
let seed = 42
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed }
for (let test = 0; test < 100; test += 1) {
  const lines = () => Array.from({ length: random() % 16 }, () => String.fromCharCode(97 + random() % 5)).join('\n')
  assertEditScript(lines(), lines())
}
assert.deepEqual(diffLines('a\nb\nc', 'a\nx\nc'), [['same', 'a'], ['del', 'b'], ['add', 'x'], ['same', 'c']])
console.log('✓ line diffs are valid edit scripts across fixed and deterministic randomized cases')

console.log('console-logic: PASS')
