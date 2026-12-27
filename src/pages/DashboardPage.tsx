import React, { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users, CalendarCheck, Clock, AlertTriangle, DollarSign, CalendarClock,
  Sparkles, Wand2, Brain, ChevronRight, LogIn, FileClock, CalendarX, CheckCircle2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useAuthStore } from '@/stores/authStore'
import { useEmployees } from '@/hooks/useEmployees'
import { useDashboardData } from '@/hooks/useDashboard'
import {
  buildWeekHeatmap,
  greetingFor,
  pendingDraftVersions,
  sumOvertime,
  summarizeTodayAttendance,
} from '@/lib/dashboardSummary'
import { isWorkingSchedule } from '@/lib/leaveDates'
import { cn } from '@/lib/utils'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const HEATMAP_ROW_LIMIT = 10

// 班別顏色依開始時間順序分配
const shiftPalette = [
  { bg: 'bg-sky-50 dark:bg-sky-950/40', border: 'border-sky-200 dark:border-sky-800', text: 'text-sky-700 dark:text-sky-300', dot: 'bg-sky-500' },
  { bg: 'bg-amber-50 dark:bg-amber-950/40', border: 'border-amber-200 dark:border-amber-800', text: 'text-amber-700 dark:text-amber-300', dot: 'bg-amber-500' },
  { bg: 'bg-violet-50 dark:bg-violet-950/40', border: 'border-violet-200 dark:border-violet-800', text: 'text-violet-700 dark:text-violet-300', dot: 'bg-violet-500' },
  { bg: 'bg-indigo-50 dark:bg-indigo-950/40', border: 'border-indigo-200 dark:border-indigo-800', text: 'text-indigo-700 dark:text-indigo-300', dot: 'bg-indigo-500' },
  { bg: 'bg-emerald-50 dark:bg-emerald-950/40', border: 'border-emerald-200 dark:border-emerald-800', text: 'text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500' },
  { bg: 'bg-rose-50 dark:bg-rose-950/40', border: 'border-rose-200 dark:border-rose-800', text: 'text-rose-700 dark:text-rose-300', dot: 'bg-rose-500' },
]

const currency = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 })

type Stat = {
  title: string
  value: React.ReactNode
  badge?: string
  desc: string
  icon: typeof Users
  color: string
  route: string
}

type Todo = { icon: typeof Users; color: string; title: string; desc: string; route: string }

