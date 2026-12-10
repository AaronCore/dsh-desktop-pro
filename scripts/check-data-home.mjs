import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { generateOrganizationKey } from '@dsh-desktop-pro/protocol'
import {
  dshHomeForMode,
  hasIsolatedRuntimeSource,
  isLegacyClientHome,
  isPluginCompatibilityFailure,
  migrateLegacyClientHome,
  normalizeDshDataMode,
  normalizePluginPackageName,
  pluginCompatibilityFailureName,
  pluginCompatibilityFailureNames,
  shouldOfferSharedPluginRecovery,
} from '../src/main/data-home.ts'
import { createEnterpriseController } from '../src/main/enterprise/controller.ts'
import { PLAIN_CODEC } from '../src/main/enterprise/server-session.ts'

function check(name, condition) {
  if (!condition) throw new Error('check failed: ' + name)
  console.log('✓ ' + name)
}

check('unknown persisted modes fail closed to shared', normalizeDshDataMode('other') === 'shared')
check('shared mode uses the official home', dshHomeForMode('shared', 'user-home', 'client-home') === join('user-home', '.dsh'))
check('isolated mode stays inside the branded client home', dshHomeForMode('isolated', 'user-home', 'client-home') === join('client-home', 'dsh'))
check('probe alone cannot start an isolated environment', !hasIsolatedRuntimeSource(['probe']))
check('a spawnable runtime can start an isolated environment', hasIsolatedRuntimeSource(['probe', 'bundled']))

for (const diagnostic of [
  'Error: plugin(s) failed to load: example.entry',
  'Error: plugin(s) failed to activate: example.entry',
  'Error: dsh: plugin tree failed to load: failed to apply loader entry include (cordis:include): failed to import loader entry better-sidebar (dsh-better-sidebar)',
  'failed to import loader entry better-sidebar (dsh-better-sidebar): missing named export',
  'Bundle package "old-plugin" was not found',
  "Bundle package 'old-plugin' does not declare dsh.bundle",
]) {
  check('recognises plugin failure: ' + diagnostic, isPluginCompatibilityFailure(diagnostic))
}
for (const diagnostic of [
  'EADDRINUSE: address already in use 127.0.0.1:3080',
  'EACCES: permission denied',
  'Cannot find the bundled dsh runtime',
  'settings.yaml is invalid',
  'Error: dsh: plugin tree failed to load: settings.yaml is invalid',
  'Error: dsh: plugin tree failed to load: failed to apply loader entry include (cordis:include): settings.yaml is invalid',
]) {
  check('does not isolate an unrelated failure: ' + diagnostic, !isPluginCompatibilityFailure(diagnostic))
}

const wrappedDiagnostic = 'Error: dsh: plugin tree failed to load: failed to apply loader entry include (cordis:include): failed to import loader entry better-sidebar (dsh-better-sidebar): missing named export'
check('extracts the failing package from a nested loader diagnostic', pluginCompatibilityFailureName(wrappedDiagnostic) === 'dsh-better-sidebar')
check('extracts a scoped bundle package', pluginCompatibilityFailureName('Bundle package "@scope/old-plugin" was not found') === '@scope/old-plugin')
check('extracts every distinct plugin from one startup failure', JSON.stringify(pluginCompatibilityFailureNames([
  'failed to import loader entry first (plugin-one): missing export',
  'failed to apply loader entry second (@scope/plugin-two): missing export',
  'dsh: plugin(s) failed to load: plugin-one, @scope/plugin-two; see errors above',
].join('\n'))) === JSON.stringify(['plugin-one', '@scope/plugin-two']))
check('does not report the cordis include entry as a plugin package', pluginCompatibilityFailureName('failed to apply loader entry include (cordis:include): invalid settings') === undefined)
check('rejects a path-shaped plugin value', normalizePluginPackageName('/tmp/plugin.js') === undefined)
check('rejects arbitrary diagnostic text as a plugin value', normalizePluginPackageName('plugin failed; remove everything') === undefined)

