/**
 * Bring the profile's plugin packages in line with the desired state.
 *
 * Installation goes through the runtime's own `dsh plugin --profile web`
 * command — the same package manager, registry plan and compatibility checks
 * a person's own `dsh plugin add` gets — and runs after the runtime is up, so
 * DSH's module reload picks the change up without a restart.
 *
 * Only `required` and `blocked` packages are touched. Anything else the
 * person installed stays; organisations that want an allow-list enforce it at
 * the registry they point `plugins.registry` at.
 * @module dsh-desktop-pro/enterprise/plugin-sync
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DesiredState } from '@dsh-desktop-pro/protocol'
import { WEB_PROFILE } from '../web-profile.ts'

export interface PluginPlan {
  install: Array<{ name: string; spec: string }>
  remove: string[]
}

interface ProfileManifest {
  dependencies?: Record<string, string>
  dsh?: { profile?: { bundles?: string[] } }
}

function installedVersion(dshHome: string, name: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(dshHome, 'profiles', WEB_PROFILE, 'node_modules', name, 'package.json'), 'utf8')) as { version?: unknown }
    return typeof manifest.version === 'string' ? manifest.version : undefined
  } catch {
    return undefined
  }
}

/** What has to change, judged from the profile on disk. */
export function planPluginSync(state: DesiredState, dshHome: string): PluginPlan {
  let manifest: ProfileManifest = {}
  try {
    manifest = JSON.parse(readFileSync(join(dshHome, 'profiles', WEB_PROFILE, 'package.json'), 'utf8')) as ProfileManifest
  } catch {
    manifest = {}
  }
  const dependencies = manifest.dependencies ?? {}
  const bundles = new Set(manifest.dsh?.profile?.bundles ?? [])
  const plan: PluginPlan = { install: [], remove: [] }
  for (const plugin of state.plugins?.required ?? []) {
    const declared = dependencies[plugin.name]
    const exactVersion = plugin.spec.startsWith(plugin.name + '@') ? plugin.spec.slice(plugin.name.length + 1) : undefined
    const satisfied = declared !== undefined && bundles.has(plugin.name) && (exactVersion !== undefined
      ? installedVersion(dshHome, plugin.name) === exactVersion
      // A pinned Git or tarball spec is satisfied when the profile records that same target.
      : declared === plugin.spec || declared.includes(plugin.spec.replace(/^git\+/, '').split('#')[1] ?? '\u0000'))
    if (!satisfied) plan.install.push(plugin)
  }
  for (const name of state.plugins?.blocked ?? []) {
    if (Object.hasOwn(dependencies, name) || bundles.has(name)) plan.remove.push(name)
  }
  return plan
}

export type PluginCommandRunner = (args: string[]) => Promise<{ ok: boolean; output: string }>

export interface PluginSyncCopy {
  /** Employee-facing problem copy follows the host UI language. */
  chinese?(): boolean
  /** Ordered npm registries to try (`registry` followed by `fallbackRegistries`). */
  registries?: readonly string[]
}

export function pluginRegistries(state: DesiredState): string[] {
  const out: string[] = []
  for (const url of [state.plugins?.registry, ...(state.plugins?.fallbackRegistries ?? [])]) {
    if (typeof url === 'string' && url !== '' && !out.includes(url)) out.push(url)
  }
  return out
}

export function redactMarketTokens(text: string): string {
  return text.replace(/(\/v1\/market\/)[^/\s]+(\/)/g, '$1<redacted>$2')
}

function zh(copy: PluginSyncCopy, chineseText: string, englishText: string): string {
  return copy.chinese?.() === true ? chineseText : englishText
}

