import { useMemo, useState } from 'react'
import { SearchIcon } from '../icons.tsx'
import type { CompanySkillItem, TranslateFn } from '../types.ts'

type SkillFilter = 'all' | 'everyone' | 'optional' | 'installed'

export interface SkillsTabProps {
  mode: 'file' | 'server' | 'invalid'
  skills: CompanySkillItem[]
  loading: boolean
  error: string | null
  t: TranslateFn
  onRefresh: () => Promise<void>
  onToggleSkill: (skill: CompanySkillItem, installed: boolean) => Promise<{ saved: boolean; synced?: boolean; error?: string }>
}

export function SkillsTab({
  mode,
  skills,
  loading,
  error,
  t,
  onRefresh,
  onToggleSkill,
}: SkillsTabProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SkillFilter>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return skills.filter((item) => {
      if (filter === 'everyone' && item.distribution !== 'everyone') return false
      if (filter === 'optional' && item.distribution !== 'optional') return false
      if (filter === 'installed' && item.distribution !== 'everyone' && !item.installed) return false
      if (q !== '') {
        const hay = `${item.title} ${item.description ?? ''} ${item.id}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [skills, query, filter])

  const handleToggle = async (skill: CompanySkillItem, nextInstalled: boolean): Promise<void> => {
    setBusyId(skill.id)
    setFeedback({ text: nextInstalled ? t('wb.skills.installing') : t('wb.skills.removing'), isError: false })
    try {
      const result = await onToggleSkill(skill, nextInstalled)
      if (!result.saved) throw new Error(result.error ?? 'Operation failed')
      const synced = result.synced === true
      const text = nextInstalled
        ? synced ? t('wb.skills.installedOk', { name: skill.title }) : t('wb.skills.installedPending', { name: skill.title })
        : synced ? t('wb.skills.removedOk', { name: skill.title }) : t('wb.skills.removedPending', { name: skill.title })
      setFeedback({ text, isError: false })
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : String(err), isError: true })
    } finally {
      setBusyId(null)
    }
  }

  if (mode !== 'server') {
    return (
      <div className="dsh_wb_inner">
        <div className="dsh_wb_notice">{t('wb.skills.fileModeNote')}</div>
      </div>
    )
  }

  return (
    <div className="dsh_wb_inner">
      <div className="dsh_wb_toolbar">
        <div className="dsh_wb_searchWrap">
          <span className="dsh_wb_searchIcon"><SearchIcon /></span>
          <input
            type="search"
            className="dsh_wb_input has-icon"
            value={query}
            placeholder={t('wb.searchPlaceholder')}
            onChange={(event) => { setQuery(event.target.value) }}
          />
        </div>
        <div className="dsh_wb_filters">
          {([
            ['all', 'wb.filter.all'],
            ['everyone', 'wb.filter.everyone'],
            ['optional', 'wb.filter.optional'],
            ['installed', 'wb.filter.installed'],
          ] as const).map(([key, labelKey]) => (
            <button
              key={key}
              type="button"
              className={`dsh_wb_tab ${filter === key ? 'is-active' : ''}`}
              onClick={() => { setFilter(key) }}
            >
              {t(labelKey)}
            </button>
          ))}
          <button
            type="button"
            className="dsh_wb_btn"
            disabled={loading}
            onClick={() => { void onRefresh() }}
          >
            {t('wb.refresh')}
          </button>
        </div>
      </div>

      {error !== null && <div className="dsh_wb_notice is-err" role="alert">{error}</div>}
      {feedback !== null && (
        <div className={`dsh_wb_notice ${feedback.isError ? 'is-err' : 'is-ok'}`} role={feedback.isError ? 'alert' : 'status'}>
          {feedback.text}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="dsh_wb_empty">
          {skills.length === 0 ? t('wb.skills.empty') : t('wb.skills.noMatch')}
        </div>
      ) : (
        <div className="dsh_wb_grid">
          {filtered.map((skill) => {
            const busy = busyId === skill.id
            return (
              <section key={skill.id} className="dsh_wb_card">
                <div className="dsh_wb_cardHead">
                  <h3 className="dsh_wb_cardTitle">{skill.title}</h3>
                  <span className="dsh_wb_badge">v{skill.version}</span>
                </div>
                {skill.description !== undefined && skill.description !== '' && (
                  <p className="dsh_wb_cardDesc">{skill.description}</p>
                )}
                <div className="dsh_wb_cardFoot">
                  {skill.distribution === 'everyone' ? (
                    <span className="dsh_wb_badge is-ok">{t('wb.skills.everyoneBadge')}</span>
                  ) : (
                    <>
                      {skill.installed ? (
                        <span className="dsh_wb_badge is-ok">{t('wb.skills.installedBadge')}</span>
                      ) : (
                        <span className="dsh_wb_badge">{t('wb.filter.optional')}</span>
                      )}
                      <button
                        type="button"
                        className={`dsh_wb_btn ${skill.installed ? 'is-danger' : 'is-primary'}`}
                        disabled={busy || busyId !== null}
                        onClick={() => { void handleToggle(skill, !skill.installed) }}
                      >
                        {skill.installed ? t('wb.skills.remove') : t('wb.skills.install')}
                      </button>
                    </>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
