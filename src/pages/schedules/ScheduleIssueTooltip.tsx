import type { ReactElement } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { ScheduleIssue } from '@/lib/scheduleCompliance'

const MAX_VISIBLE = 3

/** 班次卡滑鼠移上去（或鍵盤聚焦）時，直接顯示這一格的違規／提醒；沒有問題就原樣回傳 */
export function ScheduleIssueTooltip({ issues, children }: { issues: ScheduleIssue[]; children: ReactElement }) {
  if (issues.length === 0) return children
  const hardCount = issues.filter((issue) => issue.severity === 'hard').length
  const visible = [...issues]
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'hard' ? -1 : 1))
    .slice(0, MAX_VISIBLE)
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" align="start" className="space-y-1.5">
        <p className={cn('font-semibold', hardCount ? 'text-red-300 dark:text-red-600' : 'text-amber-300 dark:text-amber-600')}>
          {hardCount ? `班次檢查：違規 ${hardCount}` : '班次檢查：提醒'}
          {issues.length - hardCount > 0 && hardCount > 0 ? `、提醒 ${issues.length - hardCount}` : ''}
        </p>
        {visible.map((issue) => (
          <div key={issue.id}>
            <p className="font-medium">{issue.title}</p>
            <p className="opacity-80">{issue.message}</p>
          </div>
        ))}
        {issues.length > MAX_VISIBLE && <p className="opacity-70">還有 {issues.length - MAX_VISIBLE} 項</p>}
        <p className="opacity-70">點一下查看處理建議</p>
      </TooltipContent>
    </Tooltip>
  )
}
