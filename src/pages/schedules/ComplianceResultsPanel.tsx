import { useCallback, useMemo, useRef, useState } from 'react'
import { ArrowRight, CheckCircle, ChevronDown, ShieldAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  complianceRulePresentations,
  isSoftViolation,
  violationPresentation,
  type IssueSeverity,
} from '@/lib/scheduleCompliance'
import type { CheckComplianceResult, ComplianceViolation, StaffingCoverage } from '@/types/schedule'

type Filter = 'all' | IssueSeverity | 'coverage'

export type ComplianceTarget =
  | { kind: 'coverage'; item: StaffingCoverage }
  | { kind: IssueSeverity; item: ComplianceViolation }

export function isCoverageIssue(item: StaffingCoverage) {
  return item.status !== 'ok' || item.source === 'unplanned'
}

type GroupItem = {
  id: string
  employeeName: string
  date: string
  message: string
  target: ComplianceTarget
}

type Group = {
  key: string
  kind: IssueSeverity | 'coverage'
  title: string
  description: string
  suggestion: string
  items: GroupItem[]
}

const coverageMetadata = {
  under: {
    title: '人力不足',
    description: '已排人數低於每日班別計畫設定的需求人數。',
    suggestion: '指派工時還有餘裕的同事，或用 AI 排班補齊缺口。',
  },
  over: {
    title: '超過人數上限',
    description: '已排人數超過每日班別計畫設定的上限。',
    suggestion: '把多出來的人移到人力不足的班次，或調高這個班的上限。',
  },
  unplanned: {
    title: '未開班卻有人排班',
    description: '每日班別計畫沒有開這個班，卻有人被排進來。',
    suggestion: '到「每日班別」把這個班加進當天的計畫，或把人移到有開的班。',
  },
} as const

function coverageKind(item: StaffingCoverage) {
  if (item.source === 'unplanned') return 'unplanned' as const
  if (item.status === 'under') return 'under' as const
  return 'over' as const
}

function coverageMessage(item: StaffingCoverage) {
  if (item.source === 'unplanned') return `計畫沒開這個班，卻排了 ${item.assigned} 人`
  if (item.status === 'under') return `已排 ${item.assigned} / 需要 ${item.required_min} 人`
  return `已排 ${item.assigned} 人，超過上限 ${item.required_max ?? '未設定'}`
}

