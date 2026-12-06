import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ChevronLeft, ChevronRight, Loader2, Plus, RefreshCw, Settings2,
  CheckCircle, Clock, ShieldCheck, ArrowRight, AlertTriangle,
  CalendarDays, Download, FileCheck2, GitCompareArrows, MinusCircle,
  CalendarRange, PencilLine, PlusCircle, Sparkles,
  Copy, Move, Users, Search, X,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useOrganizations, useBranches } from '@/hooks/useOrganizations'
import { useEmployees } from '@/hooks/useEmployees'
import { useShiftRules, useShiftTemplates } from '@/hooks/useShifts'
import {
  useScheduleVersions,
  useCreateScheduleVersion,
  useApproveScheduleVersion,
  useUnapproveScheduleVersion,
  useSchedules,
  useCreateSchedule,
  useUpdateSchedule,
  useDeleteSchedule,
  useCheckCompliance,
  useUpdateScheduleVersion,
  useLLMGenerateSchedule,
  useRestQuota,
  useShiftPlan,
} from '@/hooks/useSchedules'
import type {
  Schedule,
  ScheduleCreateRequest,
  ScheduleStatus,
  ScheduleVersion,
  ScheduleVersionCreateRequest,
  ComplianceViolation,
  CheckComplianceResult,
  ScheduleCompareResult,
  StaffingCoverage,
  ReplacementCandidatesParams,
} from '@/types/schedule'
import { toast } from '@/hooks/use-toast'
import { scheduleVersionsApi, schedulesApi } from '@/api/endpoints/schedules'
import { employeesApi } from '@/api/endpoints/employees'
import { leavesApi } from '@/api/endpoints/leaves'
import { useLeaveRequests } from '@/hooks/useLeaves'
import { cn } from '@/lib/utils'
import {
  buildCrossVersionWarningMap,
  findCandidateCrossVersionOverlaps,
} from '@/lib/scheduleOverlap'
import { EmployeeMonthScheduleDialog } from './EmployeeMonthScheduleDialog'
import { WeekDatePicker } from './WeekDatePicker'
import { ShiftPlanDialog, type ShiftPlanStep } from './ShiftPlanDialog'
import { countDaysWithoutPlan, groupPlanRowsByDate, hasShiftPlan, hasShiftPlanInRange } from '@/lib/shiftPlan'
import type { EmployeeListItem } from '@/types/employee'
import type { LeaveRequest } from '@/types/leave'
import { approvedLeaveDateMap, approvedLeaveFor, workingSchedules } from '@/lib/leaveDates'
import { useComplianceSettings, useHolidayCalendar } from '@/hooks/useCompliance'
import type { LLMScheduleResult } from '@/types/ai'
import { ComplianceResultsPanel, isCoverageIssue, type ComplianceTarget } from './ComplianceResultsPanel'
import { ReplacementCandidatesDialog } from './ReplacementCandidatesDialog'
import { ScheduleIssueTooltip } from './ScheduleIssueTooltip'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  buildDailyHeadcount,
  dayOffInferenceNote,
  dayOffLabels,
  inferWeeklyDaysOff,
  matchesEmployeeQuery,
  type DayOffKind,
} from '@/lib/rosterInsights'
import {
  immediateIssueSuggestions,
  issueFromViolation,
  type IssueSeverity,
  type ScheduleIssue,
} from '@/lib/scheduleCompliance'

function fmtDate(d: Date) {
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function parseDate(s: string) {
  const [y, m, d] = s.split('-').map((x) => Number(x))
  return new Date(y, (m || 1) - 1, d || 1)
}

function startOfWeek(d: Date) {
  const day = d.getDay()
  const diff = (day === 0 ? -6 : 1 - day)
  const x = new Date(d)
  x.setDate(d.getDate() + diff)
  x.setHours(0, 0, 0, 0)
  return x
}

function addDays(d: Date, days: number) {
  const x = new Date(d)
  x.setDate(d.getDate() + days)
  return x
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0)
}

function buildVersionLabel(start: Date, end: Date) {
  if (start.getFullYear() === end.getFullYear()) {
    if (start.getMonth() === end.getMonth()) {
      return `${start.getFullYear()} ${start.getMonth() + 1}月`
    }
    return `${start.getFullYear()} ${start.getMonth() + 1}~${end.getMonth() + 1}月`
  }
  return `${start.getFullYear()}/${start.getMonth() + 1}~${end.getFullYear()}/${end.getMonth() + 1}`
}

const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']

type VersionGroup = 'unapproved' | 'approved'
type CompareFilter = 'all' | 'removed' | 'added' | 'changed'
type ScheduleIssueFilter = 'all' | IssueSeverity

function coverageAnchor(item: StaffingCoverage) {
  return `coverage-${item.date}-${item.shift_template_id ?? 'all'}-${item.source}`
}

type CompareRow = {
  key: string
  kind: Exclude<CompareFilter, 'all'>
  date: string
  before?: Schedule
  after?: Schedule
}

function scheduleCompareKey(schedule: Schedule) {
  return `${schedule.employee.id}_${schedule.schedule_date}_${schedule.shift_template.id}`
}

function comparisonKeyDate(key: string) {
  return key.split('_')[1] ?? ''
}

function formatComparisonDate(value: string) {
  if (!value) return '日期不明'
  const date = parseDate(value)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日（週${weekdayLabels[(date.getDay() + 6) % 7]}）`
}

function scheduleEmployeeName(schedule?: Schedule) {
  if (!schedule) return '員工資料未載入'
  return schedule.employee.user_name || schedule.employee.employee_id || `員工 #${schedule.employee.id}`
}

function scheduleTimeLabel(schedule?: Schedule) {
  if (!schedule) return '班別資料未載入'
  return `${schedule.shift_template.name} · ${schedule.shift_template.start_time.slice(0, 5)}–${schedule.shift_template.end_time.slice(0, 5)}`
}