check('frozen shared mode offers plugin recovery', shouldOfferSharedPluginRecovery({
  selectable: true, frozenMode: 'shared', restartScheduled: false,
}) === true)
check('frozen isolated mode does not offer shared recovery', shouldOfferSharedPluginRecovery({
  selectable: true, frozenMode: 'isolated', restartScheduled: false,
}) === false)
check('a scheduled data-mode restart does not offer recovery', shouldOfferSharedPluginRecovery({
  selectable: true, frozenMode: 'shared', restartScheduled: true,
}) === false)
check('unselectable data mode does not offer recovery', shouldOfferSharedPluginRecovery({
  selectable: false, frozenMode: 'shared', restartScheduled: false,
}) === false)
check('unset frozen mode does not offer recovery', shouldOfferSharedPluginRecovery({
  selectable: true, frozenMode: undefined, restartScheduled: false,
}) === false)

const work = mkdtempSync(join(tmpdir(), 'dsh-desktop-data-home-'))
try {
  const legacy = join(work, '.dsh-desktop')
  const branded = join(work, '.bruc3van-dsh-desktop')
  writeFileSync(legacy, 'unrelated file')
  check('a colliding plain file is not treated as the legacy client home', !isLegacyClientHome(legacy))
  check('a colliding plain file is never migrated', migrateLegacyClientHome(legacy, branded) === 'not-needed')
  rmSync(legacy)
  mkdirSync(legacy)
  writeFileSync(join(legacy, 'settings.json'), '{"unrelated":true}\n')
  check('an unrelated directory with settings is not claimed', !isLegacyClientHome(legacy))
  check('an unrelated directory is never migrated', migrateLegacyClientHome(legacy, branded) === 'not-needed')
  rmSync(legacy, { recursive: true })
  mkdirSync(join(legacy, 'bin'), { recursive: true })
  writeFileSync(join(legacy, 'settings.json'), '{"connectionMode":"smart"}\n')
  writeFileSync(join(legacy, 'bin', 'dsh.cmd'), 'legacy shim')
  check('recognises a legacy client settings document', isLegacyClientHome(legacy))
  check('first branded launch migrates the whole legacy client home', migrateLegacyClientHome(legacy, branded) === 'moved')
  check('legacy path is no longer active after the move', !existsSync(legacy))
  check('settings survive the namespace migration', readFileSync(join(branded, 'settings.json'), 'utf8').includes('smart'))
  check('generated tools survive the namespace migration', readFileSync(join(branded, 'bin', 'dsh.cmd'), 'utf8') === 'legacy shim')

  mkdirSync(legacy, { recursive: true })
  writeFileSync(join(legacy, 'legacy-only'), 'keep')
  check('an existing branded home is never merged over', migrateLegacyClientHome(legacy, branded) === 'not-needed')
  check('legacy data remains when both namespaces exist', existsSync(join(legacy, 'legacy-only')))
} finally {
  const target = resolve(work)
  const root = resolve(tmpdir())
  if (target.startsWith(root + '\\') || target.startsWith(root + '/')) rmSync(target, { recursive: true, force: true })
}

function controllerOptions(clientHome, managedDir) {
  return {
    clientHome,
    managedDir,
    clientVersion: '0.0.0',
    chinese: () => false,
    policyPluginPath: () => undefined,
    secrets: () => PLAIN_CODEC,
    openBrowser: async () => {},
    runPluginCommand: async () => ({ ok: true, output: '' }),
    dshVersion: () => undefined,
    log: () => {},
  }
}

