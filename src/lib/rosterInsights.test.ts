import { describe, expect, it } from 'vitest'
import type { Schedule, ShiftPlanRow } from '@/types/schedule'
import { buildDailyHeadcount, inferWeeklyDaysOff, matchesEmployeeQuery } from './rosterInsights'

// 2026-10-26（一）～ 2026-11-01（日）
const week = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']
const none = new Set<string>()

describe('inferWeeklyDaysOff', () => {
  it('上五休二：最後一個空白日＝例假、前一個＝休息日', () => {
    const result = inferWeeklyDaysOff({ dates: week, workedDates: new Set(week.slice(0, 5)), leaveDates: none, holidayDates: none })
    expect(Object.fromEntries(result)).toEqual({ '2026-10-31': 'rest', '2026-11-01': 'regular' })
  })

  it('休息日不一定在週末：空白日在週三、週日', () => {
    const worked = new Set(week.filter((date) => !['2026-10-28', '2026-11-01'].includes(date)))
    const result = inferWeeklyDaysOff({ dates: week, workedDates: worked, leaveDates: none, holidayDates: none })
    expect(Object.fromEntries(result)).toEqual({ '2026-10-28': 'rest', '2026-11-01': 'regular' })
  })

  it('上六天只剩一天：只標例假', () => {
    const result = inferWeeklyDaysOff({ dates: week, workedDates: new Set(week.slice(0, 6)), leaveDates: none, holidayDates: none })
    expect(Object.fromEntries(result)).toEqual({ '2026-11-01': 'regular' })
  })

  it('上七天：不標', () => {
    expect(inferWeeklyDaysOff({ dates: week, workedDates: new Set(week), leaveDates: none, holidayDates: none }).size).toBe(0)
  })

  it('整週沒排班：不標（避免整張表都是例假）', () => {
    expect(inferWeeklyDaysOff({ dates: week, workedDates: none, leaveDates: none, holidayDates: none }).size).toBe(0)
  })

  it('請假日不算例假／休息日；國定假日另外標，不佔名額', () => {
    const result = inferWeeklyDaysOff({
      dates: week,
      workedDates: new Set(['2026-10-26', '2026-10-27', '2026-10-29']),
      leaveDates: new Set(['2026-11-01']),
      holidayDates: new Set(['2026-10-28']),
    })
    expect(Object.fromEntries(result)).toEqual({
      '2026-10-28': 'holiday',
      '2026-10-30': 'rest',
      '2026-10-31': 'regular',
    })
  })

  it('只看傳入的日子（版本期間外不推算）', () => {
    const result = inferWeeklyDaysOff({ dates: week.slice(0, 3), workedDates: new Set([week[0]]), leaveDates: none, holidayDates: none })
    expect(Object.fromEntries(result)).toEqual({ '2026-10-27': 'rest', '2026-10-28': 'regular' })
  })
})

const schedule = (id: number, employeeId: number, date: string, shiftId: number, status: Schedule['status'] = 'assigned') => ({
  id,
  schedule_version: 1,
  employee: { id: employeeId },
  shift_template: { id: shiftId, name: shiftId === 1 ? '早班' : '晚班', start_time: shiftId === 1 ? '08:00:00' : '16:00:00' },
  schedule_date: date,
  status,
}) as unknown as Schedule

const plan = (date: string, shift: number, min: number, max: number | null = null): ShiftPlanRow => ({
  date, shift_template: shift, shift_name: shift === 1 ? '早班' : '晚班', min_staff: min, max_staff: max,
})

describe('buildDailyHeadcount', () => {
  const shiftOrder = new Map([[1, '08:00:00'], [2, '16:00:00']])

  it('同一人一天兩班只算一個人；請假、取消不算', () => {
    const result = buildDailyHeadcount({
      dates: ['2026-10-26'],
      schedules: [
        schedule(1, 10, '2026-10-26', 1),
        schedule(2, 10, '2026-10-26', 2),
        schedule(3, 11, '2026-10-26', 1),
        schedule(4, 12, '2026-10-26', 1, 'leave'),
        schedule(5, 13, '2026-10-26', 2, 'cancelled'),
      ],
      planRowsByDate: new Map(),
      shiftOrder,
    }).get('2026-10-26')!
    expect(result.people).toBe(2)
    expect(result.shifts.map((item) => `${item.name}${item.assigned}`)).toEqual(['早班2', '晚班1'])
    expect(result.status).toBe('ok')
  })

  it('有計畫時帶需求數；沒排滿就是 under，排了 0 人的計畫班也要列出', () => {
    const result = buildDailyHeadcount({
      dates: ['2026-10-26'],
      schedules: [schedule(1, 10, '2026-10-26', 2)],
      planRowsByDate: new Map([['2026-10-26', [plan('2026-10-26', 2, 1), plan('2026-10-26', 1, 2)]]]),
      shiftOrder,
    }).get('2026-10-26')!
    expect(result.shifts.map((item) => [item.name, item.assigned, item.required])).toEqual([['早班', 0, 2], ['晚班', 1, 1]])
    expect(result.status).toBe('under')
  })

  it('超過上限是 over', () => {
    const result = buildDailyHeadcount({
      dates: ['2026-10-26'],
      schedules: [schedule(1, 10, '2026-10-26', 1), schedule(2, 11, '2026-10-26', 1)],
      planRowsByDate: new Map([['2026-10-26', [plan('2026-10-26', 1, 1, 1)]]]),
      shiftOrder,
    }).get('2026-10-26')!
    expect(result.status).toBe('over')
  })

  it('沒有班也沒有計畫的日子是 0 人', () => {
    const result = buildDailyHeadcount({ dates: ['2026-10-27'], schedules: [], planRowsByDate: new Map(), shiftOrder }).get('2026-10-27')!
    expect(result).toEqual({ people: 0, shifts: [], status: 'ok' })
  })
})

describe('matchesEmployeeQuery', () => {
  const employee = { employee_id: 'EMP003', position: '護理師', names: ['小美 張', '小美 張', 'mei'] }

  it('姓名、編號、職位都能搜，不分大小寫', () => {
    expect(matchesEmployeeQuery(employee, '小美')).toBe(true)
    expect(matchesEmployeeQuery(employee, 'emp003')).toBe(true)
    expect(matchesEmployeeQuery(employee, '護理')).toBe(true)
    expect(matchesEmployeeQuery(employee, 'MEI')).toBe(true)
  })

  it('多個字都要符合；空字串全部顯示', () => {
    expect(matchesEmployeeQuery(employee, '張 護理')).toBe(true)
    expect(matchesEmployeeQuery(employee, '張 社工')).toBe(false)
    expect(matchesEmployeeQuery(employee, '   ')).toBe(true)
  })
})