function explainPluginInstallFailure(spec: string, output: string, copy: PluginSyncCopy): string {
  const safeOutput = redactMarketTokens(output)
  const tail = safeOutput.slice(-400)
  const isGit = /^git\+/i.test(spec)
  if (isGit && /allowBuilds|prepare|ignored build scripts/i.test(safeOutput)) {
    return zh(copy,
      '无法安装组织要求的 Git 插件（' + spec + '）：构建脚本被 pnpm 拦截。请联系管理员/IT 改用内部 npm 镜像或上传 .tgz 安装包。（' + tail + '）',
      'A Git plugin required by your organisation (' + spec + ') could not be installed because its build script was blocked by pnpm. Contact your administrator/IT to use an internal npm mirror or upload a .tgz package. (' + tail + ')')
  }
  if (isGit && /Could not resolve|unable to access|Authentication failed|Permission denied|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|fatal:/i.test(safeOutput)) {
    return zh(copy,
      '无法连接组织要求的 Git 插件仓库（' + spec + '）。客户端会稍后重试；如在内网环境，请联系管理员/IT 改用内部 npm 镜像或上传 .tgz 安装包。（' + tail + '）',
      'Could not reach the Git repository for a required plugin (' + spec + '). The client will retry; in an intranet environment, ask your administrator/IT to use an internal npm mirror or upload a .tgz package. (' + tail + ')')
  }
  if (/ERR_PNPM_FETCH_404|\bE404\b|404 Not Found/i.test(safeOutput)) {
    return zh(copy,
      '在配置的镜像源中未找到组织要求的插件（' + spec + '）。客户端会稍后重试；请联系管理员/IT 检查包名、版本或镜像源配置。（' + tail + '）',
      'A plugin required by your organisation (' + spec + ') was not found in the configured registry. The client will retry; contact your administrator/IT to verify the package name, version, or registry. (' + tail + ')')
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ERR_PNPM_FETCH/i.test(safeOutput)) {
    return zh(copy,
      '无法连接插件镜像源，未能安装组织要求的插件（' + spec + '）。客户端会稍后重试；请检查内网/VPN 或联系管理员/IT。（' + tail + '）',
      'Could not reach the plugin registry while installing a required plugin (' + spec + '). The client will retry; check your network/VPN or contact your administrator/IT. (' + tail + ')')
  }
  return zh(copy,
    '无法安装组织要求的插件（' + spec + '）。客户端会稍后重试；如果仍然失败，请联系管理员/IT。（could not install ' + spec + ': ' + tail + '）',
    'A plugin required by your organisation could not be installed (' + spec + '). The client will retry; if this keeps happening, contact your administrator/IT. (could not install ' + spec + ': ' + tail + ')')
}

/** Run the plan; every step is attempted and failures are returned as problems. */
export async function runPluginSync(plan: PluginPlan, run: PluginCommandRunner, copy: PluginSyncCopy = {}): Promise<string[]> {
  const problems: string[] = []
  const registries = copy.registries ?? []
  if (plan.remove.length > 0) {
    const args = ['plugin', '--profile', WEB_PROFILE, 'remove', ...plan.remove]
    if (registries[0] !== undefined) args.push('--config.registry=' + registries[0])
    const result = await run(args)
    if (!result.ok) {
      const tail = redactMarketTokens(result.output).slice(-400)
      problems.push(zh(copy,
        '无法移除组织禁用的插件（' + plan.remove.join(', ') + '）。客户端会稍后重试；如果仍然失败，请联系管理员/IT。（could not remove blocked plugins: ' + tail + '）',
        'The plugins blocked by your organisation could not be removed (' + plan.remove.join(', ') + '). The client will retry; if this keeps happening, contact your administrator/IT. (could not remove blocked plugins: ' + tail + ')'))
    }
  }
  for (const plugin of plan.install) {
    let result: { ok: boolean; output: string } = { ok: false, output: '' }
    if (registries.length === 0) {
      result = await run(['plugin', '--profile', WEB_PROFILE, 'add', plugin.spec])
    } else {
      for (const registry of registries) {
        result = await run(['plugin', '--profile', WEB_PROFILE, 'add', plugin.spec, '--registry=' + registry])
        if (result.ok) break
      }
    }
    if (!result.ok) problems.push(explainPluginInstallFailure(plugin.spec, result.output, copy))
  }
  return problems
}