export function ComplianceResultsPanel({
  result,
  open,
  weekFrom,
  weekTo,
  messageForViolation,
  onNavigate,
  onClose,
  onRestoreFocus,
}: {
  result: CheckComplianceResult
  open: boolean
  weekFrom: string
  weekTo: string
  messageForViolation: (violation: ComplianceViolation) => string
  onNavigate: (target: ComplianceTarget) => void
  onClose: () => void
  onRestoreFocus: () => void
}) {
  const [scope, setScope] = useState<'week' | 'all'>('all')
  const [selectedFilter, setSelectedFilter] = useState<Filter | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<string | null | undefined>(undefined)
  const scrollTop = useRef(0)
  const listRef = useRef<HTMLDivElement | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const restoreList = useCallback((node: HTMLDivElement | null) => {
    listRef.current = node
    if (node) node.scrollTop = scrollTop.current
  }, [])

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>()
    const softRuleTypes = result.soft_rule_types ?? []
    const inScope = (date: string) => scope === 'all' || (date >= weekFrom && date <= weekTo)
    result.violations.forEach((violation, index) => {
      if (!inScope(violation.schedule_date)) return
      const kind: IssueSeverity = isSoftViolation(violation, softRuleTypes) ? 'soft' : 'hard'
      const key = `${kind}:${violation.rule}`
      const presentation = violationPresentation(violation, messageForViolation(violation))
      const group = map.get(key) ?? {
        key,
        kind,
        title: presentation.title,
        description: (complianceRulePresentations[violation.rule] ?? presentation).description,
        suggestion: presentation.suggestion,
        items: [],
      }
      group.items.push({
        id: `${key}:${index}`,
        employeeName: violation.employee_name || violation.employee_code || `員工 #${violation.employee_pk}`,
        date: violation.schedule_date,
        message: presentation.message,
        target: { kind, item: violation },
      })
      map.set(key, group)
    })
    result.coverage
      .filter((item) => isCoverageIssue(item) && inScope(item.date))
      .forEach((item, index) => {
        const coverageType = coverageKind(item)
        const metadata = coverageMetadata[coverageType]
        const key = `coverage:${coverageType}`
        const group = map.get(key) ?? { key, kind: 'coverage', ...metadata, items: [] }
        group.items.push({
          id: `${key}:${index}`,
          employeeName: item.shift_name || '全日',
          date: item.date,
          message: coverageMessage(item),
          target: { kind: 'coverage', item },
        })
        map.set(key, group)
      })
    const rank = { hard: 0, coverage: 1, soft: 2 }
    for (const group of map.values()) group.items.sort((a, b) => a.date.localeCompare(b.date))
    return [...map.values()].sort((left, right) => (
      rank[left.kind] - rank[right.kind] || right.items.length - left.items.length
    ))
  }, [messageForViolation, result, scope, weekFrom, weekTo])

  const counts = { all: 0, hard: 0, coverage: 0, soft: 0 }
  for (const group of groups) {
    counts[group.kind] += group.items.length
    counts.all += group.items.length
  }
  const filter = selectedFilter ?? (counts.hard ? 'hard' : counts.coverage ? 'coverage' : counts.soft ? 'soft' : 'all')
  const visibleGroups = filter === 'all' ? groups : groups.filter((group) => group.kind === filter)
  const openGroup = selectedGroup === undefined ? visibleGroups[0]?.key : selectedGroup

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
      <DialogContent
        className="inset-y-0 left-auto right-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 border-0 p-0 sm:rounded-none md:max-w-lg md:border-l"
        onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus({ preventScroll: true }) }}
        onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus() }}
      >
        <header className="shrink-0 border-b px-4 py-4 sm:px-5">
          <DialogTitle ref={titleRef} tabIndex={-1} className="flex items-center gap-2 pr-8 outline-none">
            <ShieldAlert className="h-5 w-5 text-destructive" />
            違規提醒
          </DialogTitle>
          <DialogDescription className="mt-2">選擇問題明細即可定位班表。</DialogDescription>
          <div className="mt-4 flex flex-wrap gap-1.5" aria-label="檢查範圍">
            {([['week', '本週'], ['all', '整個檢查範圍']] as const).map(([value, label]) => (
              <Button key={value} size="sm" variant={scope === value ? 'secondary' : 'ghost'}
                aria-pressed={scope === value} onClick={() => {
                  setScope(value)
                  setSelectedFilter(null)
                  setSelectedGroup(undefined)
                  scrollTop.current = 0
                  if (listRef.current) listRef.current.scrollTop = 0
                }}>
                {label}
              </Button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="問題分類">
            {([['all', '全部'], ['hard', '違規'], ['coverage', '人力異常'], ['soft', '提醒']] as const).map(([value, label]) => (
              <Button key={value} size="sm" variant={filter === value ? 'default' : 'outline'}
                aria-pressed={filter === value} onClick={() => {
                  setSelectedFilter(value)
                  setSelectedGroup(undefined)
                  scrollTop.current = 0
                  if (listRef.current) listRef.current.scrollTop = 0
                }}>
                {label} {counts[value]}
              </Button>
            ))}
          </div>
        </header>

        <div
          className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-4 sm:px-5"
          aria-label="問題明細"
          ref={restoreList}
          onScroll={(event) => { scrollTop.current = event.currentTarget.scrollTop }}
        >
          {visibleGroups.length === 0 && (
            <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <CheckCircle className="h-4 w-4" />
              {counts.all === 0 ? '這個範圍沒有檢查問題' : '這個分類沒有問題'}
            </p>
          )}
          {visibleGroups.map((group) => {
            const isOpen = openGroup === group.key
            return (
              <section key={group.key} className="overflow-hidden rounded-lg border">
                <button type="button" className="flex w-full items-center gap-2 px-3 py-3 text-left hover:bg-muted/40"
                  aria-expanded={isOpen} onClick={() => setSelectedGroup(isOpen ? null : group.key)}>
                  <span className={cn(
                    'h-2.5 w-2.5 shrink-0 rounded-full',
                    group.kind === 'hard' ? 'bg-destructive' : group.kind === 'soft' ? 'bg-amber-500' : 'bg-slate-500',
                  )} />
                  <span className="text-sm font-medium">{group.title}</span>
                  <Badge variant="secondary" className="ml-auto shrink-0">{group.items.length} 筆</Badge>
                  <ChevronDown className={cn('h-4 w-4 shrink-0', isOpen && 'rotate-180')} />
                </button>
                {isOpen && (
                  <div className="border-t">
                    <div className="space-y-1 bg-muted/40 p-3 text-xs text-muted-foreground">
                      <p>{group.description}</p>
                      <p><span className="font-medium text-foreground">處理建議　</span>{group.suggestion}</p>
                    </div>
                    <ul className="divide-y">
                      {group.items.map(({ id, employeeName, date, message, target }) => (
                        <li key={id}>
                          <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/40"
                            onClick={() => {
                              if (listRef.current) scrollTop.current = listRef.current.scrollTop
                              onNavigate(target)
                            }}>
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">{date} · {employeeName}</span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">{message}</span>
                              {target.kind !== 'coverage' && target.item.related_dates.some((day) => day !== date) && (
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  相關日期 {target.item.related_dates.filter((day) => day !== date).join('、')}
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-1 text-xs text-primary">定位 <ArrowRight className="h-3.5 w-3.5" /></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