function timeKey(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:00`
}

function listNames(names: string[], max = 3) {
  const shown = names.slice(0, max).join('、')
  return names.length > max ? `${shown} 等 ${names.length} 人` : shown
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  // 每次進頁面抓一次現在時間；儀表板資料本來就有 staleTime，不需要每分鐘重算
  const now = useMemo(() => new Date(), [])
  const data = useDashboardData(now)
  const { isSupervisor, isManager, todayKey, weekDates, weekVersions, weekSchedules } = data
  const { data: employeesData, isLoading: employeesLoading } = useEmployees({ is_active: true }, { enabled: isSupervisor })

  const displayName = user?.first_name || user?.last_name
    ? `${user?.last_name ?? ''}${user?.first_name ?? ''}`
    : user?.username ?? ''
  const todayLabel = `${todayKey}（週${weekdays[(now.getDay() + 6) % 7]}）`
  const place = [user?.organization_name, user?.branch_name].filter(Boolean).join(' · ')

  const versionSummary = weekVersions.map((v) => `${v.branch_name ? `${v.branch_name}：` : weekVersions.length > 1 ? '全機構：' : ''}${v.version_label}（${v.status_display}）`).join('、')
  const heatmap = useMemo(() => buildWeekHeatmap(weekSchedules, weekDates), [weekSchedules, weekDates])
  const shiftColorIndex = useMemo(() => new Map(heatmap.shifts.map((s, i) => [s.id, i % shiftPalette.length])), [heatmap.shifts])
  const weekShiftCount = weekSchedules.filter(isWorkingSchedule).length

  const attendance = useMemo(() => summarizeTodayAttendance({
    schedules: weekSchedules,
    attendances: data.todayAttendanceQuery.data?.results ?? [],
    todayKey,
    nowTime: timeKey(now),
  }), [weekSchedules, data.todayAttendanceQuery.data, todayKey, now])

  const drafts = pendingDraftVersions(data.versions, todayKey)
  const pendingLeaves = data.pendingLeavesQuery.data
  const anomalies = data.anomaliesQuery.data
  const overtime = sumOvertime(data.overtimeQuery.data?.results ?? [])

  const loadingValue = <span className="text-muted-foreground">—</span>
  const valueOr = (query: { isLoading: boolean; isError: boolean }, value: React.ReactNode) =>
    query.isLoading ? loadingValue : query.isError ? <span className="text-sm text-muted-foreground">無法載入</span> : value
  const attendanceLoading = data.versionsQuery.isLoading || data.weekSchedulesQuery.isLoading || data.todayAttendanceQuery.isLoading

  const stats: Stat[] = [
    {
      title: '在職員工',
      value: employeesLoading ? loadingValue : (employeesData?.count ?? 0),
      desc: '目前啟用中的員工',
      icon: Users,
      color: 'text-blue-600 bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300',
      route: '/employees',
    },
    {
      title: '本週班次',
      value: valueOr(data.versionsQuery, valueOr(data.weekSchedulesQuery, weekShiftCount)),
      badge: weekVersions.length === 1 ? weekVersions[0].version_type_display : weekVersions.length > 1 ? `${weekVersions.length} 份班表` : undefined,
      desc: versionSummary || '本週還沒有排班版本',
      icon: CalendarCheck,
      color: 'text-green-600 bg-green-100 dark:bg-green-900/40 dark:text-green-300',
      route: '/schedules',
    },
    {
      title: '今日出勤',
      value: attendanceLoading ? loadingValue : `${attendance.clockedIn}/${attendance.expected}`,
      badge: attendance.expected > 0 ? `${Math.round((attendance.clockedIn / attendance.expected) * 100)}%` : undefined,
      desc: attendance.missing.length > 0
        ? `${attendance.missing.length} 人未打卡`
        : attendance.expected > 0
          ? '已上班的人都打卡了'
          : attendance.scheduled > 0
            ? `今天 ${attendance.scheduled} 人有班，還沒到上班時間`
            : '今天沒有排班',
      icon: Clock,
      color: 'text-orange-600 bg-orange-100 dark:bg-orange-900/40 dark:text-orange-300',
      route: '/attendance',
    },
    {
      title: '待審請假',
      value: valueOr(data.pendingLeavesQuery, pendingLeaves?.count ?? 0),
      desc: pendingLeaves?.count
        ? listNames([...new Set(pendingLeaves.results.map((leave) => leave.employee_name))])
        : '沒有待審核的請假',
      icon: CalendarClock,
      color: 'text-indigo-600 bg-indigo-100 dark:bg-indigo-900/40 dark:text-indigo-300',
      route: '/leaves',
    },
    ...(isManager ? [{
      title: '本月加班費',
      value: valueOr(data.overtimeQuery, `NT$ ${currency.format(overtime.amount)}`),
      desc: `${overtime.hours} 小時 · ${data.overtimeQuery.data?.count ?? 0} 筆${overtime.uncalculated ? `（${overtime.uncalculated} 筆未算金額）` : ''}`,
      icon: DollarSign,
      color: 'text-amber-600 bg-amber-100 dark:bg-amber-900/40 dark:text-amber-300',
      route: '/overtime',
    }] : []),
    {
      title: '出勤異常',
      value: valueOr(data.anomaliesQuery, anomalies?.count ?? 0),
      badge: anomalies?.count ? '待處理' : undefined,
      desc: anomalies?.count ? '遲到、早退、未打卡等尚未處理' : '沒有未處理的異常',
      icon: AlertTriangle,
      color: 'text-rose-600 bg-rose-100 dark:bg-rose-900/40 dark:text-rose-300',
      route: '/attendance',
    },
  ]

  const todos: Todo[] = []
  if (attendance.missing.length > 0) {
    todos.push({
      icon: LogIn, color: 'text-rose-600', route: '/attendance',
      title: `今日 ${attendance.missing.length} 人未打卡`,
      desc: attendance.missing.slice(0, 3).map((m) => `${m.name} · ${m.shiftName} ${m.startTime}`).join('；'),
    })
  }
  if (!data.versionsQuery.isLoading && !data.weekSchedulesQuery.isLoading && weekShiftCount === 0 && isSupervisor) {
    todos.push({ icon: CalendarX, color: 'text-destructive', route: '/schedules', title: '本週還沒有排班', desc: '建立班表版本或用 AI 自動排班' })
  }
  if (drafts.length > 0) {
    todos.push({
      icon: FileClock, color: 'text-amber-600', route: '/schedules',
      title: `${drafts.length} 份排班草稿待簽核`,
      desc: drafts.slice(0, 2).map((v) => v.version_label).join('、'),
    })
  }
  if (pendingLeaves?.count) {
    todos.push({
      icon: CalendarClock, color: 'text-indigo-600', route: '/leaves',
      title: `${pendingLeaves.count} 筆請假待審核`,
      desc: listNames([...new Set(pendingLeaves.results.map((leave) => leave.employee_name))]),
    })
  }
  if (anomalies?.count) {
    todos.push({
      icon: AlertTriangle, color: 'text-destructive', route: '/attendance',
      title: `${anomalies.count} 筆出勤異常待處理`,
      desc: anomalies.results.slice(0, 2).map((a) => a.description || a.anomaly_type_display).join('；'),
    })
  }

  const visibleRows = heatmap.rows.slice(0, HEATMAP_ROW_LIMIT)
  const hiddenRows = heatmap.rows.length - visibleRows.length

  return (
    <div className="space-y-6">
      {/* Welcome banner */}
      <div className="rounded-2xl border bg-gradient-to-br from-primary/10 via-background to-indigo-100/40 dark:to-indigo-900/20 p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            {isSupervisor && drafts.length > 0 && (
              <button
                type="button"
                onClick={() => navigate('/schedules')}
                className="inline-flex items-center gap-2 rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-medium mb-2 hover:bg-primary/20"
              >
                <Sparkles className="h-3 w-3" /> 有 {drafts.length} 份排班草稿等您確認
              </button>
            )}
            <h1 className="text-3xl font-bold tracking-tight">
              {displayName ? `${greetingFor(now.getHours())}，${displayName}` : '歡迎回來'}
            </h1>
            <p className="text-muted-foreground mt-1" data-testid="dashboard-subtitle">
              {[todayLabel, place, isSupervisor && todos.length > 0 ? `有 ${todos.length} 項待辦` : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          {isSupervisor && (
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" onClick={() => navigate('/ai')}>
                <Brain className="h-4 w-4 mr-2" />AI 法規助手
              </Button>
              <Button onClick={() => navigate('/schedules')}>
                <Wand2 className="h-4 w-4 mr-2" />AI 自動排班
              </Button>
            </div>
          )}
        </div>
      </div>

      {!isSupervisor ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[
            { title: '出勤打卡', desc: '查看自己的打卡紀錄', route: '/attendance', icon: Clock },
            { title: '請假', desc: '申請請假、查看假別餘額', route: '/leaves', icon: CalendarClock },
          ].map((item) => (
            <Card key={item.title} className="card-hover cursor-pointer" onClick={() => navigate(item.route)}>
              <CardContent className="p-5 flex items-center gap-3">
                <item.icon className="h-5 w-5 text-primary" />
                <div className="flex-1">
                  <div className="font-medium">{item.title}</div>
                  <div className="text-xs text-muted-foreground">{item.desc}</div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <>
          {/* KPI Stats */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="dashboard-stats">
            {stats.map((s) => (
              <Card key={s.title} className="card-hover cursor-pointer" onClick={() => navigate(s.route)}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{s.title}</span>
                    <span className={cn('rounded-full p-1.5', s.color)}>
                      <s.icon className="h-4 w-4" />
                    </span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-2xl font-bold">{s.value}</span>
                    {s.badge && <Badge variant="outline" className="text-[10px]">{s.badge}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 truncate" title={s.desc}>{s.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Heatmap + Todo */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle>本週排班</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    {weekDates[0]} ～ {weekDates[6]}
                    {versionSummary ? ` · ${versionSummary}` : ''}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/schedules')}>
                  查看完整排班 <ChevronRight className="h-3 w-3 ml-1" />
                </Button>
              </CardHeader>
              <CardContent>
                {data.versionsQuery.isLoading || data.weekSchedulesQuery.isLoading ? (
                  <div className="h-40 animate-pulse rounded-lg bg-muted/40" />
                ) : heatmap.rows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed py-10 text-sm text-muted-foreground">
                    {weekVersions.length > 0 ? '本週的班表版本還沒有排任何班' : '本週還沒有排班版本'}
                    <Button size="sm" variant="outline" onClick={() => navigate('/schedules')}>前往排班</Button>
                  </div>
                ) : (
                  <>
                    <div className="grid text-xs overflow-x-auto" data-testid="dashboard-heatmap" style={{ gridTemplateColumns: 'auto repeat(7, minmax(2.5rem, 1fr))', gap: '4px' }}>
                      <div />
                      {weekDates.map((date, i) => (
                        <div key={date} className={cn('text-center pb-1 font-medium', date === todayKey ? 'text-primary' : 'text-muted-foreground')}>
                          週{weekdays[i]}
                          <div className="text-[10px] font-normal">{date.slice(5)}</div>
                        </div>
                      ))}
                      {visibleRows.map((row) => (
                        <React.Fragment key={row.employeeId}>
                          <div className="text-right pr-2 py-1.5 text-muted-foreground truncate max-w-[6rem]" title={`${row.name}（${row.code}）`}>{row.name}</div>
                          {row.cells.map((cell, di) => {
                            const isToday = weekDates[di] === todayKey
                            if (cell.shifts.length === 0) {
                              return (
                                <div
                                  key={di}
                                  className={cn(
                                    'h-7 rounded flex items-center justify-center',
                                    cell.leave ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 font-medium' : 'bg-muted/40',
                                    isToday && 'ring-1 ring-primary/40',
                                  )}
                                  title={cell.leave ? '請假' : '未排班'}
                                >
                                  {cell.leave ? '假' : ''}
                                </div>
                              )
                            }
                            const c = shiftPalette[shiftColorIndex.get(cell.shifts[0].id) ?? 0]
                            return (
                              <div
                                key={di}
                                className={cn('h-7 rounded border flex items-center justify-center gap-0.5 font-medium', c.bg, c.border, c.text, isToday && 'ring-1 ring-primary/40')}
                                title={cell.shifts.map((s) => s.name).join('、')}
                              >
                                <span className={cn('h-1.5 w-1.5 rounded-full', c.dot)} />
                                {cell.shifts.map((s) => s.name.slice(0, 1)).join('+')}
                              </div>
                            )
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                    {hiddenRows > 0 && (
                      <button type="button" className="mt-2 text-xs text-primary hover:underline" onClick={() => navigate('/schedules')}>
                        還有 {hiddenRows} 位員工，查看完整排班
                      </button>
                    )}
                    <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                      {heatmap.shifts.map((shift) => (
                        <div key={shift.id} className="flex items-center gap-1.5">
                          <span className={cn('h-2 w-2 rounded-full', shiftPalette[shiftColorIndex.get(shift.id) ?? 0].dot)} />
                          {shift.name} {shift.start.slice(0, 5)}-{shift.end.slice(0, 5)}
                        </div>
                      ))}
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-violet-300" />請假
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle>待辦事項</CardTitle>
                <p className="text-xs text-muted-foreground">需要您的注意</p>
              </CardHeader>
              <CardContent className="space-y-2 pt-0" data-testid="dashboard-todos">
                {todos.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-sm text-muted-foreground">
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                    目前沒有需要處理的事項
                  </div>
                ) : todos.map((t) => (
                  <button
                    key={t.title}
                    onClick={() => navigate(t.route)}
                    className="w-full flex items-start gap-3 rounded-lg border p-3 text-left hover:bg-muted/40 transition-colors"
                  >
                    <t.icon className={cn('h-4 w-4 mt-0.5 shrink-0', t.color)} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{t.title}</div>
                      <div className="text-xs text-muted-foreground truncate" title={t.desc}>{t.desc}</div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
