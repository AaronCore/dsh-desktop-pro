/**
 * Local disk-backed hosting for offline Agent runtime zip packages.
 * Enables console administrators to upload and manage Channel B packages so
 * clients download directly from the management server without an external file host.
 * @module @dsh-desktop-pro/server/runtime-packs
 */

import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { basename, join } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import {
  isSignedDocument,
  type AgentRuntimePlatform,
  type ProfileSpec,
} from '@dsh-desktop-pro/protocol'
import type { ServerConfig } from './config.ts'
import type { Db } from './db.ts'
import { HttpError } from './http.ts'

const MAX_MANIFEST_BYTES = 16 * 1024 * 1024
const EOCD_SIG = 0x06054b50
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50
const ZIP64_EOCD_SIG = 0x06064b50
const CD_SIG = 0x02014b50
const LFH_SIG = 0x04034b50

export interface HostedRuntimePack {
  sha256: string
  platform: AgentRuntimePlatform
  runtimeVersion: string
  pythonVersion: string
  filename: string
  sizeBytes: number
  signed: boolean
  uploadedBy: string | null
  uploadedAt: number
  downloadUrl: string
  filePresent: boolean
}

function readU64LE(buf: Buffer, offset: number): number {
  const val = Number(buf.readBigUInt64LE(offset))
  if (!Number.isSafeInteger(val)) throw new HttpError(400, 'invalid_runtime_pack', 'zip64 offset out of range')
  return val
}

function parseZip64Extra(extra: Buffer, needUncomp: boolean, needComp: boolean, needOffset: boolean): {
  uncompressedSize?: number
  compressedSize?: number
  localHeaderOffset?: number
} {
  let pos = 0
  while (pos + 4 <= extra.length) {
    const id = extra.readUInt16LE(pos)
    const size = extra.readUInt16LE(pos + 2)
    pos += 4
    if (pos + size > extra.length) break
    if (id === 0x0001) {
      let cur = pos
      const out: { uncompressedSize?: number; compressedSize?: number; localHeaderOffset?: number } = {}
      if (needUncomp && cur + 8 <= pos + size) {
        out.uncompressedSize = readU64LE(extra, cur)
        cur += 8
      }
      if (needComp && cur + 8 <= pos + size) {
        out.compressedSize = readU64LE(extra, cur)
        cur += 8
      }
      if (needOffset && cur + 8 <= pos + size) {
        out.localHeaderOffset = readU64LE(extra, cur)
      }
      return out
    }
    pos += size
  }
  return {}
}

