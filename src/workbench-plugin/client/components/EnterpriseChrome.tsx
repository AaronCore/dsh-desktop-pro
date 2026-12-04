import type { UseWorkbenchHook } from '../icons.tsx'
import type { TranslateFn } from '../types.ts'

export interface EnterpriseStatusFooterProps {
  useWorkbench: UseWorkbenchHook
  t: TranslateFn
  onOpenWorkbench: (tab?: 'overview' | 'quotas') => void
}

export function EnterpriseStatusFooter({
  useWorkbench,
  t,
  onOpenWorkbench,
}: EnterpriseStatusFooterProps) {
  const status = useWorkbench(s => s.status)
  const quotas = useWorkbench(s => s.quotas)
  const ent = status?.enterprise
  if (ent === undefined || ent.mode === 'personal') return null

  const exhaustedQuota = quotas.some(q => q.spent && q.action === 'block')
  const firstProblem = (ent.problems ?? [])[0]

  if (ent.offline !== true && firstProblem === undefined && !exhaustedQuota) {
    return null
  }

  const isErr = firstProblem !== undefined || exhaustedQuota
  const message = firstProblem !== undefined
    ? t('wb.footer.problem', { msg: firstProblem })
    : exhaustedQuota
      ? t('wb.footer.quotaExhausted')
      : t('wb.footer.offline')

  return (
    <footer className={`dsh_wb_footerBar ${isErr ? 'is-err' : ''}`} role="status">
      <span>{message}</span>
      <button
        type="button"
        className="dsh_wb_btn"
        onClick={() => { onOpenWorkbench(exhaustedQuota ? 'quotas' : 'overview') }}
      >
        {t('wb.footer.open')}
      </button>
    </footer>
  )
}
