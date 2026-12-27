import type { Attendance } from '@/types/attendance'
import type { OvertimeRecord } from '@/types/overtime'
import type { Schedule, ScheduleVersion } from '@/types/schedule'
import { isWorkingSchedule } from '@/lib/leaveDates'

// ===== 日期 =====

/** 本地日期 → YYYY-MM-DD（瀏覽器在台灣時就是台北日期，不走 toISOString 以免 UTC 差一天） */
export function toDateKey(date: Date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 包含 today 的週一～週日 */
export function weekDateKeys(today: Date) {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => toDateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)))
}

export function monthRange(today: Date) {
  return {
    start: toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)),
    end: toDateKey(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  }
}

export function greetingFor(hour: number) {
  if (hour < 5) return '夜深了'
  if (hour < 11) return '早安'
  if (hour < 14) return '午安'
  if (hour < 18) return '下午好'
  return '晚安'
}

// ===== 版本 =====

const statusRank: Record<ScheduleVersion['status'], number> = { approved: 0, published: 1, draft: 2, archived: 3 }

/**
 * 挑出本週要看的班表版本，每個分店一份：
 * - 只看期間與本週重疊、未封存的版本。
 * - 有任何實際班表（actual）本週有班，就只看 actual；否則退回法規版（legal）。
 * - 同分店依序比：本週有班 > 已簽核 > 已發布 > 草稿 > 本週班數多 > 最近更新。
 */
export function pickWeekVersions(versions: ScheduleVersion[], weekSchedules: Schedule[], weekDates: string[]) {
  const weekStart = weekDates[0]
  const weekEnd = weekDates[weekDates.length - 1]
  const counts = new Map<number, number>()
  for (const schedule of weekSchedules) {
    if (!isWorkingSchedule(schedule)) continue
    counts.set(schedule.schedule_version, (counts.get(schedule.schedule_version) ?? 0) + 1)
  }
  const count = (v: ScheduleVersion) => counts.get(v.id) ?? 0
  const candidates = versions.filter((v) => v.status !== 'archived' && v.period_start <= weekEnd && weekStart <= v.period_end)
  const actualHasShifts = candidates.some((v) => v.version_type === 'actual' && count(v) > 0)
  const legalHasShifts = candidates.some((v) => v.version_type === 'legal' && count(v) > 0)
  const preferredType = actualHasShifts || !legalHasShifts ? 'actual' : 'legal'
  const byBranch = new Map<number | null, ScheduleVersion[]>()
  for (const v of candidates.filter((item) => item.version_type === preferredType)) {
    byBranch.set(v.branch, [...(byBranch.get(v.branch) ?? []), v])
  }
  return [...byBranch.values()]
    .map((group) => [...group].sort((a, b) =>
      Number(count(b) > 0) - Number(count(a) > 0)
      || statusRank[a.status] - statusRank[b.status]
      || count(b) - count(a)
      || b.updated_at.localeCompare(a.updated_at),
    )[0])
    .sort((a, b) => (a.branch_name ?? '').localeCompare(b.branch_name ?? '', 'zh-TW'))
}

/**
 * `branch = null` 的班表涵蓋全機構，會和分店班表排到同一個人。
 * 某人在兩邊本週都有排、而且兩邊期間都包含那一天時，只留一邊，避免班次重複計算：
 * 簽核狀態較前面的優先，同狀態以分店班表為準。只排在其中一邊的人不受影響。
 */
export function dropOverlappingSchedules(schedules: Schedule[], versions: ScheduleVersion[]) {
  const orgVersion = versions.find((v) => v.branch == null)
  const byId = new Map(versions.map((v) => [v.id, v]))
  if (!orgVersion) return schedules
  const orgEmployees = new Set<number>()
  const branchVersionsOf = new Map<number, Set<ScheduleVersion>>()
  for (const s of schedules) {
    if (s.status === 'cancelled') continue
    const version = byId.get(s.schedule_version)
    if (!version) continue
    if (version === orgVersion) orgEmployees.add(s.employee.id)
    else branchVersionsOf.set(s.employee.id, (branchVersionsOf.get(s.employee.id) ?? new Set()).add(version))
  }
  const covers = (v: ScheduleVersion, date: string) => v.period_start <= date && date <= v.period_end
  return schedules.filter((s) => {
    const branchVersions = [...(branchVersionsOf.get(s.employee.id) ?? [])].filter((v) => covers(v, s.schedule_date))
    if (branchVersions.length === 0 || !orgEmployees.has(s.employee.id) || !covers(orgVersion, s.schedule_date)) return true
    const orgWins = branchVersions.every((v) => statusRank[orgVersion.status] < statusRank[v.status])
    return (s.schedule_version === orgVersion.id) === orgWins
  })
}