/** Extract and validate `runtime.json` from a ZIP file using bounded tail/header reads. */
export async function readRuntimeManifestFromZip(zipPath: string): Promise<{
  platform: AgentRuntimePlatform
  runtimeVersion: string
  pythonVersion: string
  signed: boolean
}> {
  const fileStat = await stat(zipPath)
  const totalSize = fileStat.size
  if (totalSize < 22) throw new HttpError(400, 'invalid_runtime_pack', 'file is not a zip archive')

  const fh = await open(zipPath, 'r')
  try {
    const tailLen = Math.min(totalSize, 65_557)
    const tailStart = totalSize - tailLen
    const tail = Buffer.alloc(tailLen)
    await fh.read(tail, 0, tailLen, tailStart)

    let eocdOffset = -1
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG && i + 22 + tail.readUInt16LE(i + 20) <= tailLen) {
        eocdOffset = i
        break
      }
    }
    if (eocdOffset < 0) throw new HttpError(400, 'invalid_runtime_pack', 'zip end-of-central-directory missing')

    let cdSize = tail.readUInt32LE(eocdOffset + 12)
    let cdOffset = tail.readUInt32LE(eocdOffset + 16)
    let totalEntries = tail.readUInt16LE(eocdOffset + 10)

    if (cdSize === 0xffffffff || cdOffset === 0xffffffff || totalEntries === 0xffff) {
      if (eocdOffset < 20 || tail.readUInt32LE(eocdOffset - 20) !== ZIP64_EOCD_LOCATOR_SIG) {
        throw new HttpError(400, 'invalid_runtime_pack', 'zip64 locator missing')
      }
      const z64Off = readU64LE(tail, eocdOffset - 12)
      if (z64Off + 56 > totalSize) throw new HttpError(400, 'invalid_runtime_pack', 'zip64 eocd out of range')
      const z64 = Buffer.alloc(56)
      await fh.read(z64, 0, 56, z64Off)
      if (z64.readUInt32LE(0) !== ZIP64_EOCD_SIG) throw new HttpError(400, 'invalid_runtime_pack', 'invalid zip64 eocd')
      totalEntries = readU64LE(z64, 32)
      cdSize = readU64LE(z64, 40)
      cdOffset = readU64LE(z64, 48)
    }

    if (totalEntries > 50_000 || cdSize > 64 * 1024 * 1024 || cdOffset + cdSize > totalSize) {
      throw new HttpError(400, 'invalid_runtime_pack', 'zip central directory bounds exceeded')
    }

    const cdBuf = Buffer.alloc(cdSize)
    await fh.read(cdBuf, 0, cdSize, cdOffset)

    let pos = 0
    let manifestEntry: {
      method: number
      crc32: number
      compressedSize: number
      uncompressedSize: number
      localHeaderOffset: number
    } | undefined

    for (let idx = 0; idx < totalEntries && pos + 46 <= cdBuf.length; idx++) {
      if (cdBuf.readUInt32LE(pos) !== CD_SIG) {
        throw new HttpError(400, 'invalid_runtime_pack', 'corrupt central directory header')
      }
      const method = cdBuf.readUInt16LE(pos + 10)
      const entryCrc = cdBuf.readUInt32LE(pos + 16)
      let compSize = cdBuf.readUInt32LE(pos + 20)
      let uncompSize = cdBuf.readUInt32LE(pos + 24)
      const nameLen = cdBuf.readUInt16LE(pos + 28)
      const extraLen = cdBuf.readUInt16LE(pos + 30)
      const commentLen = cdBuf.readUInt16LE(pos + 32)
      let lfhOff = cdBuf.readUInt32LE(pos + 42)
      const headerEnd = pos + 46 + nameLen + extraLen + commentLen
      if (headerEnd > cdBuf.length) break
      const name = cdBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
      if (name === 'runtime.json') {
        if (compSize === 0xffffffff || uncompSize === 0xffffffff || lfhOff === 0xffffffff) {
          const z64Extra = parseZip64Extra(
            cdBuf.subarray(pos + 46 + nameLen, pos + 46 + nameLen + extraLen),
            uncompSize === 0xffffffff,
            compSize === 0xffffffff,
            lfhOff === 0xffffffff,
          )
          uncompSize = z64Extra.uncompressedSize ?? uncompSize
          compSize = z64Extra.compressedSize ?? compSize
          lfhOff = z64Extra.localHeaderOffset ?? lfhOff
        }
        manifestEntry = { method, crc32: entryCrc, compressedSize: compSize, uncompressedSize: uncompSize, localHeaderOffset: lfhOff }
        break
      }
      pos = headerEnd
    }

    if (manifestEntry === undefined) throw new HttpError(400, 'invalid_runtime_pack', 'zip is missing runtime.json')
    if (manifestEntry.uncompressedSize > MAX_MANIFEST_BYTES || manifestEntry.compressedSize > MAX_MANIFEST_BYTES) {
      throw new HttpError(400, 'invalid_runtime_pack', 'runtime.json exceeds size limit')
    }

    const lfh = Buffer.alloc(30)
    await fh.read(lfh, 0, 30, manifestEntry.localHeaderOffset)
    if (lfh.readUInt32LE(0) !== LFH_SIG) throw new HttpError(400, 'invalid_runtime_pack', 'invalid local file header')
    const dataOffset = manifestEntry.localHeaderOffset + 30 + lfh.readUInt16LE(26) + lfh.readUInt16LE(28)
    const compBuf = Buffer.alloc(manifestEntry.compressedSize)
    await fh.read(compBuf, 0, manifestEntry.compressedSize, dataOffset)

    let rawJsonBuf: Buffer
    if (manifestEntry.method === 0) rawJsonBuf = compBuf
    else if (manifestEntry.method === 8) rawJsonBuf = inflateRawSync(compBuf, { maxOutputLength: MAX_MANIFEST_BYTES })
    else throw new HttpError(400, 'invalid_runtime_pack', 'unsupported compression method for runtime.json')

    if (crc32(rawJsonBuf) !== manifestEntry.crc32 || rawJsonBuf.length !== manifestEntry.uncompressedSize) {
      throw new HttpError(400, 'invalid_runtime_pack', 'runtime.json checksum mismatch')
    }

    let parsedDoc: unknown
    try {
      parsedDoc = JSON.parse(rawJsonBuf.toString('utf8')) as unknown
    } catch {
      throw new HttpError(400, 'invalid_runtime_pack', 'runtime.json is not valid JSON')
    }

    const signed = isSignedDocument(parsedDoc)
    const payload = isSignedDocument(parsedDoc) ? parsedDoc.payload : parsedDoc
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new HttpError(400, 'invalid_runtime_pack', 'invalid runtime manifest payload')
    }
    const rec = payload as Record<string, unknown>
    if (rec['schema'] !== 'dsh-desktop-pro/agent-runtime-manifest' || rec['version'] !== 1) {
      throw new HttpError(400, 'invalid_runtime_pack', 'unsupported runtime manifest schema or version')
    }
    const platform = rec['platform']
    if (platform !== 'win-x64' && platform !== 'mac-arm64') {
      throw new HttpError(400, 'invalid_runtime_pack', 'unsupported runtime pack platform')
    }
    const runtimeVersion = rec['runtimeVersion']
    const pythonVersion = rec['pythonVersion']
    if (typeof runtimeVersion !== 'string' || !/^\d+\.\d+\.\d+-r\d+$/.test(runtimeVersion)) {
      throw new HttpError(400, 'invalid_runtime_pack', 'invalid runtimeVersion')
    }
    if (typeof pythonVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(pythonVersion)) {
      throw new HttpError(400, 'invalid_runtime_pack', 'invalid pythonVersion')
    }
    if (!Array.isArray(rec['entries']) || rec['entries'].length === 0 || rec['entries'].length > 50_000) {
      throw new HttpError(400, 'invalid_runtime_pack', 'invalid manifest entries')
    }

    return { platform, runtimeVersion, pythonVersion, signed }
  } finally {
    await fh.close()
  }
}

