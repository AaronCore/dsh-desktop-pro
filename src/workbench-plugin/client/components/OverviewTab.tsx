import { formatDeniedTools } from '../../../main/enterprise/tool-labels.ts'
import { formatQuotaRuleLine } from '../../../main/quota-format.ts'
import type { WorkbenchTabId } from '../bridge.ts'
import type { CompanyMcpItem, CompanyQuotaItem, CompanySkillItem, ConnectionStatus, TranslateFn } from '../types.ts'

export interface OverviewTabProps {
  status: ConnectionStatus
  skills: CompanySkillItem[]
  skillsLoaded: boolean
  mcps: CompanyMcpItem[]
  mcpsLoaded: boolean
  quotas: CompanyQuotaItem[]
  quotasLoaded: boolean
  quotasTimeZone: string
  chinese: boolean
  t: TranslateFn
  onSelectTab: (tab: WorkbenchTabId) => void
}

function formatTime(ms: number | undefined, chinese: boolean): string {
  if (ms === undefined) return '—'
  try {
    return new Date(ms).toLocaleString(chinese ? 'zh-CN' : 'en-US')
  } catch {
    return new Date(ms).toISOString()
  }
}

function quotaRatio(q: CompanyQuotaItem): number {
  if (q.amount <= 0) return q.spent ? 100 : 0
  return Math.min(100, Math.round((q.used / q.amount) * 100))
}

function GaugeIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 18a10 10 0 1 1 17 0" />
      <path d="m12 14 4-5" />
      <path d="M12 14h.01" />
    </svg>
  )
}

