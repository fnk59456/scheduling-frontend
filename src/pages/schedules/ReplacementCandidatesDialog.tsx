import { useState } from 'react'
import { AlertTriangle, ChevronDown, Info, Loader2, UserCheck, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useApplyReplacement, useReplacementCandidates } from '@/hooks/useSchedules'
import { toast } from '@/hooks/use-toast'
import { parseApiErrorMessage } from '@/api/errors'
import { cn } from '@/lib/utils'
import type {
  ReplacementCandidate,
  ReplacementCandidateStatus,
  ReplacementCandidatesParams,
  ReplacementCandidatesResponse,
} from '@/types/schedule'

const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']

/** 整數不顯示 .0 */
function fmtHours(value: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)))
}

function shiftSubtitle(data: ReplacementCandidatesResponse) {
  const [, month, day] = data.date.split('-')
  const time = `${data.shift.start_time.slice(0, 5)}–${data.shift.end_time.slice(0, 5)}`
  return `${month}/${day}（${weekdayLabels[data.weekday] ?? ''}）${data.shift.name} ${time}`
}

const sectionMeta: Record<ReplacementCandidateStatus, { title: string; dot: string; border: string }> = {
  recommended: { title: '推薦', dot: 'bg-emerald-500', border: 'border-emerald-200 dark:border-emerald-900' },
  warning: { title: '可以排，但要留意', dot: 'bg-amber-500', border: 'border-amber-200 dark:border-amber-900' },
  blocked: { title: '不建議', dot: 'bg-slate-400', border: 'border-border' },
}