/** 還沒結束的草稿（待簽核） */
export function pendingDraftVersions(versions: ScheduleVersion[], todayKey: string) {
  return versions.filter((v) => v.status === 'draft' && v.period_end >= todayKey)
}

// ===== 今日出勤 =====

export type MissingClockIn = { employeeId: number; name: string; shiftName: string; startTime: string }

/**
 * 今天應到 vs 已打卡。只把「班已經開始」的人算進未打卡，避免早上就把晚班的人列為缺勤。
 * `nowTime` 為 HH:MM:SS（本地時間）。
 */
export function summarizeTodayAttendance({
  schedules,
  attendances,
  todayKey,
  nowTime,
}: {
  schedules: Schedule[]
  attendances: Attendance[]
  todayKey: string
  nowTime: string
}) {
  const firstShift = new Map<number, Schedule>()
  for (const schedule of schedules) {
    if (schedule.schedule_date !== todayKey || !isWorkingSchedule(schedule)) continue
    const current = firstShift.get(schedule.employee.id)
    if (!current || schedule.shift_template.start_time < current.shift_template.start_time) {
      firstShift.set(schedule.employee.id, schedule)
    }
  }
  const clockedIn = new Set(
    attendances.filter((a) => a.work_date === todayKey && a.clock_in).map((a) => a.employee.id),
  )
  const started = [...firstShift.values()].filter((s) => s.shift_template.start_time <= nowTime)
  const missing: MissingClockIn[] = started
    .filter((s) => !clockedIn.has(s.employee.id))
    .sort((a, b) => a.shift_template.start_time.localeCompare(b.shift_template.start_time))
    .map((s) => ({
      employeeId: s.employee.id,
      name: s.employee.user_name || s.employee.employee_id,
      shiftName: s.shift_template.name,
      startTime: s.shift_template.start_time.slice(0, 5),
    }))
  return {
    /** 今天有排班的人數 */
    scheduled: firstShift.size,
    /** 班已開始、應該要打卡的人數 */
    expected: started.length,
    /** 應到的人裡面已打卡的人數 */
    clockedIn: started.length - missing.length,
    missing,
  }
}

// ===== 加班 =====

/** 加總加班時數與金額；以分（整數）累加避免浮點誤差，回傳元 */
export function sumOvertime(records: OvertimeRecord[]) {
  let cents = 0
  let hundredthHours = 0
  let uncalculated = 0
  for (const record of records) {
    hundredthHours += Math.round(Number(record.hours || 0) * 100)
    if (record.calculated_amount == null || record.calculated_amount === '') uncalculated += 1
    else cents += Math.round(Number(record.calculated_amount) * 100)
  }
  return { amount: cents / 100, hours: hundredthHours / 100, uncalculated }
}

// ===== 本週排班熱力圖 =====

export type HeatmapCell = { shifts: { id: number; name: string }[]; leave: boolean }
export type HeatmapRow = { employeeId: number; code: string; name: string; cells: HeatmapCell[] }

export function buildWeekHeatmap(schedules: Schedule[], dates: string[]) {
  const rows = new Map<number, HeatmapRow>()
  const shiftsUsed = new Map<number, { id: number; name: string; start: string; end: string }>()
  for (const schedule of schedules) {
    const dayIndex = dates.indexOf(schedule.schedule_date)
    if (dayIndex < 0 || schedule.status === 'cancelled') continue
    const employee = schedule.employee
    let row = rows.get(employee.id)
    if (!row) {
      row = {
        employeeId: employee.id,
        code: employee.employee_id,
        name: employee.user_name || employee.employee_id,
        cells: dates.map(() => ({ shifts: [], leave: false })),
      }
      rows.set(employee.id, row)
    }
    const cell = row.cells[dayIndex]
    if (schedule.status === 'leave') {
      cell.leave = true
      continue
    }
    const shift = schedule.shift_template
    cell.shifts.push({ id: shift.id, name: shift.name })
    shiftsUsed.set(shift.id, { id: shift.id, name: shift.name, start: shift.start_time, end: shift.end_time })
  }
  const shifts = [...shiftsUsed.values()].sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id)
  const order = new Map(shifts.map((s, i) => [s.id, i]))
  for (const row of rows.values()) {
    for (const cell of row.cells) cell.shifts.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  }
  return {
    rows: [...rows.values()].sort((a, b) => a.code.localeCompare(b.code, 'zh-TW', { numeric: true })),
    /** 依開始時間排序，顏色依這個順序分配 */
    shifts,
  }
}