export function OverviewTab({
  status,
  skills,
  skillsLoaded,
  mcps,
  mcpsLoaded,
  quotas,
  quotasLoaded,
  quotasTimeZone,
  chinese,
  t,
  onSelectTab,
}: OverviewTabProps) {
  const ent = status.enterprise
  if (ent === undefined || ent.mode === 'personal') return null
  const problems = ent.problems ?? []
  const policy = ent.policy
  const models = policy?.models ?? []
  const deniedLabel = policy !== undefined && policy.deniedTools.length > 0
    ? formatDeniedTools(policy.deniedTools, chinese)
    : ''
  const topQuotas = quotas.slice(0, 3)

  const skillsInstalled = skills.filter(s => s.installed).length
  const skillsEveryone = skills.filter(s => s.distribution === 'everyone').length
  const mcpsEnabled = mcps.filter(m => m.installed).length
  const mcpsEveryone = mcps.filter(m => m.distribution === 'everyone').length
  const exhaustedCount = quotas.filter(q => q.spent).length

  return (
    <div className="dsh_wb_inner">
      {problems.length > 0 && (
        <div className="dsh_wb_notice is-err" role="alert">
          {problems.join(chinese ? '；' : '; ')}
        </div>
      )}

      <div className="dsh_wb_kpiGrid">
        <button type="button" className="dsh_wb_kpiCard is-clickable" onClick={() => { onSelectTab('skills') }}>
          <span className="dsh_wb_kpiLabel">{t('wb.kpi.skills')}</span>
          <span className="dsh_wb_kpiVal">{skillsLoaded ? String(skills.length) : '—'}</span>
          <span className="dsh_wb_kpiSub">
            {skillsLoaded
              ? t('wb.kpi.skillsSub', { installed: skillsInstalled, everyone: skillsEveryone })
              : t('wb.kpi.loading')}
          </span>
        </button>

        <button type="button" className="dsh_wb_kpiCard is-clickable" onClick={() => { onSelectTab('mcps') }}>
          <span className="dsh_wb_kpiLabel">{t('wb.kpi.mcps')}</span>
          <span className="dsh_wb_kpiVal">{mcpsLoaded ? String(mcps.length) : '—'}</span>
          <span className="dsh_wb_kpiSub">
            {mcpsLoaded
              ? t('wb.kpi.mcpsSub', { enabled: mcpsEnabled, everyone: mcpsEveryone })
              : t('wb.kpi.loading')}
          </span>
        </button>

        <div className="dsh_wb_kpiCard">
          <span className="dsh_wb_kpiLabel">{t('wb.kpi.models')}</span>
          <span className="dsh_wb_kpiVal">{models.length > 0 ? String(models.length) : '—'}</span>
          <span className="dsh_wb_kpiSub">
            {policy?.defaultModel !== undefined
              ? t('wb.kpi.modelsSub', { model: policy.defaultModel })
              : t('wb.overview.noModels')}
          </span>
        </div>

        <button
          type="button"
          className={`dsh_wb_kpiCard ${ent.mode === 'server' ? 'is-clickable' : ''}`}
          onClick={() => { if (ent.mode === 'server') onSelectTab('quotas') }}
        >
          <span className="dsh_wb_kpiLabel">{t('wb.kpi.quotas')}</span>
          <span className="dsh_wb_kpiVal">
            {ent.mode === 'server' ? (quotasLoaded ? String(quotas.length) : '—') : '0'}
          </span>
          <span className="dsh_wb_kpiSub">
            {ent.mode !== 'server' || (quotasLoaded && quotas.length === 0)
              ? t('wb.kpi.unlimited')
              : !quotasLoaded
                ? t('wb.kpi.loading')
                : exhaustedCount > 0
                  ? t('wb.kpi.quotasExhausted', { n: exhaustedCount })
                  : t('wb.kpi.quotasSub', { total: quotas.length })}
          </span>
        </button>
      </div>

      <div className="dsh_wb_splitGrid">
        <section className="dsh_wb_card">
          <div className="dsh_wb_cardHead">
            <h2 className="dsh_wb_cardTitle">{t('wb.overview.policyConnCard')}</h2>
            {ent.revision !== undefined && (
              <span className="dsh_wb_badge">{t('wb.rev', { n: ent.revision })}</span>
            )}
          </div>
          <dl className="dsh_wb_facts">
            <dt>{t('wb.overview.orgName')}</dt>
            <dd>{ent.organization ?? t('wb.defaultOrg')}</dd>
            <dt>{t('wb.overview.mode')}</dt>
            <dd>{ent.mode === 'file' ? t('wb.overview.modeFile') : t('wb.overview.modeServer')}</dd>
            {ent.lastCheckedAt !== undefined && (
              <>
                <dt>{t('wb.overview.lastCheck')}</dt>
                <dd>{formatTime(ent.lastCheckedAt, chinese)}</dd>
              </>
            )}
            {ent.managedFile !== undefined && (
              <>
                <dt>{t('wb.overview.managedFile')}</dt>
                <dd className="dsh_wb_mono">{ent.managedFile}</dd>
              </>
            )}
            {policy?.defaultModel !== undefined && (
              <>
                <dt>{t('wb.overview.defaultModel')}</dt>
                <dd>{policy.defaultModel}</dd>
              </>
            )}
            <dt>{t('wb.overview.models')}</dt>
            <dd>
              {models.length > 0 ? (
                <div className="dsh_wb_chips">
                  {models.map(m => <span key={m} className="dsh_wb_chip">{m}</span>)}
                </div>
              ) : t('wb.overview.noModels')}
            </dd>
            <dt>{t('wb.overview.webSearch')}</dt>
            <dd>{t('wb.overview.webSearchUnavailable')}</dd>
            <dt>{t('wb.overview.deniedTools')}</dt>
            <dd>
              {deniedLabel !== '' ? (
                <div className="dsh_wb_chips">
                  <span className="dsh_wb_chip is-warn">{deniedLabel}</span>
                </div>
              ) : t('wb.overview.none')}
            </dd>
          </dl>
        </section>

        <section className="dsh_wb_card">
          <div className="dsh_wb_cardHead">
            <h2 className="dsh_wb_cardTitle">{t('wb.overview.quotaCard')}</h2>
            {ent.mode === 'server' && (
              <button type="button" className="dsh_wb_btn" onClick={() => { onSelectTab('quotas') }}>
                {t('wb.overview.viewAllQuotas')}
              </button>
            )}
          </div>
          {topQuotas.length === 0 ? (
            <div className="dsh_wb_emptyBox">
              <div className="dsh_wb_emptyIcon"><GaugeIcon /></div>
              <div className="dsh_wb_groupLabel">{t('wb.quotas.emptyTitle')}</div>
              <p className="dsh_wb_cardDesc">{t('wb.quotas.emptyDesc')}</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {topQuotas.map((q) => {
                const pct = quotaRatio(q)
                const line = formatQuotaRuleLine(q, quotasTimeZone, !chinese)
                const fillTone = q.spent || pct >= 100 ? 'is-err' : pct >= 80 ? 'is-warn' : ''
                return (
                  <div key={q.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div className="dsh_wb_cardHead">
                      <span style={{ fontSize: 12.5, fontWeight: 500 }}>{line.title}</span>
                      <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }}>{pct}%</span>
                    </div>
                    <div className="dsh_wb_progressTrack">
                      <div className={`dsh_wb_progressFill ${fillTone}`} style={{ width: `${String(pct)}%` }} />
                    </div>
                    <span className="dsh_wb_cardDesc">{line.detail}</span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
