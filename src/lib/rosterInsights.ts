import type { Schedule, ShiftPlanRow } from '@/types/schedule'
import { isWorkingSchedule } from '@/lib/leaveDates'

// ===== 例假／休息日推算 =====

export type DayOffKind = 'regular' | 'rest' | 'holiday'

export const dayOffLabels: Record<DayOffKind, string> = {
  regular: '例假',
  rest: '休息日',
  holiday: '國定假日',
}

export const dayOffInferenceNote =
  '依本週排班推算：本週最後一個沒排班的日子視為例假、前一個視為休息日；正式判定以合規檢查為準。'

/**
 * 推算一位員工在一個週一～週日的例假／休息日（前端顯示用，後端只檢查每週休幾天，不指定哪天是哪種）。
 *
 * - 只看版本期間內的日子（`dates` 由呼叫端先篩好）。
 * - 這週完全沒排班就不標（避免整張表都是例假）。
 * - 有班、請假的日子不算；國定假日沒排班標「國定假日」，不佔例假／休息日。
 * - 其餘沒排班的日子：最後一天＝例假、倒數第二天＝休息日。上 6 天只剩一天時只標例假（休息日出勤由合規檢查提醒）。
 */
export function inferWeeklyDaysOff({
  dates,
  workedDates,
  leaveDates,
  holidayDates,
}: {
  dates: string[]
  workedDates: Set<string>
  leaveDates: Set<string>
  holidayDates: Set<string>
}): Map<string, DayOffKind> {
  const result = new Map<string, DayOffKind>()
  if (!dates.some((date) => workedDates.has(date))) return result
  const candidates: string[] = []
  for (const date of [...dates].sort()) {
    if (workedDates.has(date) || leaveDates.has(date)) continue
    if (holidayDates.has(date)) {
      result.set(date, 'holiday')
      continue
    }
    candidates.push(date)
  }
  const regular = candidates[candidates.length - 1]
  const rest = candidates[candidates.length - 2]
  if (regular) result.set(regular, 'regular')
  if (rest) result.set(rest, 'rest')
  return result
}

// ===== 每日排班人數 =====

export type ShiftHeadcount = {
  shiftTemplateId: number
  name: string
  assigned: number
  /** 每日班別計畫的需求人數；沒有計畫或計畫沒開這個班時是 null */
  required: number | null
  max: number | null
}

export type DailyHeadcount = {
  /** 當天有上班的人數（同一人排兩班只算一次） */
  people: number
  shifts: ShiftHeadcount[]
  status: 'ok' | 'under' | 'over'
}

/**
 * 依目前版本的班次算出每天的排班人數；有每日班別計畫時一併帶出需求數，
 * 不用先跑合規檢查就能看到哪天人不夠。
 */
export function buildDailyHeadcount({
  dates,
  schedules,
  planRowsByDate,
  shiftOrder,
}: {
  dates: string[]
  schedules: Schedule[]
  planRowsByDate: Map<string, ShiftPlanRow[]>
  /** 班別 id → 開始時間（排序用） */
  shiftOrder: Map<number, string>
}): Map<string, DailyHeadcount> {
  const result = new Map<string, DailyHeadcount>()
  for (const date of dates) {
    const daySchedules = schedules.filter((schedule) => schedule.schedule_date === date && isWorkingSchedule(schedule))
    const shifts = new Map<number, ShiftHeadcount>()
    for (const row of planRowsByDate.get(date) ?? []) {
      shifts.set(row.shift_template, {
        shiftTemplateId: row.shift_template,
        name: row.shift_name,
        assigned: 0,
        required: row.min_staff,
        max: row.max_staff,
      })
    }
    for (const schedule of daySchedules) {
      const id = schedule.shift_template.id
      const entry = shifts.get(id) ?? { shiftTemplateId: id, name: schedule.shift_template.name, assigned: 0, required: null, max: null }
      entry.assigned += 1
      shifts.set(id, entry)
    }
    const list = [...shifts.values()]
      .filter((item) => item.assigned > 0 || (item.required ?? 0) > 0)
      .sort((a, b) => (shiftOrder.get(a.shiftTemplateId) ?? '').localeCompare(shiftOrder.get(b.shiftTemplateId) ?? ''))
    const under = list.some((item) => item.required != null && item.assigned < item.required)
    const over = list.some((item) => item.max != null && item.assigned > item.max)
    result.set(date, {
      people: new Set(daySchedules.map((schedule) => schedule.employee.id)).size,
      shifts: list,
      status: under ? 'under' : over ? 'over' : 'ok',
    })
  }
  return result
}

// ===== 班表員工搜尋 =====

/** 姓名、員工編號、職位都可以搜，不分大小寫，空白分隔的每個字都要符合 */
export function matchesEmployeeQuery(
  employee: { employee_id: string; position?: string | null; names: string[] },
  query: string,
) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return true
  const haystack = [employee.employee_id, employee.position ?? '', ...employee.names].join(' ').toLowerCase()
  return terms.every((term) => haystack.includes(term))
}