function CompareScheduleRow({ row }: { row: CompareRow }) {
  const schedule = row.after ?? row.before
  const changes = row.kind === 'changed' && row.before && row.after
    ? [
      row.before.expected_hours !== row.after.expected_hours
        ? { label: '工時', before: `${Number(row.before.expected_hours)} 小時`, after: `${Number(row.after.expected_hours)} 小時` }
        : null,
      row.before.status !== row.after.status
        ? { label: '狀態', before: row.before.status_display, after: row.after.status_display }
        : null,
      row.before.notes !== row.after.notes
        ? { label: '備註', before: row.before.notes || '無', after: row.after.notes || '無' }
        : null,
    ].filter((change): change is { label: string; before: string; after: string } => Boolean(change))
    : []

  const presentation = row.kind === 'added'
    ? { label: '版本 2 新增', icon: PlusCircle, color: 'text-emerald-700', surface: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20' }
    : row.kind === 'removed'
      ? { label: '版本 2 移除', icon: MinusCircle, color: 'text-rose-700', surface: 'border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20' }
      : { label: '內容異動', icon: PencilLine, color: 'text-amber-700', surface: 'border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/20' }
  const Icon = presentation.icon

  return (
    <div className={cn('rounded-lg border p-3', presentation.surface)}>
      <div className="flex items-start gap-3">
        <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', presentation.color)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-medium">{scheduleEmployeeName(schedule)}</p>
            <Badge variant="outline" className={cn('bg-background/70', presentation.color)}>{presentation.label}</Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">{scheduleTimeLabel(schedule)}</p>

          {changes.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-current/10 pt-3">
              {changes.map((change) => (
                <div key={change.label} className="grid gap-1 text-sm sm:grid-cols-[4rem_1fr_auto_1fr] sm:items-center">
                  <span className="text-xs font-medium text-muted-foreground">{change.label}</span>
                  <span className="rounded-md bg-background/75 px-2 py-1 text-muted-foreground">{change.before}</span>
                  <ArrowRight className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
                  <span className="rounded-md bg-background px-2 py-1 font-medium">{change.after}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const shiftChipColors = [
  { bg: 'bg-sky-50',    border: 'border-sky-200',    text: 'text-sky-700',    dot: 'bg-sky-500' },
  { bg: 'bg-amber-50',  border: 'border-amber-200',  text: 'text-amber-700',  dot: 'bg-amber-500' },
  { bg: 'bg-violet-50', border: 'border-violet-200', text: 'text-violet-700', dot: 'bg-violet-500' },
  { bg: 'bg-indigo-50', border: 'border-indigo-200', text: 'text-indigo-700', dot: 'bg-indigo-500' },
  { bg: 'bg-rose-50',   border: 'border-rose-200',   text: 'text-rose-700',   dot: 'bg-rose-500' },
  { bg: 'bg-emerald-50',border: 'border-emerald-200',text: 'text-emerald-700',dot: 'bg-emerald-500' },
]

function violationCellKey(v: ComplianceViolation) {
  return `${v.employee_pk}:${v.schedule_date}:${v.shift_template_id ?? ''}`
}

function shiftIntervalMinutes(schedule: Schedule) {
  const [startHour, startMinute] = schedule.shift_template.start_time.split(':').map(Number)
  const [endHour, endMinute] = schedule.shift_template.end_time.split(':').map(Number)
  const start = startHour * 60 + startMinute
  let end = endHour * 60 + endMinute
  if (end <= start) end += 24 * 60
  return { start, end }
}

function numericRuleValue(value: Record<string, unknown>, fallback: number) {
  for (const key of ['max_hours', 'hours', 'value']) {
    const parsed = Number(value[key])
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return fallback
}

type WorkflowPhase = 'editing' | 'checking' | 'violations' | 'done'

export default function SchedulesPage() {
  const navigate = useNavigate()
  const { data: orgsData } = useOrganizations()

  const [orgId, setOrgId] = useState<string>('')
  const [branchId, setBranchId] = useState<string>('all')
  const [versionId, setVersionId] = useState<string>('none')
  const [activeVersionGroup, setActiveVersionGroup] = useState<VersionGroup>('unapproved')

  const orgIdResolved = useMemo(() => {
    const n = Number(orgId)
    return Number.isFinite(n) && n > 0 ? n : null
  }, [orgId])

  const { data: branchesData } = useBranches({
    organization: orgIdResolved ?? undefined,
  })

  const organizations = orgsData?.results ?? []
  const branches = branchesData?.results ?? []

  const { data: templatesData } = useShiftTemplates({
    organization: orgIdResolved ?? undefined,
    is_active: true,
  })
  const templates = templatesData?.results ?? []
  const { data: shiftRulesData } = useShiftRules({
    organization: orgIdResolved ?? undefined,
    is_active: true,
  })
  const maxDailyHours = useMemo(() => {
    const rule = shiftRulesData?.results.find((item) => item.rule_type === 'max_daily_hours')
    return rule ? numericRuleValue(rule.value, 8) : 8
  }, [shiftRulesData])

  // 合規 AI 排班尚未上線；前端暫時只呈現一般建立的排班版本。
  // version_type 仍保留為後端相容欄位，不在 UI 暴露雙軌概念。
  const { data: versionsData, isLoading: versionsLoading, refetch: refetchVersions } = useScheduleVersions({
    organization: orgIdResolved ?? undefined,
    version_type: 'actual',
  })
  const versions = versionsData?.results ?? []
  const visibleVersions = useMemo(
    () => versions.filter((version) => version.status !== 'archived'),
    [versions],
  )
  const unapprovedVersions = useMemo(
    () => visibleVersions.filter((version) => version.status !== 'approved'),
    [visibleVersions],
  )
  const approvedVersions = useMemo(
    () => visibleVersions.filter((version) => version.status === 'approved'),
    [visibleVersions],
  )
  const versionsInActiveGroup = activeVersionGroup === 'approved' ? approvedVersions : unapprovedVersions

  const selectedVersion = visibleVersions.find((v) => String(v.id) === versionId) ?? null
  const canEditSelectedVersion = selectedVersion?.status === 'draft'
  const effectiveBranchId = selectedVersion
    ? selectedVersion.branch ?? undefined
    : branchId === 'all' ? undefined : Number(branchId)
  const { data: employeesData, isLoading: employeesLoading } = useEmployees({
    is_active: true,
    organization: orgIdResolved ?? undefined,
    branch: effectiveBranchId,
  }, {
    enabled: !!orgIdResolved,
    allPages: true,
  })
  const employees = employeesData?.results ?? []
  const complianceSettingsQuery = useComplianceSettings(!!selectedVersion)
  const weeklyClosedDays = useMemo(
    () => new Set(complianceSettingsQuery.data?.weekly_closed_days ?? []),
    [complianceSettingsQuery.data?.weekly_closed_days],
  )

  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeek(new Date()))
  const [versionNavigationDate, setVersionNavigationDate] = useState<string | null>(null)
  const [monthScheduleOpen, setMonthScheduleOpen] = useState(false)
  const [monthScheduleEmployee, setMonthScheduleEmployee] = useState<EmployeeListItem | null>(null)
  const [monthDialogOrigin, setMonthDialogOrigin] = useState({ x: 0, y: 0 })

  useEffect(() => {
    if (!orgId && organizations.length === 1) {
      setOrgId(String(organizations[0].id))
    }
  }, [orgId, organizations])

  useEffect(() => {
    if (versionsLoading) return
    if (selectedVersion) {
      setActiveVersionGroup(selectedVersion.status === 'approved' ? 'approved' : 'unapproved')
      return
    }
    const firstAvailable = unapprovedVersions[0] ?? approvedVersions[0]
    setActiveVersionGroup(unapprovedVersions.length > 0 ? 'unapproved' : 'approved')
    setVersionId(firstAvailable ? String(firstAvailable.id) : 'none')
  }, [approvedVersions, selectedVersion, unapprovedVersions, versionsLoading])

  useEffect(() => {
    if (!selectedVersion) return
    const requestedDate = versionNavigationDate ? parseDate(versionNavigationDate) : null
    const initialDate = requestedDate ?? parseDate(selectedVersion.period_start)
    setWeekStart(startOfWeek(initialDate))
    setVersionNavigationDate(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVersion?.id])

  useEffect(() => {
    if (!selectedVersion) return
    setBranchId(selectedVersion.branch === null ? 'all' : String(selectedVersion.branch))
  }, [selectedVersion?.id, selectedVersion?.branch])

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])
  const dateFrom = fmtDate(weekDays[0])
  const dateTo = fmtDate(weekDays[6])
  const holidayCalendarQuery = useHolidayCalendar(dateFrom, dateTo, !!selectedVersion)
  const holidayByDate = useMemo(
    () => new Map((holidayCalendarQuery.data?.holidays ?? []).map((holiday) => [holiday.date, holiday])),
    [holidayCalendarQuery.data?.holidays],
  )

  const approvedLeavesQuery = useLeaveRequests(
    { status: 'approved', date_from: dateFrom, date_to: dateTo },
    { enabled: !!selectedVersion, allPages: true },
  )
  const approvedLeaves = approvedLeavesQuery.data?.results ?? []
  const leaveDateMap = useMemo(() => approvedLeaveDateMap(approvedLeaves), [approvedLeaves])

  const {
    data: schedulesData,
    isLoading: schedulesLoading,
    refetch: refetchSchedules,
  } = useSchedules({
    version: selectedVersion?.id,
    date_from: selectedVersion ? dateFrom : undefined,
    date_to: selectedVersion ? dateTo : undefined,
  })

  const schedules = schedulesData?.results ?? []
  const timelineVersions = useMemo(() => {
    if (!selectedVersion) return []
    return versions.filter((version) => (
      version.organization === selectedVersion.organization
      && version.version_type === selectedVersion.version_type
      && version.status !== 'archived'
    ))
  }, [selectedVersion, versions])
  const adjacentVersions = useMemo(
    () => timelineVersions.filter((version) => version.id !== selectedVersion?.id),
    [selectedVersion?.id, timelineVersions],
  )
  const adjacentScheduleQueries = useQueries({
    queries: adjacentVersions.map((version) => ({
      queryKey: ['schedules', 'timeline', version.id, dateFrom, dateTo],
      queryFn: () => schedulesApi.listAll({
        version: version.id,
        date_from: dateFrom,
        date_to: dateTo,
      }),
    })),
  })
  const adjacentSchedules = useMemo(
    () => adjacentScheduleQueries.flatMap((query) => query.data?.results ?? []),
    [adjacentScheduleQueries],
  )
  const validationSchedules = useMemo(
    () => [...schedules, ...adjacentSchedules],
    [adjacentSchedules, schedules],
  )
  const versionResolutionByDate = useMemo(() => {
    const map = new Map<string, { version: ScheduleVersion | null; conflicts: ScheduleVersion[] }>()
    for (const day of weekDays) {
      map.set(fmtDate(day), { version: selectedVersion, conflicts: [] })
    }
    return map
  }, [selectedVersion, weekDays])
  const openEmployeeMonthSchedule = (employee: EmployeeListItem, trigger: HTMLButtonElement) => {
    const rect = trigger.getBoundingClientRect()
    setMonthDialogOrigin({
      x: rect.left + rect.width / 2 - window.innerWidth / 2,
      y: rect.top + rect.height / 2 - window.innerHeight / 2,
    })
    setMonthScheduleEmployee(employee)
    setMonthScheduleOpen(true)
  }

  const scheduleByEmployeeDate = useMemo(() => {
    const map = new Map<string, Schedule[]>()
    for (const s of schedules) {
      const key = `${s.employee.id}:${s.schedule_date}`
      const values = map.get(key) ?? []
      values.push(s)
      map.set(key, values)
    }
    for (const values of map.values()) {
      values.sort((a, b) => a.shift_template.start_time.localeCompare(b.shift_template.start_time))
    }
    return map
  }, [schedules])

  const crossVersionWarningMap = useMemo(
    () => buildCrossVersionWarningMap(validationSchedules),
    [validationSchedules],
  )

  const immediateWarningMap = useMemo(() => {
    const map = new Map<number, string[]>()
    const add = (schedule: Schedule, message: string) => {
      const messages = map.get(schedule.id) ?? []
      if (!messages.includes(message)) messages.push(message)
      map.set(schedule.id, messages)
    }
    const schedulesByVersionEmployeeDate = new Map<string, Schedule[]>()
    for (const schedule of workingSchedules(schedules)) {
      const key = `${schedule.schedule_version}:${schedule.employee.id}:${schedule.schedule_date}`
      schedulesByVersionEmployeeDate.set(key, [
        ...(schedulesByVersionEmployeeDate.get(key) ?? []),
        schedule,
      ])
    }
    for (const allDaySchedules of schedulesByVersionEmployeeDate.values()) {
      const daySchedules = workingSchedules(allDaySchedules)
      const totalHours = daySchedules.reduce(
        (total, schedule) => total + Number(schedule.expected_hours || schedule.shift_template.duration_hours || 0),
        0,
      )
      if (totalHours > maxDailyHours) {
        daySchedules.forEach((schedule) => add(
          schedule,
          `單日工時 ${Math.round(totalHours * 10) / 10} 小時，超過 ${maxDailyHours} 小時`,
        ))
      }
      daySchedules.forEach((schedule, index) => {
        const current = shiftIntervalMinutes(schedule)
        daySchedules.slice(index + 1).forEach((nextSchedule) => {
          const next = shiftIntervalMinutes(nextSchedule)
          if (current.start < next.end && next.start < current.end) {
            add(schedule, `與 ${nextSchedule.shift_template.name} 時間重疊`)
            add(nextSchedule, `與 ${schedule.shift_template.name} 時間重疊`)
          }
        })
      })
    }
    return map
  }, [maxDailyHours, schedules])

  const createVersion = useCreateScheduleVersion()
  const approveVersion = useApproveScheduleVersion()
  const unapproveVersion = useUnapproveScheduleVersion()
  const createSchedule = useCreateSchedule()
  const updateSchedule = useUpdateSchedule()
  const deleteSchedule = useDeleteSchedule()
  const checkCompliance = useCheckCompliance()
  const updateVersion = useUpdateScheduleVersion()
  const llmGenerate = useLLMGenerateSchedule()

  // ===== 每日班別計畫（2026-10-31）：這張班表每天開哪些班、各需幾人 =====
  const shiftPlanQuery = useShiftPlan(selectedVersion?.id)
  const shiftPlan = shiftPlanQuery.data
  const shiftPlanActive = hasShiftPlan(shiftPlan)
  const shiftPlanRowsByDate = useMemo(() => groupPlanRowsByDate(shiftPlan?.rows ?? []), [shiftPlan?.rows])
  const daysWithoutShiftPlan = countDaysWithoutPlan(shiftPlan)
  const [shiftPlanDialog, setShiftPlanDialog] = useState<{ version: ScheduleVersion; step: ShiftPlanStep } | null>(null)
  const defaultShiftPlanPeriod = useMemo(() => {
    const monthStart = startOfMonth(weekStart)
    return { start: fmtDate(monthStart), end: fmtDate(endOfMonth(monthStart)) }
  }, [weekStart])
  const openShiftPlanDialog = (step: ShiftPlanStep, version: ScheduleVersion | null = selectedVersion) => {
    if (!version) return
    setShiftPlanDialog({ version, step })
  }
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [showLLMScheduleDialog, setShowLLMScheduleDialog] = useState(false)
  const [llmPeriodStart, setLlmPeriodStart] = useState('')
  const [llmPeriodEnd, setLlmPeriodEnd] = useState('')
  const [allowMultipleShiftsPerDay, setAllowMultipleShiftsPerDay] = useState(false)
  const [llmResult, setLlmResult] = useState<LLMScheduleResult | null>(null)
  const orderedLlmWarnings = useMemo(() => {
    const warnings = [...(llmResult?.warnings ?? [])]
    const rank = (warning: string) => {
      if (/範圍|排除|其他分店|不在.*分店/.test(warning)) return 0
      if (/0\s*班|零班|未排到|沒有排到/.test(warning)) return 1
      if (/最低人力|min_staff|人力不足/.test(warning)) return 2
      return 3
    }
    return warnings.sort((a, b) => rank(a) - rank(b))
  }, [llmResult])
  const llmStaffingGapCount = useMemo(
    () => (llmResult?.warnings ?? []).filter((warning) =>
      /只排到\s*\d+\/\d+\s*人/.test(warning),
    ).length,
    [llmResult],
  )

  // ===== 拖曳狀態 =====
  type DragSource = {
    id: number
    employeeId: number
    date: string
    shiftTemplateId: number
    status: ScheduleStatus
    notes: string
    expectedHours: number
  }
  const [dragSource, setDragSource] = useState<DragSource | null>(null)
  const [dragOver, setDragOver] = useState<{ employeeId: number; date: string } | null>(null)
  const [dragMode, setDragMode] = useState<'move' | 'copy'>('move')
  const [showUnapproveDialog, setShowUnapproveDialog] = useState(false)
  const [unapproveReason, setUnapproveReason] = useState('')
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{
    employeeName: string
    date: string
    leaves: LeaveRequest[]
    run: () => Promise<void>
  } | null>(null)

  const runWithLeaveWarning = async (
    employeeId: number,
    date: string,
    run: () => Promise<void>,
  ) => {
    const matchedLeaves = approvedLeaveFor(leaveDateMap, employeeId, date)
    if (matchedLeaves.length === 0) {
      await run()
      return
    }
    const employee = employees.find((item) => item.id === employeeId)
    setPendingLeaveAction({
      employeeName: employee?.user_name || employee?.employee_id || `員工 #${employeeId}`,
      date,
      leaves: matchedLeaves,
      run,
    })
  }

  // ===== 工作流狀態 =====
  const [phase, setPhase] = useState<WorkflowPhase>('editing')
  const [complianceResult, setComplianceResult] = useState<CheckComplianceResult | null>(null)
  const [showCompliancePanel, setShowCompliancePanel] = useState(false)
  const [complianceRun, setComplianceRun] = useState(0)
  const [locatedIssue, setLocatedIssue] = useState<ComplianceTarget | null>(null)
  const [pendingIssue, setPendingIssue] = useState<ComplianceTarget | null>(null)
  const complianceButtonRef = useRef<HTMLButtonElement>(null)
  const scheduleScrollerRef = useRef<HTMLDivElement>(null)
  const drawerOpener = useRef<HTMLButtonElement | null>(null)
  const closingForLocation = useRef(false)
  const [scheduleIssueFilter, setScheduleIssueFilter] = useState<ScheduleIssueFilter>('all')
  // 換班推薦人選：換人帶 schedule；人力不足補人帶 date + shift_template
  const [replacementTarget, setReplacementTarget] = useState<ReplacementCandidatesParams | null>(null)
  const [replacementOpenCount, setReplacementOpenCount] = useState(0)
  const openReplacement = (params: ReplacementCandidatesParams) => {
    setReplacementTarget(params)
    setReplacementOpenCount((count) => count + 1)
  }
  const openCoverageReplacement = (item: StaffingCoverage) => {
    if (item.shift_template_id == null) return
    setShowCompliancePanel(false)
    openReplacement({ date: item.date, shift_template: item.shift_template_id })
  }

  const violationMap = useMemo(() => {
    const map = new Map<string, ComplianceViolation[]>()
    if (!complianceResult) return map
    for (const v of complianceResult.violations) {
      const key = violationCellKey(v)
      map.set(key, [...(map.get(key) ?? []), v])
    }
    return map
  }, [complianceResult])

  const coverageByDate = useMemo(() => {
    const map = new Map<string, NonNullable<CheckComplianceResult['coverage']>>()
    for (const item of complianceResult?.coverage ?? []) {
      map.set(item.date, [...(map.get(item.date) ?? []), item])
    }
    return map
  }, [complianceResult])
  const weeklyCoverageIssues = weekDays.reduce((count, day) => (
    count + (coverageByDate.get(fmtDate(day)) ?? []).filter(isCoverageIssue).length
  ), 0)

  const llmRangeDays = llmPeriodStart && llmPeriodEnd
    ? Math.round((parseDate(llmPeriodEnd).getTime() - parseDate(llmPeriodStart).getTime()) / 86400000) + 1
    : 0
  const llmRangeError = !llmPeriodStart || !llmPeriodEnd
    ? '請選擇開始與結束日期'
    : llmRangeDays < 1
      ? '結束日期不可早於開始日期'
      : llmRangeDays > 62
        ? '單次 AI 排班最多 62 天'
        : null
  const restQuotaQuery = useRestQuota(
    llmPeriodStart && llmPeriodEnd && selectedVersion
      ? {
        period_start: llmPeriodStart,
        period_end: llmPeriodEnd,
        organization_id: selectedVersion.organization,
        branch_id: selectedVersion.branch ?? undefined,
      }
      : undefined,
    showLLMScheduleDialog && !llmRangeError,
  )

  const employeeDisplayName = (employeeId: number) => {
    const employee = employees.find((item) => item.id === employeeId)
    return employee?.user_name || employee?.employee_id || `員工 #${employeeId}`
  }

  const holidayPreferenceLabel = (value: unknown) => {
    if (value === 'forbid') return '不可排'
    if (value === 'prefer') return '偏好排假日班'
    if (value === 'avoid') return '不優先'
    return '可排'
  }

  const holidayAssignmentBlocked = (employeeId: number, date: string) => {
    const holiday = holidayByDate.get(date)
    const employee = employees.find((item) => item.id === employeeId)
    if (!holiday || employee?.scheduling_prefs?.holiday_work !== 'forbid') return false
    toast({
      title: '不可指派國定假日班',
      description: `${employeeDisplayName(employeeId)} 設定不可排國定假日（${holiday.name}）。`,
      variant: 'destructive',
    })
    return true
  }

  const complianceMessage = (violation: ComplianceViolation) => {
    const employee = employees.find((item) => item.id === violation.employee_pk)
    if (violation.rule === 'weekly_rest_days') {
      return employee?.scheduling_prefs?.rest_day_work_ok
        ? '休息日出勤（員工已同意），需加班費'
        : '休息日出勤（員工未同意），需取得同意並給加班費'
    }
    if (violation.rule === 'holiday_work_refused') {
      return `${String(violation.detail.holiday_name ?? '國定假日')}：員工設定不可排國定假日`
    }
    if (violation.rule === 'holiday_scheduling') {
      return `國定假日出勤（該員工：${holidayPreferenceLabel(violation.detail.holiday_work)}）— 工資應加倍／補休`
    }
    return violation.rule_label
  }

  // ===== 班表搜尋／每日人數／例假休息日推算 =====
  const [employeeQuery, setEmployeeQuery] = useState('')
  const visibleEmployees = useMemo(() => employees.filter((employee) => matchesEmployeeQuery({
    employee_id: employee.employee_id,
    position: employee.position,
    names: [employee.user_name, `${employee.user.first_name} ${employee.user.last_name}`, employee.user.username],
  }, employeeQuery)), [employeeQuery, employees])

  const weekDates = useMemo(() => weekDays.map(fmtDate), [weekDays])
  const dailyHeadcount = useMemo(() => buildDailyHeadcount({
    dates: weekDates,
    schedules,
    planRowsByDate: shiftPlanRowsByDate,
    shiftOrder: new Map(templates.map((template) => [template.id, template.start_time])),
  }), [schedules, shiftPlanRowsByDate, templates, weekDates])

  const daysOffByEmployee = useMemo(() => {
    const map = new Map<number, Map<string, DayOffKind>>()
    if (!selectedVersion) return map
    const inPeriod = weekDates.filter((date) => (
      (!selectedVersion.period_start || date >= selectedVersion.period_start)
      && (!selectedVersion.period_end || date <= selectedVersion.period_end)
    ))
    const holidayDates = new Set(inPeriod.filter((date) => holidayByDate.has(date)))
    for (const employee of employees) {
      const workedDates = new Set<string>()
      const leaveDates = new Set<string>()
      for (const date of inPeriod) {
        const cell = scheduleByEmployeeDate.get(`${employee.id}:${date}`) ?? []
        if (cell.some((schedule) => schedule.status !== 'cancelled' && schedule.status !== 'leave')) workedDates.add(date)
        if (cell.some((schedule) => schedule.status === 'leave') || approvedLeaveFor(leaveDateMap, employee.id, date).length > 0) {
          leaveDates.add(date)
        }
      }
      map.set(employee.id, inferWeeklyDaysOff({ dates: inPeriod, workedDates, leaveDates, holidayDates }))
    }
    return map
  }, [employees, holidayByDate, leaveDateMap, scheduleByEmployeeDate, selectedVersion, weekDates])

  const scheduleIssuesById = useMemo(() => {
    const map = new Map<number, ScheduleIssue[]>()
    const softRuleTypes = complianceResult?.soft_rule_types ?? []
    for (const schedule of schedules) {
      if (schedule.status === 'leave') continue
      const issues: ScheduleIssue[] = []
      const cellKey = `${schedule.employee.id}:${schedule.schedule_date}:${schedule.shift_template.id}`
      const cellViolations = violationMap.get(cellKey) ?? []
      for (const violation of cellViolations) {
        issues.push(issueFromViolation(violation, softRuleTypes, complianceMessage(violation)))
      }
      for (const [index, warning] of (immediateWarningMap.get(schedule.id) ?? []).entries()) {
        const isOverlap = warning.includes('重疊')
        const isDuplicateDailyHours = !isOverlap && cellViolations.some((violation) => (
          violation.rule === 'max_daily_hours' || violation.rule === 'max_daily_total_hours'
        ))
        if (isDuplicateDailyHours) continue
        issues.push({
          id: `immediate:${schedule.id}:${index}`,
          severity: 'hard',
          title: isOverlap ? '同日班次時間重疊' : '單日工時超限',
          message: warning,
          suggestion: isOverlap ? immediateIssueSuggestions.overlap : immediateIssueSuggestions.dailyHours,
          relatedDates: [],
        })
      }
      for (const other of crossVersionWarningMap.get(schedule.id) ?? []) {
        const version = timelineVersions.find((item) => item.id === other.schedule_version)
        issues.push({
          id: `cross-version:${schedule.id}:${other.id}`,
          severity: 'soft',
          title: '跨版本重疊',
          message: `與 ${version?.version_label ?? `版本 #${other.schedule_version}`} 的 ${other.shift_template.name} 重疊`,
          suggestion: immediateIssueSuggestions.crossVersion,
          relatedDates: other.schedule_date === schedule.schedule_date ? [] : [other.schedule_date],
        })
      }
      const leaves = approvedLeaveFor(leaveDateMap, schedule.employee.id, schedule.schedule_date)
      if (leaves.length > 0) {
        issues.push({
          id: `leave:${schedule.id}`,
          severity: 'soft',
          title: '請假日排班',
          message: `${leaves.map((leave) => leave.leave_type_display).join('、')}已核准，仍排有班次`,
          suggestion: immediateIssueSuggestions.leave,
          relatedDates: [],
        })
      }
      const plannedShiftIds = new Set((shiftPlanRowsByDate.get(schedule.schedule_date) ?? []).map((row) => row.shift_template))
      if (shiftPlanActive && !plannedShiftIds.has(schedule.shift_template.id)) {
        issues.push({
          id: `unplanned:${schedule.id}`,
          severity: 'soft',
          title: '未開班',
          message: '這天的每日班別沒有開這個班。',
          suggestion: immediateIssueSuggestions.unplanned,
          relatedDates: [],
        })
      }
      if (issues.length > 0) map.set(schedule.id, issues)
    }
    return map
  }, [
    complianceResult?.soft_rule_types,
    crossVersionWarningMap,
    employees,
    immediateWarningMap,
    leaveDateMap,
    schedules,
    shiftPlanActive,
    shiftPlanRowsByDate,
    timelineVersions,
    violationMap,
  ])

  const weekIssueCounts = useMemo(() => {
    let hard = 0
    let soft = 0
    for (const schedule of schedules) {
      const issues = scheduleIssuesById.get(schedule.id) ?? []
      if (issues.some((issue) => issue.severity === 'hard')) hard += 1
      if (issues.some((issue) => issue.severity === 'soft')) soft += 1
    }
    return { hard, soft }
  }, [scheduleIssuesById, schedules])

  const setLLMPeriod = (start: Date, end: Date) => {
    setLlmPeriodStart(fmtDate(start))
    setLlmPeriodEnd(fmtDate(end))
  }

  const openLLMScheduleDialog = async () => {
    if (!selectedVersion) return
    // 沒有每日班別計畫時後端會回 400 shift_plan_required，先在前端擋下並導去設定
    const { data: latestPlan } = await shiftPlanQuery.refetch()
    if (latestPlan && !hasShiftPlan(latestPlan)) {
      toast({
        title: '請先設定每日班別',
        description: '這張班表還沒有設定每天開哪些班、各需幾人，AI 無法排班。',
        variant: 'destructive',
      })
      openShiftPlanDialog('template')
      return
    }
    setLlmPeriodStart(dateFrom)
    setLlmPeriodEnd(dateTo)
    setAllowMultipleShiftsPerDay(false)
    setShowLLMScheduleDialog(true)
  }

  const runLLMSchedule = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedVersion) return
    if (llmRangeError) return
    if (shiftPlan && !hasShiftPlanInRange(shiftPlan, llmPeriodStart, llmPeriodEnd)) {
      toast({
        title: '所選期間沒有每日班別',
        description: `${llmPeriodStart} ~ ${llmPeriodEnd} 每天都未開班，請調整日期區間或先設定每日班別。`,
        variant: 'destructive',
      })
      return
    }
    try {
      const result = await llmGenerate.mutateAsync({
        schedule_version: selectedVersion.id,
        period_start: llmPeriodStart,
        period_end: llmPeriodEnd,
        consume_token: true,
        allow_multiple_shifts_per_day: allowMultipleShiftsPerDay,
      })
      setShowLLMScheduleDialog(false)
      setWeekStart(startOfWeek(parseDate(llmPeriodStart)))
      setLlmResult(result)
      await refetchSchedules()
    } catch {
      // Error toast is handled by the mutation.
    }
  }

  const openRenameVersion = () => {
    if (!selectedVersion) return
    setRenameValue(selectedVersion.version_label)
    setShowRenameDialog(true)
  }

  const submitRenameVersion = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedVersion || !renameValue.trim()) return
    await updateVersion.mutateAsync({
      id: selectedVersion.id,
      data: { version_label: renameValue.trim() },
    })
    setShowRenameDialog(false)
  }

  const resetWorkflow = () => {
    setPhase('editing')
    setComplianceResult(null)
    setShowCompliancePanel(false)
    setLocatedIssue(null)
    setPendingIssue(null)
    setScheduleIssueFilter('all')
  }

  useEffect(() => {
    resetWorkflow()
  }, [selectedVersion?.id])

  // ===== 合規檢查 =====
  const handleCheckCompliance = async () => {
    if (!selectedVersion) return
    setPhase('checking')
    try {
      const result = await checkCompliance.mutateAsync({ versionId: selectedVersion.id })
      setComplianceResult(result)
      setComplianceRun((run) => run + 1)
      setLocatedIssue(null)
      drawerOpener.current = complianceButtonRef.current
      closingForLocation.current = false
      setShowCompliancePanel(true)

      const hards = result.violations.filter((v) => v.severity === 'hard')
      if (hards.length === 0) {
        toast({ title: '合規通過', description: `合規檢查完成。軟性提醒 ${result.violations.length} 筆。` })
        setPhase('done')
      } else {
        setPhase('violations')
      }
    } catch {
      setPhase('editing')
    }
  }

  // 換班套用後：刷新班表；已做過合規檢查就安靜重跑一次，讓班次上的 !N 徽章更新（不自動開面板）
  const refreshAfterReplacement = async () => {
    await refetchSchedules()
    if (!selectedVersion || !complianceResult) return
    try {
      const result = await checkCompliance.mutateAsync({ versionId: selectedVersion.id })
      setComplianceResult(result)
      setComplianceRun((run) => run + 1)
      setLocatedIssue(null)
      setPhase(result.violations.some((v) => v.severity === 'hard') ? 'violations' : 'done')
    } catch {
      // 錯誤提示由 useCheckCompliance 處理
    }
  }

  // ===== 拖曳 Drop 處理 =====
  const performDrop = async (src: DragSource, targetEmployeeId: number, targetDate: string) => {
    if (!selectedVersion) return
    if (src.employeeId === targetEmployeeId && src.date === targetDate) return
    if (holidayAssignmentBlocked(targetEmployeeId, targetDate)) return

    const srcBase = {
      shift_template: src.shiftTemplateId,
      status: src.status,
      notes: src.notes,
      expected_hours: src.expectedHours,
    }

    try {
      const targetSchedules = scheduleByEmployeeDate.get(`${targetEmployeeId}:${targetDate}`) ?? []
      if (targetSchedules.some((schedule) => schedule.shift_template.id === src.shiftTemplateId)) {
        toast({
          title: '無法合併相同班別',
          description: '同一員工、日期與班別不可重複。',
          variant: 'destructive',
        })
        return
      }

      const crossVersionOverlaps = findCandidateCrossVersionOverlaps({
        scheduleId: dragMode === 'move' ? src.id : undefined,
        scheduleVersionId: selectedVersion.id,
        employeeId: targetEmployeeId,
        scheduleDate: targetDate,
        shiftTemplateId: src.shiftTemplateId,
      }, validationSchedules, templates)

      if (dragMode === 'copy') {
        const template = templates.find((item) => item.id === src.shiftTemplateId)
        await schedulesApi.create({
          schedule_version: selectedVersion.id,
          employee: targetEmployeeId,
          schedule_date: targetDate,
          shift_template: src.shiftTemplateId,
          expected_hours: Number(template?.duration_hours ?? src.expectedHours),
          status: 'assigned',
          notes: '',
        })
      } else {
        await schedulesApi.update(src.id, {
          ...srcBase,
          employee: targetEmployeeId,
          schedule_date: targetDate,
        })
      }
      if (crossVersionOverlaps.length > 0) {
        const details = crossVersionOverlaps.slice(0, 3).map((schedule) => {
          const version = timelineVersions.find((item) => item.id === schedule.schedule_version)
          return `${version?.version_label ?? `版本 #${schedule.schedule_version}`} ${schedule.shift_template.start_time.slice(0, 5)}-${schedule.shift_template.end_time.slice(0, 5)}`
        })
        toast({
          title: `${dragMode === 'copy' ? '班次已複製' : targetSchedules.length ? '班次已合併' : '班次已移動'}，發現 ${crossVersionOverlaps.length} 筆跨版本重疊`,
          description: `${targetDate}：${details.join('、')}。本次操作已保留，請留意班次右下角警示。`,
        })
      } else {
        toast({
          title: dragMode === 'copy' ? '已複製班次' : targetSchedules.length ? '班次合併成功' : '移動成功',
          description: dragMode === 'copy'
            ? '原班次已保留，目標位置已新增相同班別。'
            : targetSchedules.length
              ? '班次已加入目標日期；如有同版本重疊或超時會顯示警告。'
              : '班表已移動',
        })
      }
      resetWorkflow()
      await refetchSchedules()
    } catch {
      await refetchSchedules()
    }
  }

  const handleDrop = async (targetEmployeeId: number, targetDate: string) => {
    if (!dragSource || !selectedVersion) return
    const src = dragSource
    setDragSource(null)
    setDragOver(null)

    await runWithLeaveWarning(
      targetEmployeeId,
      targetDate,
      () => performDrop(src, targetEmployeeId, targetDate),
    )
  }

  const handleTimelineDrop = async (targetEmployeeId: number, targetDate: string) => {
    if (!canEditSelectedVersion) {
      setDragSource(null)
      setDragOver(null)
      toast({
        title: '已簽核版本不可編輯',
        description: '請先取消簽核後再調整班次。',
        variant: 'destructive',
      })
      return
    }
    await handleDrop(targetEmployeeId, targetDate)
  }

  // ===== 建立版本對話框 =====
  const [showVersionDialog, setShowVersionDialog] = useState(false)
  const [versionForm, setVersionForm] = useState({
    organization: '',
    branch: '',
    version_label: '',
  })

  const openVersionDialog = () => {
    if (!orgIdResolved) {
      toast({ title: '請先指定機構', description: '排班管理必須指定機構後才能建立版本', variant: 'destructive' })
      return
    }
    const monthStart = startOfMonth(weekStart)
    setVersionForm({
      organization: String(orgIdResolved),
      branch: '',
      version_label: buildVersionLabel(monthStart, endOfMonth(monthStart)),
    })
    setShowVersionDialog(true)
  }

  const openCreateVersion = openVersionDialog

  const submitCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!versionForm.organization) {
      toast({ title: '請先選擇機構', variant: 'destructive' })
      return
    }
    if (!versionForm.version_label.trim()) {
      toast({ title: '請輸入版本標籤', variant: 'destructive' })
      return
    }
    const payload: ScheduleVersionCreateRequest = {
      organization: Number(versionForm.organization),
      branch: versionForm.branch ? Number(versionForm.branch) : null,
      version_label: versionForm.version_label.trim(),
      version_type: 'actual',
    }

    const created = await createVersion.mutateAsync(payload)
    setShowVersionDialog(false)
    // 先等版本列表含有新版本再選取，避免自動選版 effect 在列表刷新前跳回第一個版本
    await refetchVersions()
    setVersionId(String(created.id))
    // 新班表直接進入每日班別設定：選期間 → 星期範本 → 逐日微調
    openShiftPlanDialog('period', created)
  }

  // ===== 排班 CRUD 對話框 =====
  const [showScheduleDialog, setShowScheduleDialog] = useState(false)
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null)
  const [scheduleForm, setScheduleForm] = useState({
    employee: '',
    schedule_date: '',
    shift_template: '',
    status: 'assigned' as ScheduleStatus,
    notes: '',
  })

  const openCreateScheduleAt = (employeeId: number, d: Date) => {
    if (!selectedVersion) return
    if (!canEditSelectedVersion) {
      toast({
        title: '已簽核版本為唯讀',
        description: '請先取消簽核，才能新增或修改班次。',
        variant: 'destructive',
      })
      return
    }
    setEditingSchedule(null)
    setScheduleForm({
      employee: String(employeeId),
      schedule_date: fmtDate(d),
      shift_template: '',
      status: 'assigned',
      notes: '',
    })
    setShowScheduleDialog(true)
  }

  const openEditSchedule = (s: Schedule) => {
    const version = versions.find((item) => item.id === s.schedule_version)
    if (version?.status !== 'draft') {
      toast({
        title: '已簽核版本為唯讀',
        description: '請先取消簽核，才能新增或修改班次。',
        variant: 'destructive',
      })
      return
    }
    setEditingSchedule(s)
    setScheduleForm({
      employee: String(s.employee.id),
      schedule_date: s.schedule_date,
      shift_template: String(s.shift_template.id),
      status: s.status,
      notes: s.notes || '',
    })
    setShowScheduleDialog(true)
  }

  const submitSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedVersion) return
    if (!scheduleForm.employee || !scheduleForm.schedule_date || !scheduleForm.shift_template) {
      toast({ title: '資料不完整', description: '請選擇員工、日期與班別', variant: 'destructive' })
      return
    }
    if (scheduleForm.status !== 'leave' && holidayAssignmentBlocked(Number(scheduleForm.employee), scheduleForm.schedule_date)) return
    const tpl = templates.find((t) => String(t.id) === scheduleForm.shift_template)
    const payloadBase: ScheduleCreateRequest = {
      schedule_version: selectedVersion.id,
      employee: Number(scheduleForm.employee),
      shift_template: Number(scheduleForm.shift_template),
      schedule_date: scheduleForm.schedule_date,
      status: scheduleForm.status,
      notes: scheduleForm.notes?.trim() || '',
      expected_hours: tpl ? Number(tpl.duration_hours) : 0,
    }
    const crossVersionOverlaps = findCandidateCrossVersionOverlaps({
      scheduleId: editingSchedule?.id,
      scheduleVersionId: selectedVersion.id,
      employeeId: Number(scheduleForm.employee),
      scheduleDate: scheduleForm.schedule_date,
      shiftTemplateId: Number(scheduleForm.shift_template),
    }, validationSchedules, templates)

    const save = async () => {
      if (editingSchedule) {
        await updateSchedule.mutateAsync({ id: editingSchedule.id, data: payloadBase })
      } else {
        await createSchedule.mutateAsync(payloadBase)
      }
      setShowScheduleDialog(false)
      resetWorkflow()
      if (crossVersionOverlaps.length > 0) {
        const details = crossVersionOverlaps.slice(0, 3).map((schedule) => {
          const version = timelineVersions.find((item) => item.id === schedule.schedule_version)
          return `${version?.version_label ?? `版本 #${schedule.schedule_version}`} ${schedule.shift_template.start_time.slice(0, 5)}-${schedule.shift_template.end_time.slice(0, 5)}`
        })
        toast({
          title: `已儲存，發現 ${crossVersionOverlaps.length} 筆跨版本重疊`,
          description: `${scheduleForm.schedule_date}：${details.join('、')}。簽核不會被阻擋，請於簽核總表裁決。`,
        })
      }
    }

    if (payloadBase.status === 'leave') {
      await save()
      return
    }
    await runWithLeaveWarning(Number(scheduleForm.employee), scheduleForm.schedule_date, save)
  }

  // ===== 版本比較 =====
  const [showCompareDialog, setShowCompareDialog] = useState(false)
  const [compareVersion2Id, setCompareVersion2Id] = useState<string>('none')
  const [compareLoading, setCompareLoading] = useState(false)
  const [compareResult, setCompareResult] = useState<ScheduleCompareResult | null>(null)
  const [compareSchedules, setCompareSchedules] = useState<{ version1: Schedule[]; version2: Schedule[] }>({
    version1: [],
    version2: [],
  })
  const [compareFilter, setCompareFilter] = useState<CompareFilter>('all')

  const compareRows = useMemo<CompareRow[]>(() => {
    if (!compareResult) return []
    const version1ByKey = new Map(compareSchedules.version1.map((schedule) => [scheduleCompareKey(schedule), schedule]))
    const version2ByKey = new Map(compareSchedules.version2.map((schedule) => [scheduleCompareKey(schedule), schedule]))
    const rows: CompareRow[] = [
      ...compareResult.only_in_version1.map((key) => ({
        key,
        kind: 'removed' as const,
        date: version1ByKey.get(key)?.schedule_date ?? comparisonKeyDate(key),
        before: version1ByKey.get(key),
      })),
      ...compareResult.only_in_version2.map((key) => ({
        key,
        kind: 'added' as const,
        date: version2ByKey.get(key)?.schedule_date ?? comparisonKeyDate(key),
        after: version2ByKey.get(key),
      })),
      ...compareResult.differences.map((difference) => ({
        key: difference.key,
        kind: 'changed' as const,
        date: difference.version2.schedule_date || difference.version1.schedule_date,
        before: difference.version1,
        after: difference.version2,
      })),
    ]
    return rows.sort((left, right) => (
      left.date.localeCompare(right.date)
      || scheduleEmployeeName(left.after ?? left.before).localeCompare(scheduleEmployeeName(right.after ?? right.before), 'zh-TW')
    ))
  }, [compareResult, compareSchedules])

  const groupedCompareRows = useMemo(() => {
    const rows = compareFilter === 'all'
      ? compareRows
      : compareRows.filter((row) => row.kind === compareFilter)
    const groups = new Map<string, CompareRow[]>()
    rows.forEach((row) => groups.set(row.date, [...(groups.get(row.date) ?? []), row]))
    return Array.from(groups.entries())
  }, [compareFilter, compareRows])

  const openCompare = () => {
    if (!selectedVersion) return
    setCompareVersion2Id('none')
    setCompareResult(null)
    setCompareSchedules({ version1: [], version2: [] })
    setCompareFilter('all')
    setShowCompareDialog(true)
  }

  const runCompare = async () => {
    if (!selectedVersion || compareVersion2Id === 'none') return
    try {
      setCompareLoading(true)
      const version2Id = Number(compareVersion2Id)
      const [result, version1Schedules, version2Schedules] = await Promise.all([
        scheduleVersionsApi.compare(selectedVersion.id, version2Id),
        schedulesApi.listAll({ version: selectedVersion.id }),
        schedulesApi.listAll({ version: version2Id }),
      ])
      setCompareResult(result)
      setCompareSchedules({ version1: version1Schedules.results, version2: version2Schedules.results })
      setCompareFilter('all')
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '無法比較版本差異'
      toast({ title: '比較失敗', description: msg, variant: 'destructive' })
    } finally {
      setCompareLoading(false)
    }
  }

  // ===== 匯出 Excel =====
  const [showExportDialog, setShowExportDialog] = useState(false)
  const [exportDateFrom, setExportDateFrom] = useState('')
  const [exportDateTo, setExportDateTo] = useState('')
  const [exportLoading, setExportLoading] = useState(false)

  const openExport = () => {
    if (!selectedVersion) return
    const viewedMonth = weekDays[3]
    setExportDateFrom(fmtDate(startOfMonth(viewedMonth)))
    setExportDateTo(fmtDate(endOfMonth(viewedMonth)))
    setShowExportDialog(true)
  }

  const runExport = async () => {
    if (!selectedVersion) return
    if (!exportDateFrom || !exportDateTo || exportDateFrom > exportDateTo) {
      toast({ title: '匯出失敗', description: '請確認起訖日期正確', variant: 'destructive' })
      return
    }
    try {
      setExportLoading(true)
      const [scheduleResponse, employeeResponse, leaveResponse] = await Promise.all([
        schedulesApi.listAll({
          version: selectedVersion.id,
          date_from: exportDateFrom,
          date_to: exportDateTo,
        }),
        employeesApi.listAll({
          is_active: true,
          organization: selectedVersion.organization,
          branch: selectedVersion.branch ?? undefined,
        }),
        leavesApi.listAll({
          status: 'approved',
          date_from: exportDateFrom,
          date_to: exportDateTo,
        }),
      ])

      const versionLabel = selectedVersion.version_label
      const { createScheduleWorkbook } = await import('@/lib/scheduleExcelExport')
      const buffer = await createScheduleWorkbook({
        schedules: scheduleResponse.results,
        leaves: leaveResponse.results,
        employees: employeeResponse?.results,
        dateFrom: exportDateFrom,
        dateTo: exportDateTo,
        versionLabel,
        layout: 'integrated',
      })
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${selectedVersion.version_label}_整合班表_${exportDateFrom}_${exportDateTo}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setShowExportDialog(false)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '無法匯出班表'
      toast({ title: '匯出失敗', description: msg, variant: 'destructive' })
    } finally {
      setExportLoading(false)
    }
  }

  // ===== 週導航 =====
  const prevWeek = () => {
    setWeekStart(addDays(weekStart, -7))
  }
  const nextWeek = () => {
    setWeekStart(addDays(weekStart, 7))
  }

  const isBusy = schedulesLoading
    || employeesLoading
    || versionsLoading

  const navigateToIssue = (target: ComplianceTarget) => {
    const date = target.kind === 'coverage' ? target.item.date : target.item.schedule_date
    // 搜尋可能把要定位的員工藏起來，定位前先清掉
    setEmployeeQuery('')
    closingForLocation.current = true
    setShowCompliancePanel(false)
    setWeekStart(startOfWeek(parseDate(date)))
    setScheduleIssueFilter(target.kind === 'coverage' ? 'all' : target.kind)
    setLocatedIssue(target)
    setPendingIssue(target)
  }

  useEffect(() => {
    if (!pendingIssue || isBusy || showCompliancePanel) return
    const frame = requestAnimationFrame(() => {
      let anchor: HTMLElement | null
      if (pendingIssue.kind === 'coverage') {
        anchor = document.getElementById(coverageAnchor(pendingIssue.item))
          ?? document.getElementById(`schedule-date-${pendingIssue.item.date}`)
      } else {
        const { schedule_date: date, employee_pk: employee, shift_template_id: shift } = pendingIssue.item
        anchor = document.getElementById(`schedule-shift-${employee}-${date}-${shift}`)
          ?? document.getElementById(`schedule-cell-${employee}-${date}`)
          ?? document.getElementById(`schedule-date-${date}`)
      }
      anchor?.focus({ preventScroll: true })
      anchor?.scrollIntoView({ block: 'center', inline: 'center' })
      const scroller = scheduleScrollerRef.current
      const stickyColumn = scroller?.querySelector('thead th:first-child')
      if (anchor && scroller && stickyColumn) {
        const targetLeft = anchor.getBoundingClientRect().left
        const visibleLeft = stickyColumn.getBoundingClientRect().right + 6
        // Keep the selected shift label clear of the frozen employee column.
        if (targetLeft < visibleLeft) scroller.scrollLeft -= visibleLeft - targetLeft
      }
      setPendingIssue(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [pendingIssue, isBusy, showCompliancePanel, dateFrom])

  return (
    <div className="space-y-6">
      {/* ===== 頁面標題 ===== */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">排班管理</h1>
          <p className="text-muted-foreground mt-1">建立、檢查與簽核排班版本</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { refetchVersions(); refetchSchedules(); resetWorkflow() }} disabled={isBusy}>
            <RefreshCw className="h-4 w-4 mr-2" />
            重新整理
          </Button>
          <Button onClick={openCreateVersion}>
            <Plus className="h-4 w-4 mr-2" />
            新增排班版本
          </Button>
        </div>
      </div>

      {/* ===== 篩選與版本 ===== */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-muted-foreground" />
            篩選與版本
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 lg:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="flex h-7 items-center">機構（必選）</Label>
            <Select
              value={orgId}
              onValueChange={(v) => {
                setOrgId(v)
                setBranchId('all')
                setVersionId('none')
                setActiveVersionGroup('unapproved')
              }}
              disabled={organizations.length === 0}
            >
              <SelectTrigger><SelectValue placeholder="選擇機構" /></SelectTrigger>
              <SelectContent>
                {organizations.length === 0 ? (
                  <SelectItem value="__empty__" disabled>沒有可用機構</SelectItem>
                ) : (
                  organizations.map((o) => <SelectItem key={o.id} value={String(o.id)}>{o.name}</SelectItem>)
                )}
              </SelectContent>
            </Select>
            {!orgIdResolved && <p className="text-xs text-destructive mt-1">請先指定機構</p>}
          </div>
          <div className="space-y-1.5">
            <Label className="flex h-7 items-center">{selectedVersion?.branch ? '版本分店' : '分店'}</Label>
            <Select
              value={branchId}
              onValueChange={setBranchId}
              disabled={!!selectedVersion}
            >
              <SelectTrigger><SelectValue placeholder="選擇分店" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部分店</SelectItem>
                {branches.map((b) => <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="schedule-version-select" className="sr-only">排班版本</Label>
            <Tabs
              value={activeVersionGroup}
              onValueChange={(value) => {
                const nextGroup = value as VersionGroup
                const nextVersions = nextGroup === 'approved' ? approvedVersions : unapprovedVersions
                setActiveVersionGroup(nextGroup)
                setVersionId(nextVersions[0] ? String(nextVersions[0].id) : 'none')
                resetWorkflow()
              }}
            >
              <TabsList className="grid h-7 w-full grid-cols-2 p-0.5">
                <TabsTrigger value="unapproved" disabled={unapprovedVersions.length === 0} className="h-6 justify-center px-2 py-0 text-xs">
                  未簽核
                  <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{unapprovedVersions.length}</span>
                </TabsTrigger>
                <TabsTrigger value="approved" disabled={approvedVersions.length === 0} className="h-6 justify-center px-2 py-0 text-xs">
                  已簽核
                  <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{approvedVersions.length}</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <Select value={versionId} onValueChange={(v) => { setVersionId(v); resetWorkflow() }} disabled={!orgIdResolved}>
              <SelectTrigger id="schedule-version-select"><SelectValue placeholder="選擇排班版本" /></SelectTrigger>
              <SelectContent>
                {versionsInActiveGroup.length === 0 ? (
                  <SelectItem value="none" disabled>
                    {activeVersionGroup === 'approved' ? '尚無已簽核版本' : '尚無未簽核版本'}
                  </SelectItem>
                ) : (
                  versionsInActiveGroup.map((v) => (
                    <SelectItem key={v.id} value={String(v.id)}>
                      {v.version_label}（{v.status_display}）
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {selectedVersion && (
              <p className="text-xs text-muted-foreground mt-1">
                {selectedVersion.schedule_count > 0
                  ? `資料涵蓋：${selectedVersion.period_start} ~ ${selectedVersion.period_end}，共 ${selectedVersion.schedule_count} 筆`
                  : '尚無班次；系統將依排班自動更新資料涵蓋範圍'}
                {selectedVersion.derived_from ? ` · 派生自 #${selectedVersion.derived_from}` : ''}
              </p>
            )}
          </div>
        </CardContent>
        {selectedVersion?.branch !== null && selectedVersion?.branch !== undefined && (
          <CardContent className="pt-0">
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
              此版本僅排「{selectedVersion.branch_name ?? '指定分店'}」，其他分店員工不會出現在班表。
            </div>
          </CardContent>
        )}
        {canEditSelectedVersion && shiftPlan && (!shiftPlanActive || daysWithoutShiftPlan > 0) && (
          <CardContent className="pt-0">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <span>
                {!shiftPlanActive
                  ? '這張班表尚未設定每日班別（每天開哪些班、各需幾人），AI 無法排班。'
                  : `有 ${daysWithoutShiftPlan} 天尚未設定班別，AI 不會排這些天。`}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-amber-300 bg-white/60 text-amber-800 hover:bg-white"
                onClick={() => openShiftPlanDialog(shiftPlanActive ? 'calendar' : 'period')}
              >
                設定每日班別
              </Button>
            </div>
          </CardContent>
        )}
        <CardContent className="pt-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {/* 合規檢查按鈕 */}
            <Button
              ref={complianceButtonRef}
              variant="outline"
              size="sm"
              onClick={handleCheckCompliance}
              disabled={!selectedVersion || checkCompliance.isPending || phase === 'checking'}
            >
              {checkCompliance.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ShieldCheck className="h-4 w-4 mr-2" />}
              合規檢查
            </Button>
            <Button
              size="sm"
              onClick={openLLMScheduleDialog}
              disabled={!canEditSelectedVersion || llmGenerate.isPending}
              title={selectedVersion && !canEditSelectedVersion ? '只有草稿版本可以執行 AI 排班' : undefined}
            >
              {llmGenerate.isPending
                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                : <Sparkles className="mr-2 h-4 w-4" />}
              {llmGenerate.isPending ? 'AI 排班中…' : 'AI 排班'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openShiftPlanDialog(shiftPlanActive || !canEditSelectedVersion ? 'calendar' : 'period')}
              disabled={!selectedVersion}
            >
              <CalendarRange className="mr-2 h-4 w-4" />
              每日班別
            </Button>
            {/* 簽核／取消簽核共用同一按鈕位置 */}
            <Button
              variant="outline"
              size="sm"
              className={cn(
                selectedVersion?.status === 'approved'
                  && 'border-destructive/40 text-destructive hover:bg-destructive/5',
              )}
              onClick={async () => {
                if (!selectedVersion) return
                if (selectedVersion.status === 'approved') {
                  setUnapproveReason('')
                  setShowUnapproveDialog(true)
                  return
                }
                await approveVersion.mutateAsync(selectedVersion.id)
              }}
              disabled={
                !selectedVersion
                || !['draft', 'approved'].includes(selectedVersion.status)
                || approveVersion.isPending
                || unapproveVersion.isPending
              }
            >
              {(approveVersion.isPending || unapproveVersion.isPending)
                ? <Loader2 className="h-4 w-4 animate-spin mr-2" />
                : null}
              {selectedVersion?.status === 'approved' ? '取消簽核' : '簽核'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const params = new URLSearchParams()
                if (orgIdResolved) params.set('organization', String(orgIdResolved))
                if (branchId !== 'all') params.set('branch', branchId)
                navigate(`/schedules/approved?${params.toString()}`)
              }}
            >
              <FileCheck2 className="mr-2 h-4 w-4" />
              簽核總表
            </Button>
            {/* Compare */}
            <Button variant="outline" size="sm" onClick={openCompare} disabled={!selectedVersion}>
              Compare 差異
            </Button>
            {/* 匯出 */}
            <Button variant="outline" size="sm" onClick={openExport} disabled={!selectedVersion}>
              <Download className="h-4 w-4 mr-2" />
              匯出整合班表
            </Button>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              {selectedVersion && (
                <Badge variant="secondary">{selectedVersion.status_display}</Badge>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={openRenameVersion}
                disabled={!selectedVersion || updateVersion.isPending}
              >
                <PencilLine className="mr-2 h-4 w-4" />版本改名
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ===== 合規結果面板 ===== */}
      {complianceResult && (
        <ComplianceResultsPanel
          key={complianceRun}
          result={complianceResult}
          open={showCompliancePanel}
          weekFrom={dateFrom}
          weekTo={dateTo}
          messageForViolation={complianceMessage}
          onClose={() => setShowCompliancePanel(false)}
          onNavigate={navigateToIssue}
          onFindReplacement={openCoverageReplacement}
          onRecheck={() => { void handleCheckCompliance() }}
          isRechecking={checkCompliance.isPending}
          versionLabel={selectedVersion?.version_label}
          shiftNameFor={(id) => (id == null ? '全日' : templates.find((item) => item.id === id)?.name ?? '')}
          onRestoreFocus={() => {
            if (!closingForLocation.current) drawerOpener.current?.focus({ preventScroll: true })
            closingForLocation.current = false
          }}
        />
      )}
      <ReplacementCandidatesDialog
        key={`replacement-${replacementOpenCount}`}
        open={!!replacementTarget}
        versionId={selectedVersion?.id}
        params={replacementTarget}
        onOpenChange={(value) => { if (!value) setReplacementTarget(null) }}
        onApplied={() => { void refreshAfterReplacement() }}
      />
      {locatedIssue && (
        <Button size="sm" className="fixed bottom-4 right-4 z-40 shadow-lg"
          onClick={(event) => {
            drawerOpener.current = event.currentTarget
            setShowCompliancePanel(true)
          }}>
          返回問題清單
        </Button>
      )}

      {/* ===== 週排班表 Grid ===== */}
      <Card>
        <CardHeader className="px-3 py-3 sm:px-4">
          <div className="space-y-2 lg:grid lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:items-center lg:gap-x-2 lg:space-y-0">
            <div className="flex items-center justify-between gap-2 lg:contents">
              <CardTitle className="whitespace-nowrap lg:col-start-1 lg:row-start-1">週排班表</CardTitle>
              <div className="flex items-center justify-end gap-1 lg:col-start-3 lg:row-start-1 sm:gap-2">
                <Button variant="outline" size="sm" onClick={prevWeek} aria-label="上一週">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <WeekDatePicker weekStart={weekStart} onSelectDate={(date) => setWeekStart(startOfWeek(date))} />
                <Button variant="outline" size="sm" onClick={nextWeek} aria-label="下一週">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 lg:contents">
              {weekIssueCounts.hard + weekIssueCounts.soft > 0 ? (
                <div className="flex min-w-0 flex-wrap gap-1 rounded-lg bg-muted p-1 lg:col-start-2 lg:row-start-1" aria-label="班次問題篩選">
                  {([
                    ['all', '全部班次', weekIssueCounts.hard + weekIssueCounts.soft],
                    ['hard', '僅看違規', weekIssueCounts.hard],
                    ['soft', '僅看提醒', weekIssueCounts.soft],
                  ] as const).map(([value, label, count]) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={scheduleIssueFilter === value ? 'default' : 'ghost'}
                      className="h-7 px-2 text-xs"
                      onClick={() => setScheduleIssueFilter(value)}
                    >
                      <span className="hidden sm:inline">{label}{value === 'all' ? '' : ` ${count}`}</span>
                      <span className="sm:hidden">
                        {value === 'all' ? '全部' : value === 'hard' ? '違規' : '提醒'}{value === 'all' ? '' : ` ${count}`}
                      </span>
                    </Button>
                  ))}
                </div>
              ) : <span className="hidden lg:col-start-2 lg:row-start-1 lg:block" />}
              {canEditSelectedVersion && (
                <div className="flex shrink-0 rounded-lg border bg-background p-1 lg:col-start-4 lg:row-start-1" aria-label="拖曳模式">
                  {([
                    ['move', '移動', Move],
                    ['copy', '複製', Copy],
                  ] as const).map(([value, label, Icon]) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={dragMode === value ? 'secondary' : 'ghost'}
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setDragMode(value)
                        toast({
                          title: value === 'copy' ? '已切換為複製模式' : '已切換為移動模式',
                          description: value === 'copy'
                            ? '拖曳班次會在新位置多排一班，原本的班次保留。'
                            : '拖曳班次會把它搬到新位置。',
                        })
                      }}
                    >
                      <Icon className="mr-1 h-3.5 w-3.5" />{label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {selectedVersion && employees.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={employeeQuery}
                  onChange={(event) => setEmployeeQuery(event.target.value)}
                  placeholder="搜尋員工姓名、編號或職位"
                  aria-label="搜尋班表員工"
                  className="h-8 pl-8 pr-8 text-sm"
                />
                {employeeQuery && (
                  <button type="button" aria-label="清除搜尋"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                    onClick={() => setEmployeeQuery('')}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {employeeQuery && (
                <span className="text-xs text-muted-foreground">顯示 {visibleEmployees.length} / {employees.length} 位員工</span>
              )}
            </div>
          )}
          {complianceResult && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-1.5 text-xs text-muted-foreground">
              <span>本週班表</span>
              <span>違規班次 {weekIssueCounts.hard}</span>
              <span>提醒班次 {weekIssueCounts.soft}</span>
              <span>人力異常 {weeklyCoverageIssues}</span>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-primary"
                onClick={(event) => {
                  drawerOpener.current = event.currentTarget
                  setShowCompliancePanel(true)
                }}>
                查看問題
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="px-3 pb-3 sm:px-4 sm:pb-4">
          {!orgIdResolved ? (
            <div className="py-16 text-center text-muted-foreground">請先指定機構</div>
          ) : !selectedVersion ? (
            <div className="py-16 text-center text-muted-foreground">請先選擇或建立排班版本</div>
          ) : isBusy ? (
            <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
          ) : employees.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">沒有可排班的在職員工</div>
          ) : (
            <>
            <p className="mb-2 text-xs text-muted-foreground md:hidden">
              ↔ 左右滑動查看完整一週；員工欄固定在左側。手機請點選格子指派班次。
            </p>
            <div ref={scheduleScrollerRef} className="overflow-auto rounded-lg border">
              <TooltipProvider delayDuration={200}>
              <table className="min-w-[980px] w-full text-sm">
                <thead className="sticky top-0 bg-background/95 backdrop-blur border-b">
                  <tr>
                    <th className="sticky left-0 z-30 w-56 bg-background p-3 text-left">員工</th>
                    {weekDays.map((d, idx) => {
                      const date = fmtDate(d)
                      const isClosedDay = weeklyClosedDays.has((d.getDay() + 6) % 7)
                      const holiday = holidayByDate.get(date)
                      const coverage = (coverageByDate.get(date) ?? []).filter(isCoverageIssue)
                      const plannedShifts = shiftPlanRowsByDate.get(date) ?? []
                      const isUnplannedDay = shiftPlanActive && plannedShifts.length === 0
                      return (
                      <th key={idx} id={`schedule-date-${date}`} tabIndex={-1} className={cn(
                        'min-w-36 p-3 text-left align-top',
                        isUnplannedDay && 'bg-muted/60 text-muted-foreground',
                        isClosedDay && 'bg-slate-100/80 dark:bg-slate-900/50',
                        holiday?.kind === 'holiday' && 'bg-amber-50/80 dark:bg-amber-950/20',
                        holiday?.kind === 'makeup' && 'bg-sky-50/80 dark:bg-sky-950/20',
                      )}>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">週{weekdayLabels[idx]}</span>
                          <span className="text-xs text-muted-foreground">{date.slice(5)}</span>
                        </div>
                        {isClosedDay && <span className="mt-1 block text-[10px] font-medium text-slate-500">機構公休日</span>}
                        {holiday && <span className={cn('mt-1 block text-[10px] font-medium', holiday.kind === 'holiday' ? 'text-amber-700' : 'text-sky-700')}>{holiday.name}{holiday.kind === 'makeup' ? '（補假日）' : ''}</span>}
                        {isUnplannedDay && <span className="mt-1 block text-[10px] font-medium">未開班</span>}
                        {coverage.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {coverage.map((item) => (
                              <div key={coverageAnchor(item)} id={coverageAnchor(item)} tabIndex={-1} className={cn(
                                'rounded border px-1.5 py-1 text-[10px] font-medium leading-tight',
                                item.status === 'under' && 'border-rose-200 bg-rose-50 text-rose-700',
                                item.status === 'over' && item.source !== 'unplanned' && 'border-amber-200 bg-amber-50 text-amber-700',
                                item.source === 'unplanned' && 'border-orange-300 bg-orange-50 text-orange-700',
                                locatedIssue?.kind === 'coverage' && coverageAnchor(locatedIssue.item) === coverageAnchor(item)
                                  && 'ring-2 ring-inset ring-primary',
                                item.status === 'under' && item.shift_template_id != null && 'cursor-pointer hover:bg-rose-100',
                              )} title={item.source === 'unplanned'
                                ? '這天的計畫沒有開這個班，是要改計畫還是移走這個人？'
                                : `已排 ${item.assigned}／最少 ${item.required_min}${item.required_max === null ? '' : `／最多 ${item.required_max}`}${item.status === 'under' && item.shift_template_id != null ? '。點一下找人補班' : ''}`}
                              {...(item.status === 'under' && item.shift_template_id != null ? {
                                role: 'button',
                                'aria-label': `${item.shift_name ?? ''} 人力不足，找人補班`,
                                onClick: () => openCoverageReplacement(item),
                                onKeyDown: (event: React.KeyboardEvent) => {
                                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCoverageReplacement(item) }
                                },
                              } : {})}>
                                {item.source === 'unplanned'
                                  ? `${item.shift_name || '全日'} 未開班（已排 ${item.assigned} 人）`
                                  : `${item.shift_name || '全日'} ${item.assigned}/${item.required_min}${item.status === 'under' ? ' 人力不足' : item.status === 'over' ? ' 超過上限' : ' 已達標'}`}
                              </div>
                            ))}
                          </div>
                        )}
                      </th>
                    )})}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b bg-muted/30" aria-label="每日排班人數">
                    <td className="sticky left-0 z-20 bg-muted p-3 align-top">
                      <div className="text-sm font-medium">當日人數</div>
                      <div className="text-[11px] text-muted-foreground">{shiftPlanActive ? '已排／需求' : '已排人數'}</div>
                    </td>
                    {weekDates.map((date) => {
                      const headcount = dailyHeadcount.get(date)
                      return (
                        <td key={date} className="p-1.5 align-top" data-testid={`headcount-${date}`}>
                          <div className={cn(
                            'text-sm font-semibold',
                            headcount?.status === 'under' && 'text-rose-700',
                            headcount?.status === 'over' && 'text-amber-700',
                          )}>
                            {headcount?.people ?? 0} 人
                          </div>
                          <div className="mt-0.5 space-y-0.5">
                            {(headcount?.shifts ?? []).map((item) => {
                              const under = item.required != null && item.assigned < item.required
                              const over = item.max != null && item.assigned > item.max
                              return (
                                <div key={item.shiftTemplateId} className={cn(
                                  'text-[11px] leading-tight text-muted-foreground',
                                  under && 'font-medium text-rose-700',
                                  over && 'font-medium text-amber-700',
                                )} title={under ? '人力不足' : over ? `超過上限 ${item.max}` : undefined}>
                                  {item.name} {item.assigned}{item.required != null ? `/${item.required}` : ''}
                                </div>
                              )
                            })}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                  {visibleEmployees.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                        找不到符合「{employeeQuery}」的員工
                      </td>
                    </tr>
                  )}
                  {visibleEmployees.map((e) => (
                    <tr key={e.id} className="border-b last:border-b-0 hover:bg-muted/20">
                      <td className="sticky left-0 z-20 bg-background p-3 pr-10 align-top">
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold shrink-0">
                            {(e.user_name || e.user.first_name || e.user.username).slice(0, 1)}
                          </div>
                          <div>
                            <div className="font-medium text-sm">{e.user_name || `${e.user.first_name} ${e.user.last_name}`.trim() || e.user.username}</div>
                            <div className="text-[11px] text-muted-foreground">{e.employee_id} · {e.position}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 transition hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          onClick={(event) => openEmployeeMonthSchedule(e, event.currentTarget)}
                          title={`查看${e.user_name || e.user.first_name || e.user.username}的月班表`}
                          aria-label={`查看${e.user_name || e.user.first_name || e.user.username}的月班表`}
                        >
                          <CalendarDays className="h-4 w-4" />
                        </button>
                      </td>
                      {weekDays.map((d, dayIndex) => {
                        const date = fmtDate(d)
                        const isClosedDay = weeklyClosedDays.has((d.getDay() + 6) % 7)
                        const key = `${e.id}:${date}`
                        const cellSchedules = scheduleByEmployeeDate.get(key) ?? []
                        const cellLeaves = approvedLeaveFor(leaveDateMap, e.id, date)
                        const dayOff = daysOffByEmployee.get(e.id)?.get(date)
                        const needsLeaveOverlay = cellLeaves.length > 0
                          && !cellSchedules.some((schedule) => schedule.status === 'leave')
                        const isDragTarget = dragOver?.employeeId === e.id && dragOver?.date === date
                        const resolution = versionResolutionByDate.get(date)
                        const ownerVersion = resolution?.version ?? null
                        const hasConflict = (resolution?.conflicts.length ?? 0) > 1
                        const isSelectedOwner = ownerVersion?.id === selectedVersion?.id
                        const previousOwner = dayIndex > 0
                          ? versionResolutionByDate.get(fmtDate(weekDays[dayIndex - 1]))?.version
                          : null
                        const isVersionBoundary = dayIndex > 0 && ownerVersion?.id !== previousOwner?.id
                        const plannedShiftIds = new Set((shiftPlanRowsByDate.get(date) ?? []).map((row) => row.shift_template))
                        const isUnplannedDay = shiftPlanActive && plannedShiftIds.size === 0
                        const focusedViolation = locatedIssue && locatedIssue.kind !== 'coverage'
                          && locatedIssue.item.employee_pk === e.id && locatedIssue.item.schedule_date === date
                          ? locatedIssue.item : null
                        const focusedShift = focusedViolation?.shift_template_id
                        const hasFocusedShift = focusedShift != null
                          && cellSchedules.some((schedule) => schedule.shift_template.id === focusedShift)

                        return (
                          <td
                            key={date}
                            id={`schedule-cell-${e.id}-${date}`}
                            tabIndex={-1}
                            className={cn(
                              'p-1.5 align-top transition-colors',
                              !ownerVersion && 'bg-muted/35',
                              ownerVersion && !isSelectedOwner && 'bg-blue-50/20',
                              isVersionBoundary && 'border-l-2 border-l-primary/50',
                              hasConflict && 'bg-destructive/5',
                              isClosedDay && 'bg-slate-100/70 dark:bg-slate-900/40',
                              isUnplannedDay && 'bg-muted/40',
                              isDragTarget && 'bg-primary/10 outline outline-2 outline-primary/40 rounded-md',
                              focusedViolation && !hasFocusedShift && 'ring-2 ring-inset ring-primary',
                            )}
                            onDragOver={(ev) => {
                              ev.preventDefault()
                              ev.dataTransfer.dropEffect = dragMode === 'copy' ? 'copy' : 'move'
                              setDragOver({ employeeId: e.id, date })
                            }}
                            onDragLeave={(ev) => {
                              if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setDragOver(null)
                            }}
                            onDrop={(ev) => {
                              ev.preventDefault()
                              handleTimelineDrop(e.id, date)
                            }}
                          >
                            {(cellSchedules.length > 0 || needsLeaveOverlay) ? (
                              <div className="space-y-1">
                                {cellSchedules.map((schedule) => {
                                  const isLeave = schedule.status === 'leave'
                                  const templateIndex = templates.findIndex((t) => t.id === schedule.shift_template.id)
                                  const chip = shiftChipColors[(templateIndex >= 0 ? templateIndex : 0) % shiftChipColors.length]
                                  const issues = scheduleIssuesById.get(schedule.id) ?? []
                                  const hardIssueCount = issues.filter((issue) => issue.severity === 'hard').length
                                  const softIssueCount = issues.filter((issue) => issue.severity === 'soft').length
                                  const isHard = hardIssueCount > 0
                                  const isSoft = !isHard && softIssueCount > 0
                                  const isDimmed = scheduleIssueFilter !== 'all'
                                    && !issues.some((issue) => issue.severity === scheduleIssueFilter)
                                  // 拖放不擋（警告哲學），但計畫沒開的班要立即標示
                                  const isUnplannedShift = shiftPlanActive && !isLeave && !plannedShiftIds.has(schedule.shift_template.id)
                                  const title = issues.map((issue) => `${issue.title}：${issue.message}`).join('\n')
                                  return (
                                    <div
                                      key={schedule.id}
                                      draggable={canEditSelectedVersion && !isLeave}
                                      onDragStart={(event) => {
                                        if (!canEditSelectedVersion || isLeave) return
                                        event.dataTransfer.effectAllowed = dragMode === 'copy' ? 'copy' : 'move'
                                        setDragSource({
                                          id: schedule.id,
                                          employeeId: e.id,
                                          date,
                                          shiftTemplateId: schedule.shift_template.id,
                                          status: schedule.status,
                                          notes: schedule.notes || '',
                                          expectedHours: Number(schedule.expected_hours || schedule.shift_template.duration_hours || 0),
                                        })
                                      }}
                                      onDragEnd={() => { setDragSource(null); setDragOver(null) }}
                                      className={cn(
                                        canEditSelectedVersion && !isLeave ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                                        dragSource?.id === schedule.id && dragMode === 'move' && 'opacity-40',
                                        isDimmed && 'opacity-30',
                                      )}
                                    >
                                      <ScheduleIssueTooltip issues={isLeave ? [] : issues}>
                                      <button
                                        id={`schedule-shift-${e.id}-${date}-${schedule.shift_template.id}`}
                                        type="button"
                                        className={cn(
                                          'relative w-full rounded-md border px-2 py-2 text-left transition hover:shadow-sm',
                                          isLeave
                                            ? 'border-violet-300 bg-violet-100 text-violet-800 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-200'
                                            : isHard
                                            ? 'border-destructive bg-destructive/10 ring-1 ring-destructive/30'
                                            : isSoft
                                              ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-300/40'
                                              : `${chip.bg} ${chip.border}`,
                                          focusedShift === schedule.shift_template.id && 'outline outline-2 -outline-offset-2 outline-primary',
                                        )}
                                        onClick={() => openEditSchedule(schedule)}
                                        // 有問題的班次改用 ScheduleIssueTooltip；請假卡維持原生提示
                                        title={isLeave ? title || undefined : undefined}
                                      >
                                        <div className="pr-3">
                                          <div className={cn('truncate text-xs font-semibold', isLeave ? 'text-violet-800 dark:text-violet-200' : isHard ? 'text-destructive' : isSoft ? 'text-amber-700' : chip.text)}>
                                            {isLeave ? '請假' : schedule.shift_template.name}
                                          </div>
                                          <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                                            {isLeave ? `原排：${schedule.shift_template.name}` : `${schedule.shift_template.start_time.slice(0, 5)}-${schedule.shift_template.end_time.slice(0, 5)}`}
                                          </div>
                                          {isUnplannedShift && (
                                            <span className="mt-1 inline-block rounded border border-orange-300 bg-orange-50 px-1 text-[10px] font-medium text-orange-700">未開班</span>
                                          )}
                                        </div>
                                        {issues.length > 0 && !isLeave && (
                                          <span className={cn(
                                            'absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white',
                                            isHard ? 'bg-destructive' : 'bg-amber-500',
                                          )}>!{issues.length}</span>
                                        )}
                                        {dragSource?.id === schedule.id && dragMode === 'copy' && (
                                          <span className="absolute bottom-1 right-1 rounded bg-primary px-1 py-0.5 text-[9px] font-medium text-primary-foreground">
                                            ＋複製
                                          </span>
                                        )}
                                      </button>
                                      </ScheduleIssueTooltip>
                                    </div>
                                  )
                                })}
                                {needsLeaveOverlay && (
                                  <button
                                    type="button"
                                    className="w-full rounded-md border border-violet-300 bg-violet-100 px-2 py-2 text-left text-violet-800 transition hover:shadow-sm dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-200"
                                    onClick={() => {
                                      if (canEditSelectedVersion) openCreateScheduleAt(e.id, d)
                                      else navigate('/leaves')
                                    }}
                                    title={canEditSelectedVersion
                                      ? `已核准請假；點擊仍可手動排班。\n${cellLeaves.map((leave) => `${leave.leave_type_display}：${leave.start_date}～${leave.end_date}`).join('\n')}`
                                      : cellLeaves.map((leave) => `${leave.leave_type_display}：${leave.start_date}～${leave.end_date}`).join('\n')}
                                  >
                                    <div className="truncate text-xs font-semibold">請假</div>
                                    <div className="mt-0.5 truncate text-[10px] opacity-75">
                                      {cellLeaves.map((leave) => leave.leave_type_display).join('、')}
                                    </div>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                className={cn(
                                  'w-full rounded-md border border-dashed px-2 py-5 text-muted-foreground hover:bg-muted/40 hover:border-primary/40 transition text-xs',
                                  !ownerVersion && 'border-muted-foreground/25 bg-muted/20 hover:border-amber-400 hover:bg-amber-50',
                                  ownerVersion && !isSelectedOwner && 'border-blue-200 bg-blue-50/30 hover:border-blue-400 hover:bg-blue-50',
                                  hasConflict && 'border-destructive/40 bg-destructive/5 text-destructive',
                                  dayOff === 'regular' && 'border-rose-200 bg-rose-50/70 dark:bg-rose-950/20',
                                  dayOff === 'rest' && 'border-amber-200 bg-amber-50/60 dark:bg-amber-950/20',
                                  dayOff === 'holiday' && 'border-amber-300 bg-amber-50/80 dark:bg-amber-950/20',
                                  isDragTarget && 'border-primary border-solid bg-primary/5',
                                )}
                                onClick={() => {
                                  openCreateScheduleAt(e.id, d)
                                }}
                                title={dayOff === 'holiday'
                                  ? `${dayOffLabels.holiday}${holidayByDate.get(date)?.name ? `：${holidayByDate.get(date)?.name}` : ''}`
                                  : dayOff ? `${dayOffLabels[dayOff]}（推算）\n${dayOffInferenceNote}` : undefined}
                              >
                                {dayOff && !isDragTarget && (
                                  <span data-day-off={dayOff} className={cn(
                                    'mb-1 block text-[11px] font-medium',
                                    dayOff === 'regular' ? 'text-rose-700' : 'text-amber-700',
                                  )}>
                                    {dayOffLabels[dayOff]}
                                  </span>
                                )}
                                {isDragTarget
                                  ? <span className="font-medium text-primary">放置於此</span>
                                  : canEditSelectedVersion
                                    ? <>
                                      <Plus className="h-3 w-3 inline mr-0.5" />指派
                                      {holidayByDate.has(date) && e.scheduling_prefs?.holiday_work === 'prefer' && (
                                        <span className="ml-1 text-emerald-600" title="此員工偏好排假日班">★ 偏好</span>
                                      )}
                                    </>
                                    : <span>已簽核鎖定</span>
                                }
                              </button>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              </TooltipProvider>
            </div>
            </>
          )}
          {templates.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              {templates.map((t, i) => {
                const c = shiftChipColors[i % shiftChipColors.length]
                return (
                  <div key={t.id} className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${c.dot}`} />
                    {t.name}
                  </div>
                )
              })}
              <span className="mx-1">·</span>
              <div className="flex items-center gap-1.5"><CheckCircle className="h-3 w-3 text-emerald-600" />已確認</div>
              <div className="flex items-center gap-1.5"><Clock className="h-3 w-3 text-muted-foreground" />已指派</div>
              {phase === 'violations' && (
                <>
                  <div className="flex items-center gap-1.5"><AlertTriangle className="h-3 w-3 text-destructive" />硬性違規</div>
                  <div className="flex items-center gap-1.5"><AlertTriangle className="h-3 w-3 text-amber-600" />軟性提醒</div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showRenameDialog} onOpenChange={setShowRenameDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重新命名排班版本</DialogTitle>
            <DialogDescription>只更新顯示名稱，不會修改班次內容或簽核狀態。</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitRenameVersion}>
            <div className="space-y-1.5">
              <Label htmlFor="rename-version">版本名稱</Label>
              <Input id="rename-version" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} autoFocus required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowRenameDialog(false)}>取消</Button>
              <Button type="submit" disabled={updateVersion.isPending || !renameValue.trim()}>
                {updateVersion.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                儲存名稱
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showLLMScheduleDialog}
        onOpenChange={(open) => !llmGenerate.isPending && setShowLLMScheduleDialog(open)}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>AI 排班區間</DialogTitle>
            <DialogDescription>
              選擇「{selectedVersion?.version_label ?? ''}」這次要產生班表的日期範圍。
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-5" onSubmit={runLLMSchedule}>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={llmPeriodStart === dateFrom && llmPeriodEnd === dateTo ? 'default' : 'outline'}
                onClick={() => setLLMPeriod(weekStart, addDays(weekStart, 6))}
              >
                目前顯示週
              </Button>
              <Button
                type="button"
                size="sm"
                variant={
                  llmPeriodStart === fmtDate(addDays(weekStart, 7))
                    && llmPeriodEnd === fmtDate(addDays(weekStart, 13))
                    ? 'default'
                    : 'outline'
                }
                onClick={() => setLLMPeriod(addDays(weekStart, 7), addDays(weekStart, 13))}
              >
                下一週
              </Button>
              <Button
                type="button"
                size="sm"
                variant={
                  llmPeriodStart === fmtDate(startOfMonth(weekStart))
                    && llmPeriodEnd === fmtDate(endOfMonth(weekStart))
                    ? 'default'
                    : 'outline'
                }
                onClick={() => setLLMPeriod(startOfMonth(weekStart), endOfMonth(weekStart))}
              >
                顯示月份
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="llm-period-start">開始日期</Label>
                <Input
                  id="llm-period-start"
                  type="date"
                  value={llmPeriodStart}
                  max={llmPeriodEnd || undefined}
                  onChange={(event) => setLlmPeriodStart(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="llm-period-end">結束日期</Label>
                <Input
                  id="llm-period-end"
                  type="date"
                  value={llmPeriodEnd}
                  min={llmPeriodStart || undefined}
                  onChange={(event) => setLlmPeriodEnd(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className={cn(
              'rounded-lg border px-4 py-3 text-sm',
              llmRangeError
                ? 'border-destructive/30 bg-destructive/5 text-destructive'
                : 'bg-muted/40 text-muted-foreground',
            )}>
              {llmRangeError ?? `共 ${llmRangeDays} 天`}
            </div>

            {!llmRangeError && (
              <section className="rounded-lg border border-blue-200 bg-blue-50/60 p-4 text-sm dark:border-blue-900 dark:bg-blue-950/20">
                {restQuotaQuery.isLoading ? (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />試算排休配額
                  </div>
                ) : restQuotaQuery.isError ? (
                  <p className="text-destructive">無法取得排休試算，請確認期間後重試。</p>
                ) : restQuotaQuery.data ? (
                  <div className="space-y-3">
                    <div>
                      <p className="font-medium text-blue-900 dark:text-blue-100">
                        {llmPeriodStart.slice(5).replace('-', '/')} – {llmPeriodEnd.slice(5).replace('-', '/')} 共 {restQuotaQuery.data.period_days} 天
                        {' ｜ '}週休 {restQuotaQuery.data.weekly_rest_days} 天
                        {restQuotaQuery.data.holiday_days > 0 && ` ＋ 國定假日 ${restQuotaQuery.data.holiday_days} 天`}
                      </p>
                      {restQuotaQuery.data.holidays.length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {restQuotaQuery.data.holidays.map((holiday) => `${holiday.name}${holiday.kind === 'makeup' ? '（補假日）' : ''}`).join('、')}
                        </p>
                      )}
                      <p className="mt-2 font-medium">月薪制員工最多上 {restQuotaQuery.data.work_days_max} 天</p>
                    </div>
                    <details>
                      <summary className="cursor-pointer font-medium text-primary">查看每人配額</summary>
                      <div className="mt-2 overflow-x-auto rounded-md border bg-background">
                        <table className="w-full min-w-[560px] text-xs">
                          <thead className="border-b bg-muted/50 text-left">
                            <tr>
                              <th className="p-2">員工</th>
                              <th className="p-2">薪制</th>
                              <th className="p-2">最多上班</th>
                              <th className="p-2">休息日</th>
                              <th className="p-2">假日意願</th>
                            </tr>
                          </thead>
                          <tbody>
                            {restQuotaQuery.data.employees.map((employee) => (
                              <tr key={employee.employee_id} className="border-b last:border-0">
                                <td className="p-2 font-medium">{employee.name || employee.employee_code}</td>
                                <td className="p-2">{employee.pay_type === 'monthly' ? '月薪制' : '時薪制'}</td>
                                <td className="p-2">{employee.applies ? `${employee.work_days_max} 天` : '—'}</td>
                                <td className="p-2">{employee.rest_day_work_ok ? '可上第 6 天' : '不同意'}</td>
                                <td className="p-2">{holidayPreferenceLabel(employee.holiday_work)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </div>
                ) : null}
              </section>
            )}

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                checked={allowMultipleShiftsPerDay}
                onChange={(event) => setAllowMultipleShiftsPerDay(event.target.checked)}
              />
              <span>
                <span className="block font-medium">允許同一人同一天排不同崗位的班（分段班）</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">預設關閉；開啟後仍會依班次時間與排班規則驗證。</span>
              </span>
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowLLMScheduleDialog(false)}
                disabled={llmGenerate.isPending}
              >
                取消
              </Button>
              <Button type="submit" disabled={!!llmRangeError || llmGenerate.isPending}>
                {llmGenerate.isPending
                  ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  : <Sparkles className="mr-2 h-4 w-4" />}
                {llmGenerate.isPending ? 'AI 排班中…' : '開始 AI 排班'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={llmResult !== null} onOpenChange={(open) => !open && setLlmResult(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>AI 排班結果</DialogTitle>
            <DialogDescription>
              已新增 {llmResult?.created_count ?? 0} 筆班次，模型 {llmResult?.model ?? ''}。
              {llmStaffingGapCount > 0 ? ` 尚有 ${llmStaffingGapCount} 項最低人力未滿足，請查看下方提醒。` : ''}
            </DialogDescription>
          </DialogHeader>
          {orderedLlmWarnings.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-medium text-amber-700">AI 排班提醒</h3>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-900">
                {orderedLlmWarnings.map((warning, index) => (
                  <p
                    key={`${warning}-${index}`}
                    className={cn(
                      'whitespace-pre-wrap break-words rounded px-2 py-1',
                      index === 0 && (llmResult?.scope?.employees_out_of_scope.length ?? 0) > 0
                        ? 'bg-amber-100 font-medium'
                        : undefined,
                    )}
                  >
                    {warning}
                  </p>
                ))}
              </div>
            </section>
          )}
          {(llmResult?.rejected.length ?? 0) > 0 && (
            <section className="space-y-2">
              <h3 className="font-medium text-muted-foreground">略過 {llmResult?.rejected_count} 筆不合格輸出</h3>
              <p className="text-xs text-muted-foreground">以下為後端逐筆驗證原因，包含假日意願、休息日同意與例假限制時會原樣顯示。</p>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3 text-sm">
                {llmResult?.rejected.map((item, index) => (
                  <div key={index} className="rounded bg-muted/50 p-2">
                    <p className="font-medium">{item.reason}</p>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{JSON.stringify(item.row)}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
          {(llmResult?.warnings.length ?? 0) === 0 && (llmResult?.rejected.length ?? 0) === 0 && (
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">所有回傳班次均已通過驗證。</p>
          )}
          <DialogFooter>
            {(llmResult?.scope?.employees_out_of_scope.length ?? 0) > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  setLlmResult(null)
                  openVersionDialog()
                }}
              >
                建立不限分店的版本
              </Button>
            )}
            <Button onClick={() => setLlmResult(null)}>完成</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showUnapproveDialog} onOpenChange={setShowUnapproveDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>取消簽核</DialogTitle>
            <DialogDescription>
              取消後版本會回到草稿並可再次編輯；若填寫原因，系統會一併保留在稽核紀錄。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="unapprove-reason">取消原因（選填）</Label>
            <Input
              id="unapprove-reason"
              value={unapproveReason}
              onChange={(event) => setUnapproveReason(event.target.value)}
              placeholder="例如：需調整臨時請假班次"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowUnapproveDialog(false)}>
              返回
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={unapproveVersion.isPending}
              onClick={async () => {
                if (!selectedVersion) return
                await unapproveVersion.mutateAsync({ id: selectedVersion.id, reason: unapproveReason.trim() || undefined })
                setShowUnapproveDialog(false)
                setUnapproveReason('')
              }}
            >
              {unapproveVersion.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              確認取消簽核
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingLeaveAction} onOpenChange={(open) => !open && setPendingLeaveAction(null)}>
        {pendingLeaveAction && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5" />請假日排班警告
              </DialogTitle>
              <DialogDescription>
                {pendingLeaveAction.employeeName} 在 {pendingLeaveAction.date} 已有核准請假。依目前規則仍可手動排班，但請先確認。
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm dark:border-amber-800/50 dark:bg-amber-950/20">
              {pendingLeaveAction.leaves.map((leave) => (
                <div key={leave.id} className="flex items-center justify-between gap-3">
                  <span className="font-medium">{leave.leave_type_display}</span>
                  <span className="text-xs text-muted-foreground">{leave.start_date}～{leave.end_date}</span>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPendingLeaveAction(null)}>返回修改</Button>
              <Button
                className="bg-amber-600 text-white hover:bg-amber-700"
                onClick={async () => {
                  const action = pendingLeaveAction
                  setPendingLeaveAction(null)
                  await action.run()
                }}
              >
                確認仍要排班
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {monthScheduleEmployee && selectedVersion && (
        <EmployeeMonthScheduleDialog
          open={monthScheduleOpen}
          onOpenChange={setMonthScheduleOpen}
          employee={monthScheduleEmployee}
          versionId={selectedVersion.id}
          versionLabel={selectedVersion.version_label}
          initialMonth={weekDays[3]}
          origin={monthDialogOrigin}
          templates={templates}
          violations={complianceResult?.violations ?? []}
          versions={versions}
        />
      )}

      {/* ===== 每日班別 Dialog ===== */}
      {shiftPlanDialog && (
        <ShiftPlanDialog
          open
          onOpenChange={(open) => { if (!open) setShiftPlanDialog(null) }}
          version={shiftPlanDialog.version}
          shiftTemplates={templates}
          sourceVersions={versions.filter((version) => (
            version.organization === shiftPlanDialog.version.organization && version.status !== 'archived'
          ))}
          initialStep={shiftPlanDialog.step}
          defaultPeriod={defaultShiftPlanPeriod}
        />
      )}

      {/* ===== 新增版本 Dialog ===== */}
      <Dialog open={showVersionDialog} onOpenChange={setShowVersionDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新增排班版本</DialogTitle>
            <DialogDescription>
              建立新的排班版本。版本不限制起訖日期，系統會依實際班次自動維護資料涵蓋範圍。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCreateVersion} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>機構</Label>
                <Select value={versionForm.organization} onValueChange={(v) => setVersionForm((p) => ({ ...p, organization: v }))}>
                  <SelectTrigger><SelectValue placeholder="選擇機構" /></SelectTrigger>
                  <SelectContent>
                    {organizations.map((o) => <SelectItem key={o.id} value={String(o.id)}>{o.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>排班範圍</Label>
                <Select
                  value={versionForm.branch}
                  onValueChange={(v) => setVersionForm((p) => ({ ...p, branch: v === '__none__' ? '' : v }))}
                >
                  <SelectTrigger><SelectValue placeholder="不限分店（全機構）" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">不限分店（全機構）</SelectItem>
                    {branches.map((b) => <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  選擇分店後，AI 只會安排該分店員工；留空則安排全機構。
                  {branchId !== 'all' ? `目前頁面篩選：${branches.find((b) => String(b.id) === branchId)?.name ?? '指定分店'}。` : ''}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>版本標籤</Label>
              <Input
                value={versionForm.version_label}
                onChange={(e) => setVersionForm((p) => ({ ...p, version_label: e.target.value }))}
                placeholder="例：2026 夏季排班"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowVersionDialog(false)}>取消</Button>
              <Button type="submit" disabled={createVersion.isPending}>
                {createVersion.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                建立
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ===== 排班 CRUD Dialog ===== */}
      <Dialog open={showScheduleDialog} onOpenChange={setShowScheduleDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSchedule ? '編輯排班' : '新增排班'}</DialogTitle>
            <DialogDescription>
              {selectedVersion ? `版本：${selectedVersion.version_label}` : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitSchedule} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>員工</Label>
                <Select value={scheduleForm.employee} onValueChange={(v) => setScheduleForm((p) => ({ ...p, employee: v }))}>
                  <SelectTrigger><SelectValue placeholder="選擇員工" /></SelectTrigger>
                  <SelectContent>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={String(e.id)}>
                        {e.user_name || `${e.user.first_name} ${e.user.last_name}`.trim() || e.user.username}（{e.employee_id}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>日期</Label>
                <Input
                  type="date"
                  value={scheduleForm.schedule_date}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, schedule_date: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>班別</Label>
                <Select value={scheduleForm.shift_template} onValueChange={(v) => setScheduleForm((p) => ({ ...p, shift_template: v }))}>
                  <SelectTrigger><SelectValue placeholder="選擇班別" /></SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}（{t.start_time.slice(0, 5)}-{t.end_time.slice(0, 5)}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>狀態</Label>
                <Select value={scheduleForm.status} onValueChange={(v) => setScheduleForm((p) => ({ ...p, status: v as ScheduleStatus }))}>
                  <SelectTrigger><SelectValue placeholder="選擇狀態" /></SelectTrigger>
                  <SelectContent>
                    {editingSchedule?.status === 'leave' && <SelectItem value="leave">請假（由請假單同步）</SelectItem>}
                    <SelectItem value="draft">草稿</SelectItem>
                    <SelectItem value="assigned">已指派</SelectItem>
                    <SelectItem value="confirmed">已確認</SelectItem>
                    <SelectItem value="completed">已完成</SelectItem>
                    <SelectItem value="cancelled">已取消</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>備註</Label>
              <Input value={scheduleForm.notes} onChange={(e) => setScheduleForm((p) => ({ ...p, notes: e.target.value }))} placeholder="可選填" />
            </div>

            {editingSchedule && (scheduleIssuesById.get(editingSchedule.id)?.length ?? 0) > 0 && (
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">班次合規診斷</h3>
                  <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs"
                    onClick={() => {
                      setShowScheduleDialog(false)
                      openReplacement({ schedule: editingSchedule.id })
                    }}>
                    <Users className="mr-1 h-3.5 w-3.5" />找人換班
                  </Button>
                  <Badge variant="destructive" className="ml-auto">
                    違規 {(scheduleIssuesById.get(editingSchedule.id) ?? []).filter((issue) => issue.severity === 'hard').length}
                  </Badge>
                  <Badge variant="outline" className="border-amber-300 text-amber-700">
                    提醒 {(scheduleIssuesById.get(editingSchedule.id) ?? []).filter((issue) => issue.severity === 'soft').length}
                  </Badge>
                </div>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {(scheduleIssuesById.get(editingSchedule.id) ?? []).map((issue) => (
                    <div key={issue.id} className={cn(
                      'rounded-md border p-3 text-sm',
                      issue.severity === 'hard'
                        ? 'border-destructive/30 bg-destructive/5'
                        : 'border-amber-200 bg-amber-50/60 dark:bg-amber-950/20',
                    )}>
                      <p className="font-medium">{issue.title}</p>
                      <p className="mt-1 text-muted-foreground">{issue.message}</p>
                      {issue.relatedDates.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <span className="text-xs text-muted-foreground">關聯班次</span>
                          {issue.relatedDates.map((date) => {
                            const related = parseDate(date)
                            return (
                              <Button
                                key={date}
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-xs"
                                onClick={() => {
                                  setShowScheduleDialog(false)
                                  setWeekStart(startOfWeek(related))
                                  setScheduleIssueFilter(issue.severity)
                                }}
                              >
                                {related.getMonth() + 1}/{related.getDate()} 週{weekdayLabels[(related.getDay() + 6) % 7]}
                              </Button>
                            )
                          })}
                        </div>
                      )}
                      <p className="mt-2 text-xs"><span className="font-medium">建議處理方式：</span>{issue.suggestion}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter className="flex items-center justify-between sm:justify-between">
              <div className="flex gap-2">
                {/* 有合規診斷時按鈕已在診斷區塊內，這裡不重複 */}
                {editingSchedule && !(scheduleIssuesById.get(editingSchedule.id)?.length) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowScheduleDialog(false)
                      openReplacement({ schedule: editingSchedule.id })
                    }}
                  >
                    <Users className="mr-1 h-4 w-4" />找人換班
                  </Button>
                )}
                {editingSchedule && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={async () => {
                      await deleteSchedule.mutateAsync(editingSchedule.id)
                      setShowScheduleDialog(false)
                    }}
                    disabled={deleteSchedule.isPending}
                  >
                    刪除
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setShowScheduleDialog(false)}>取消</Button>
                <Button type="submit" disabled={createSchedule.isPending || updateSchedule.isPending}>
                  {(createSchedule.isPending || updateSchedule.isPending) ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  {editingSchedule ? '更新' : '建立'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ===== Compare Dialog ===== */}
      <Dialog open={showCompareDialog} onOpenChange={setShowCompareDialog}>
        <DialogContent className="max-h-[90vh] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="px-6 pb-4 pt-6">
            <DialogTitle className="flex items-center gap-2">
              <GitCompareArrows className="h-5 w-5 text-primary" />
              版本差異比較
            </DialogTitle>
            <DialogDescription>查看兩個版本有哪些班次新增、移除或內容異動。</DialogDescription>
          </DialogHeader>

          <div className="grid items-end gap-3 border-t bg-muted/20 px-6 py-4 md:grid-cols-3">
            <div className="md:col-span-2 space-y-1.5">
              <Label>
                比較對象
                {selectedVersion && <span className="ml-2 font-normal text-muted-foreground">版本 1：{selectedVersion.version_label}</span>}
              </Label>
              <Select value={compareVersion2Id} onValueChange={setCompareVersion2Id}>
                <SelectTrigger><SelectValue placeholder="選擇另一個版本" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" disabled>請選擇</SelectItem>
                  {visibleVersions
                    .filter((v) => !selectedVersion || v.id !== selectedVersion.id)
                    .map((v) => (
                      <SelectItem key={v.id} value={String(v.id)}>
                        {v.version_label}（{v.status_display}）
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={runCompare} disabled={!selectedVersion || compareLoading || compareVersion2Id === 'none'}>
              {compareLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              開始比較
            </Button>
          </div>

          {compareResult ? (
            <div className="min-h-0 space-y-4 overflow-y-auto border-t px-6 py-5">
              <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr] md:items-center">
                <div className="rounded-xl border bg-card p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">版本 1</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{compareResult.version1.version_label}</p>
                    <Badge variant="secondary">{compareResult.version1.status_display}</Badge>
                  </div>
                </div>
                <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">VS</div>
                <div className="rounded-xl border bg-card p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">版本 2</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{compareResult.version2.version_label}</p>
                    <Badge variant="secondary">{compareResult.version2.status_display}</Badge>
                  </div>
                </div>
              </div>

              <Tabs value={compareFilter} onValueChange={(value) => setCompareFilter(value as CompareFilter)}>
                <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 md:grid-cols-4">
                  <TabsTrigger value="all" className="justify-center">
                    全部 <span className="tabular-nums text-muted-foreground">{compareRows.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="removed" className="justify-center data-[state=active]:text-rose-700">
                    移除 <span className="tabular-nums">{compareResult.only_in_version1.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="added" className="justify-center data-[state=active]:text-emerald-700">
                    新增 <span className="tabular-nums">{compareResult.only_in_version2.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="changed" className="justify-center data-[state=active]:text-amber-700">
                    異動 <span className="tabular-nums">{compareResult.differences.length}</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {groupedCompareRows.length > 0 ? (
                <div className="space-y-5">
                  {groupedCompareRows.map(([date, rows]) => (
                    <section key={date} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="h-4 w-4 text-primary" />
                        <h3 className="text-sm font-semibold">{formatComparisonDate(date)}</h3>
                        <span className="text-xs text-muted-foreground">{rows.length} 項</span>
                      </div>
                      <div className="space-y-2">
                        {rows.map((row) => <CompareScheduleRow key={`${row.kind}-${row.key}`} row={row} />)}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed py-12 text-center">
                  <CheckCircle className="mx-auto h-9 w-9 text-emerald-600" />
                  <p className="mt-3 font-medium">{compareRows.length === 0 ? '兩個版本的班次完全相同' : '此分類沒有差異'}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {compareRows.length === 0 ? '沒有新增、移除或內容異動。' : '切換上方分類可查看其他差異。'}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="min-h-0 overflow-y-auto border-t px-6 py-12 text-center">
              <GitCompareArrows className="mx-auto h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 font-medium">選擇另一個版本開始比較</p>
              <p className="mt-1 text-sm text-muted-foreground">結果會整理成新增、移除與內容異動，不會顯示原始程式資料。</p>
            </div>
          )}

          <DialogFooter className="border-t px-6 py-4">
            <Button variant="outline" onClick={() => setShowCompareDialog(false)}>關閉</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== 匯出 Dialog ===== */}
      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>匯出整合班表</DialogTitle>
            <DialogDescription>
              匯出 {selectedVersion?.version_label} 指定期間的整合 Excel 班表。預設為目前瀏覽月份，仍可自行調整。
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>起始日期</Label>
              <Input
                type="date"
                value={exportDateFrom}
                onChange={(e) => setExportDateFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>結束日期</Label>
              <Input
                type="date"
                value={exportDateTo}
                onChange={(e) => setExportDateTo(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            日期為列、員工為欄；目前版本與所選日期範圍內的所有在職員工會在同一工作表中向右延伸。
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowExportDialog(false)}>取消</Button>
            <Button onClick={runExport} disabled={exportLoading}>
              {exportLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}
              匯出 Excel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