export function createRuntimePackStore(db: Db, tenantId: string, config: ServerConfig) {
  function tenantDir(): string {
    return join(config.runtimePacksDir, tenantId)
  }

  function diskPathFor(sha256: string): string {
    return join(tenantDir(), sha256.toLowerCase() + '.zip')
  }

  function downloadUrlFor(sha256: string, filename: string): string {
    const base = config.publicUrl.replace(/\/$/, '')
    return `${base}/v1/runtime-packs/${sha256.toLowerCase()}/${encodeURIComponent(filename)}`
  }

  function safeFilename(requested: string | undefined, runtimeVersion: string, platform: AgentRuntimePlatform): string {
    const clean = basename(requested ?? '').replace(/[^A-Za-z0-9._-]/g, '_')
    if (clean !== '' && clean !== '.' && clean !== '..' && clean.toLowerCase().endsWith('.zip')) {
      return clean.slice(0, 120)
    }
    return `dsh-agent-runtime-${runtimeVersion}-${platform}.zip`
  }

  async function uploadFromStream(req: IncomingMessage, requestedFilename: string | undefined, uploadedBy: string): Promise<HostedRuntimePack> {
    const dir = tenantDir()
    await mkdir(dir, { recursive: true })
    const tmpPath = join(dir, '.tmp-' + randomBytes(8).toString('hex') + '.zip')
    const out = createWriteStream(tmpPath, { flags: 'w', mode: 0o600 })
    const hash = createHash('sha256')
    let sizeBytes = 0

    try {
      for await (const rawChunk of req) {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk)
        sizeBytes += chunk.length
        if (sizeBytes > config.runtimePackMaxBytes) {
          throw new HttpError(413, 'package_too_large', 'runtime pack exceeds configured maximum size')
        }
        hash.update(chunk)
        await new Promise<void>((resolve, reject) => {
          const onErr = (err: Error): void => { reject(err) }
          out.once('error', onErr)
          if (!out.write(chunk)) {
            out.once('drain', () => { out.off('error', onErr); resolve() })
          } else {
            out.off('error', onErr)
            resolve()
          }
        })
      }
      await new Promise<void>((resolve, reject) => {
        out.once('error', reject)
        out.end(() => { resolve() })
      })

      if (sizeBytes === 0) throw new HttpError(400, 'invalid_runtime_pack', 'empty upload body')
      const sha256 = hash.digest('hex')
      const meta = await readRuntimeManifestFromZip(tmpPath)
      const filename = safeFilename(requestedFilename, meta.runtimeVersion, meta.platform)
      const finalPath = diskPathFor(sha256)
      await rename(tmpPath, finalPath)

      const now = Date.now()
      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM agent_runtime_packages WHERE tenant_id = $1 AND sha256 = $2', [tenantId, sha256])
        await tx.run(
          'INSERT INTO agent_runtime_packages (tenant_id, sha256, platform, runtime_version, python_version, filename, size_bytes, signed, uploaded_by, uploaded_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
          [tenantId, sha256, meta.platform, meta.runtimeVersion, meta.pythonVersion, filename, sizeBytes, meta.signed ? 1 : 0, uploadedBy, now],
        )
      })

      return {
        sha256,
        platform: meta.platform,
        runtimeVersion: meta.runtimeVersion,
        pythonVersion: meta.pythonVersion,
        filename,
        sizeBytes,
        signed: meta.signed,
        uploadedBy,
        uploadedAt: now,
        downloadUrl: downloadUrlFor(sha256, filename),
        filePresent: true,
      }
    } finally {
      out.destroy()
      await rm(tmpPath, { force: true }).catch(() => undefined)
    }
  }

  async function list(): Promise<HostedRuntimePack[]> {
    const rows = await db.all<{
      sha256: string
      platform: AgentRuntimePlatform
      runtime_version: string
      python_version: string
      filename: string
      size_bytes: number
      signed: number
      uploaded_by: string | null
      uploaded_at: number
    }>(
      'SELECT sha256, platform, runtime_version, python_version, filename, size_bytes, signed, uploaded_by, uploaded_at FROM agent_runtime_packages WHERE tenant_id = $1 ORDER BY uploaded_at DESC',
      [tenantId],
    )
    return rows.map(row => ({
      sha256: row.sha256,
      platform: row.platform,
      runtimeVersion: row.runtime_version,
      pythonVersion: row.python_version,
      filename: row.filename,
      sizeBytes: Number(row.size_bytes),
      signed: Number(row.signed) === 1,
      uploadedBy: row.uploaded_by,
      uploadedAt: Number(row.uploaded_at),
      downloadUrl: downloadUrlFor(row.sha256, row.filename),
      filePresent: existsSync(diskPathFor(row.sha256)),
    }))
  }

  async function resolveDownload(rawSha256: string): Promise<{
    sha256: string
    filename: string
    sizeBytes: number
    filePath: string
  } | undefined> {
    if (!/^[0-9a-f]{64}$/i.test(rawSha256)) return undefined
    const sha256 = rawSha256.toLowerCase()
    const row = await db.get<{ filename: string; size_bytes: number }>(
      'SELECT filename, size_bytes FROM agent_runtime_packages WHERE tenant_id = $1 AND sha256 = $2',
      [tenantId, sha256],
    )
    if (row === undefined) return undefined
    const filePath = diskPathFor(sha256)
    if (!existsSync(filePath)) return undefined
    return { sha256, filename: row.filename, sizeBytes: Number(row.size_bytes), filePath }
  }

  async function remove(rawSha256: string, force = false): Promise<{
    sha256: string
    filename: string
    platform: string
    runtimeVersion: string
  }> {
    if (!/^[0-9a-f]{64}$/i.test(rawSha256)) throw new HttpError(404, 'runtime_pack_not_found')
    const sha256 = rawSha256.toLowerCase()
    const existing = await db.get<{ filename: string; platform: string; runtime_version: string }>(
      'SELECT filename, platform, runtime_version FROM agent_runtime_packages WHERE tenant_id = $1 AND sha256 = $2',
      [tenantId, sha256],
    )
    if (existing === undefined) throw new HttpError(404, 'runtime_pack_not_found')

    if (!force) {
      const activeProfiles = await db.all<{ id: string; name: string; spec: string }>(
        'SELECT p.id, p.name, v.spec FROM profiles p JOIN profile_versions v ON v.tenant_id = p.tenant_id AND v.profile_id = p.id AND v.version = p.current_version WHERE p.tenant_id = $1 AND p.archived_at IS NULL ORDER BY p.name',
        [tenantId],
      )
      const affected = activeProfiles.filter((row) => {
        const parsed = JSON.parse(row.spec) as ProfileSpec
        return Object.values(parsed.agentRuntime?.packages ?? {}).some(pkg => pkg?.sha256?.toLowerCase() === sha256)
      })
      if (affected.length > 0) {
        throw new HttpError(409, 'runtime_pack_in_use', 'runtime pack is referenced by profiles', {
          profiles: affected.map(p => ({ id: p.id, name: p.name })),
        })
      }
    }

    const removed = await db.run('DELETE FROM agent_runtime_packages WHERE tenant_id = $1 AND sha256 = $2', [tenantId, sha256])
    if (removed === 0) throw new HttpError(404, 'runtime_pack_not_found')
    await rm(diskPathFor(sha256), { force: true }).catch(() => undefined)
    return {
      sha256,
      filename: existing.filename,
      platform: existing.platform,
      runtimeVersion: existing.runtime_version,
    }
  }

  return { uploadFromStream, list, resolveDownload, remove }
}

export type RuntimePackStore = ReturnType<typeof createRuntimePackStore>