const enrollmentWork = mkdtempSync(join(tmpdir(), 'dsh-desktop-enrollment-home-'))
try {
  const org = generateOrganizationKey()
  const enrollment = {
    schema: 'dsh-desktop-pro/enrollment',
    version: 1,
    server: 'https://dsh.acme.example',
    organization: { id: 'acme', name: 'Acme' },
    keys: [org.record],
  }
  const emptyManaged = join(enrollmentWork, 'empty-managed')
  mkdirSync(emptyManaged)
  const joinLegacy = join(enrollmentWork, 'self-join', '.dsh-desktop')
  const joinBranded = join(enrollmentWork, 'self-join', '.bruc3van-dsh-desktop')
  mkdirSync(join(joinLegacy, 'enterprise'), { recursive: true })
  writeFileSync(join(joinLegacy, 'settings.json'), '{"connectionMode":"smart"}\n')
  writeFileSync(join(joinLegacy, 'enterprise', 'enrollment.json'), JSON.stringify(enrollment))
  const joined = createEnterpriseController(controllerOptions(joinBranded, emptyManaged))
  const constructionSource = joined.source
  check('self-join is personal before branded enrollment exists', joined.active() === false)
  check('construction source is personal before reload', constructionSource.kind === 'personal')
  check('legacy self-join migrates into the branded home', migrateLegacyClientHome(joinLegacy, joinBranded) === 'moved')
  joined.reloadManagedSource()
  check('reload activates the migrated self-join', joined.active() === true)
  check('enterprise dsh home is under the branded client home', joined.dshHome() === join(joinBranded, 'enterprise', 'dsh'))
  check('source getter reflects the migrated enrollment', joined.source.kind === 'server' && joined.source.joined === true)
  check('reload does not keep the construction snapshot', constructionSource.kind === 'personal' && joined.source.kind === 'server')
  joined.stop()

  const systemManaged = join(enrollmentWork, 'system-managed')
  mkdirSync(systemManaged)
  writeFileSync(join(systemManaged, 'enrollment.json'), JSON.stringify(enrollment))
  const systemLegacy = join(enrollmentWork, 'system-move', '.dsh-desktop')
  const systemBranded = join(enrollmentWork, 'system-move', '.bruc3van-dsh-desktop')
  mkdirSync(systemLegacy, { recursive: true })
  writeFileSync(join(systemLegacy, 'settings.json'), '{"connectionMode":"smart"}\n')
  const systemMoved = createEnterpriseController(controllerOptions(systemBranded, systemManaged))
  check('system enrollment is active before client-home migration', systemMoved.active() === true)
  check('legacy client home still migrates beside a system enrollment', migrateLegacyClientHome(systemLegacy, systemBranded) === 'moved')
  systemMoved.reloadManagedSource()
  check('system enrollment stays active after client-home migration', systemMoved.active() === true)
  systemMoved.stop()

  const systemKeptLegacy = join(enrollmentWork, 'system-keep', '.dsh-desktop')
  const systemKeptBranded = join(enrollmentWork, 'system-keep', '.bruc3van-dsh-desktop')
  mkdirSync(systemKeptLegacy, { recursive: true })
  mkdirSync(systemKeptBranded, { recursive: true })
  writeFileSync(join(systemKeptLegacy, 'settings.json'), '{"connectionMode":"smart"}\n')
  writeFileSync(join(systemKeptBranded, 'settings.json'), '{"connectionMode":"smart"}\n')
  const systemKept = createEnterpriseController(controllerOptions(systemKeptBranded, systemManaged))
  check('system enrollment is active when branded home already exists', systemKept.active() === true)
  check('an existing branded home is not migrated over a system enrollment', migrateLegacyClientHome(systemKeptLegacy, systemKeptBranded) === 'not-needed')
  systemKept.reloadManagedSource()
  check('system enrollment stays active when migration is not needed', systemKept.active() === true)
  systemKept.stop()
} finally {
  const target = resolve(enrollmentWork)
  const root = resolve(tmpdir())
  if (target.startsWith(root + '\\') || target.startsWith(root + '/')) rmSync(target, { recursive: true, force: true })
}

console.log('data-home checks passed')
