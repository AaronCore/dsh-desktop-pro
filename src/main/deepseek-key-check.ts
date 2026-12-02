export interface DeepSeekKeyCheckResult {
  status: 'valid' | 'invalid' | 'unknown'
  httpStatus?: number
}

/**
 * Validate a newly saved DeepSeek official API key against `/models`.
 * Fails open to `'unknown'` on network/timeout/5xx so offline or proxied
 * users are not blocked, while surfacing explicit 401/403 rejections.
 */
export async function validateDeepSeekApiKey(
  apiKey: string,
  baseUrl?: string,
  timeoutMs = 2_500,
): Promise<DeepSeekKeyCheckResult> {
  const trimmed = apiKey.trim()
  if (trimmed === '') return { status: 'unknown' }
  const rawBase = baseUrl ?? process.env.DSH_DESKTOP_DEEPSEEK_API_BASE ?? 'https://api.deepseek.com'
  const endpoint = rawBase.replace(/\/+$/, '') + '/models'
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { authorization: 'Bearer ' + trimmed },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status === 401 || response.status === 403) {
      return { status: 'invalid', httpStatus: response.status }
    }
    if (response.ok) return { status: 'valid', httpStatus: response.status }
    return { status: 'unknown', httpStatus: response.status }
  } catch {
    return { status: 'unknown' }
  }
}