export function ReplacementCandidatesDialog({
  open,
  versionId,
  params,
  onOpenChange,
  onApplied,
}: {
  open: boolean
  versionId: number | undefined
  /** 換人：{ schedule }；加人：{ date, shift_template } */
  params: ReplacementCandidatesParams | null
  onOpenChange: (open: boolean) => void
  /** 套用成功後（班表已 invalidate）；呼叫端可重跑合規檢查 */
  onApplied?: () => void
}) {
  const [includeOtherBranches, setIncludeOtherBranches] = useState(false)
  const [showBlocked, setShowBlocked] = useState(false)
  const [confirming, setConfirming] = useState<ReplacementCandidate | null>(null)

  const queryParams = params
    ? (includeOtherBranches ? { ...params, include_other_branches: true } : params)
    : null
  const query = useReplacementCandidates(versionId, queryParams, open)
  const apply = useApplyReplacement()
  const data = query.data

  const canApply = data?.version_status === 'draft'
  const isAdd = data?.mode === 'add'

  const submit = async (candidate: ReplacementCandidate) => {
    if (!data || !versionId) return
    const name = candidate.employee.name || candidate.employee.employee_id
    try {
      if (data.mode === 'replace' && data.replacing) {
        await apply.mutateAsync({ mode: 'replace', scheduleId: data.replacing.schedule_id, employeeId: candidate.employee.id })
      } else {
        await apply.mutateAsync({
          mode: 'add',
          versionId,
          employeeId: candidate.employee.id,
          date: data.date,
          shiftTemplateId: data.shift.id,
          hours: data.shift.hours,
        })
      }
    } catch {
      return // 錯誤提示由 useApplyReplacement 處理
    }
    const notices = candidate.status === 'blocked' ? candidate.blockers : candidate.warnings
    toast({
      title: data.mode === 'replace' ? `已換成 ${name}` : `已排入 ${name}`,
      description: notices.length
        ? `請留意：${notices.map((item) => item.message).join('；')}`
        : '班表已更新。',
    })
    setConfirming(null)
    onOpenChange(false)
    onApplied?.()
  }

  const grouped: Record<ReplacementCandidateStatus, ReplacementCandidate[]> = { recommended: [], warning: [], blocked: [] }
  // 後端已排好順序；這裡只分段，不重排
  for (const candidate of data?.candidates ?? []) grouped[candidate.status].push(candidate)

  const renderCandidate = (candidate: ReplacementCandidate) => {
    const { employee } = candidate
    const reasons = candidate.reasons.slice(0, 2)
    const issues = candidate.status === 'warning' ? candidate.warnings : candidate.status === 'blocked' ? candidate.blockers : []
    return (
      <li key={employee.id} className="flex items-start gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-medium">{employee.name || employee.employee_id}</span>
            <span className="text-xs text-muted-foreground">（{employee.employee_id}）</span>
            {employee.position && <span className="text-xs text-muted-foreground">{employee.position}</span>}
            {!candidate.same_branch && employee.branch_name && (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">{employee.branch_name}</Badge>
            )}
          </p>
          {reasons.map((reason) => (
            <p key={reason} className="mt-0.5 text-xs text-muted-foreground">{reason}</p>
          ))}
          {issues.map((issue) => (
            <p key={`${issue.code}:${issue.message}`} className={cn(
              'mt-0.5 text-xs',
              candidate.status === 'warning' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
            )}>
              {issue.message}
            </p>
          ))}
          <p className="mt-0.5 text-xs text-muted-foreground">
            本週 {fmtHours(candidate.week_hours_before)} → {fmtHours(candidate.week_hours_after)}／{fmtHours(candidate.agreed_hours_per_week)} 小時
          </p>
        </div>
        {canApply && (
          <Button
            type="button"
            size="sm"
            variant={candidate.status === 'recommended' ? 'default' : 'outline'}
            className="shrink-0"
            disabled={apply.isPending}
            onClick={() => {
              if (candidate.status === 'blocked') setConfirming(candidate)
              else void submit(candidate)
            }}
          >
            {isAdd ? '排他' : '換成他'}
          </Button>
        )}
      </li>
    )
  }

  const renderSection = (status: ReplacementCandidateStatus) => {
    const list = grouped[status]
    if (list.length === 0) return null
    const meta = sectionMeta[status]
    const collapsible = status === 'blocked'
    const expanded = !collapsible || showBlocked
    return (
      <section key={status} className={cn('overflow-hidden rounded-lg border', meta.border)}>
        {collapsible ? (
          <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/40"
            aria-expanded={expanded} onClick={() => setShowBlocked((value) => !value)}>
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', meta.dot)} />
            <span className="text-sm font-medium">{meta.title}（{list.length}）</span>
            <ChevronDown className={cn('ml-auto h-4 w-4 shrink-0', expanded && 'rotate-180')} />
          </button>
        ) : (
          <h3 className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium">
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', meta.dot)} />
            {meta.title}（{list.length}）
          </h3>
        )}
        {expanded && <ul className="divide-y border-t">{list.map(renderCandidate)}</ul>}
      </section>
    )
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="inset-y-0 left-auto right-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 border-0 p-0 sm:rounded-none md:max-w-lg md:border-l">
          <header className="shrink-0 space-y-2 border-b px-4 py-4 sm:px-5">
            <DialogTitle className="flex items-center gap-2 pr-8">
              <Users className="h-5 w-5 text-primary" />
              {data ? (isAdd ? '補班人選' : '換班人選') : (params && 'schedule' in params ? '換班人選' : '補班人選')}
            </DialogTitle>
            <DialogDescription>{data ? shiftSubtitle(data) : '正在找可以排的人…'}</DialogDescription>
            {data?.replacing && (
              <div className="space-y-0.5 text-sm">
                <p>
                  目前：{data.replacing.employee.name || data.replacing.employee.employee_id}（{data.replacing.employee.employee_id}）
                </p>
                {data.replacing.resolves.length > 0 && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    換掉後可解決：{[...new Set(data.replacing.resolves.map((item) => item.rule_label))].join('、')}
                  </p>
                )}
                {data.replacing.remaining_count > 0 && (
                  <p className="text-xs text-muted-foreground">他身上還有 {data.replacing.remaining_count} 項違規不受影響</p>
                )}
              </div>
            )}
            {data && !canApply && (
              <p className="text-xs text-muted-foreground">這張班表已簽核或發布，只能查看人選；要套用請先取消簽核。</p>
            )}
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:px-5">
            {query.isLoading && (
              <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
            )}
            {query.isError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {parseApiErrorMessage(query.error, '無法取得換班人選')}
              </p>
            )}
            {data && (
              <>
                {data.cell_notes.map((note) => (
                  <p key={note.code} className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{note.message}
                  </p>
                ))}
                {data.coverage.planned === false && (
                  <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />每日班別計畫沒有開這個班
                  </p>
                )}
                {isAdd && data.coverage.required_max != null && data.coverage.assigned_after > data.coverage.required_max && (
                  <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />加了會超過人數上限 {data.coverage.required_max}
                  </p>
                )}

                {data.summary.total === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {data.scope === 'branch' ? '這個分店沒有其他在職員工可以排' : '這個機構沒有其他在職員工可以排'}
                  </p>
                ) : (
                  (['recommended', 'warning', 'blocked'] as const).map(renderSection)
                )}

                {data.scope === 'branch' && !includeOtherBranches && (
                  <Button type="button" variant="outline" size="sm" className="w-full"
                    onClick={() => { setIncludeOtherBranches(true); setShowBlocked(false) }}>
                    也看其他分店的人
                  </Button>
                )}
              </>
            )}
          </div>

          <footer className="shrink-0 border-t px-4 py-3 sm:px-5">
            <Button type="button" variant="outline" className="w-full" onClick={() => onOpenChange(false)}>關閉</Button>
          </footer>
        </DialogContent>
      </Dialog>

      {/* 「不建議」的人仍可排（手動排班提醒不擋），但要先確認 */}
      <Dialog open={!!confirming} onOpenChange={(value) => { if (!value) setConfirming(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              確定要排 {confirming?.employee.name || confirming?.employee.employee_id}？
            </DialogTitle>
            <DialogDescription>系統不建議這個人選，原因如下：</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {confirming?.blockers.map((item) => <li key={`${item.code}:${item.message}`}>{item.message}</li>)}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(null)}>取消</Button>
            <Button type="button" variant="destructive" disabled={apply.isPending}
              onClick={() => { if (confirming) void submit(confirming) }}>
              {apply.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserCheck className="mr-2 h-4 w-4" />}
              仍要排入
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
