import { describe, expect, it } from 'vitest'
import type { Attendance } from '@/types/attendance'
import type { OvertimeRecord } from '@/types/overtime'
import type { Schedule, ScheduleVersion } from '@/types/schedule'
import {
  buildWeekHeatmap,
  dropOverlappingSchedules,
  greetingFor,
  monthRange,
  pendingDraftVersions,
  pickWeekVersions,
  sumOvertime,
  summarizeTodayAttendance,
  toDateKey,
  weekDateKeys,
} from './dashboardSummary'

describe('日期', () => {
  it('週一～週日，跨月也對', () => {
    expect(weekDateKeys(new Date(2026, 11, 3))).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ])
  })

  it('週日屬於前一個週一開始的那週', () => {
    expect(weekDateKeys(new Date(2026, 11, 6))[0]).toBe('2026-11-30')
  })

  it('本地日期不受 UTC 影響；月份範圍含月底', () => {
    expect(toDateKey(new Date(2026, 0, 1, 0, 30))).toBe('2026-01-01')
    expect(monthRange(new Date(2026, 1, 10))).toEqual({ start: '2026-02-01', end: '2026-02-28' })
  })

  it('問候語依時段', () => {
    expect([greetingFor(8), greetingFor(12), greetingFor(15), greetingFor(20)]).toEqual(['早安', '午安', '下午好', '晚安'])
  })
})

const version = (id: number, patch: Partial<ScheduleVersion>) => ({
  id,
  branch: null,
  branch_name: null,
  version_type: 'actual',
  status: 'draft',
  period_start: '2026-12-01',
  period_end: '2026-12-31',
  updated_at: '2026-12-01T00:00:00Z',
  ...patch,
}) as ScheduleVersion

const schedule = (id: number, employeeId: number, date: string, shift: [number, string, string], status: Schedule['status'] = 'assigned') => ({
  id,
  employee: { id: employeeId, employee_id: `EMP${String(employeeId).padStart(3, '0')}`, user_name: `員工${employeeId}` },
  shift_template: { id: shift[0], name: shift[1], start_time: shift[2], end_time: '23:00:00' },
  schedule_date: date,
  status,
}) as unknown as Schedule

const morning: [number, string, string] = [1, '早班', '07:00:00']
const evening: [number, string, string] = [2, '晚班', '15:00:00']

describe('summarizeTodayAttendance', () => {
  const attendance = (employeeId: number, clockIn: string | null) =>
    ({ employee: { id: employeeId }, work_date: '2026-12-07', clock_in: clockIn }) as Attendance

  it('班還沒開始的不算未打卡；請假不算應到', () => {
    const result = summarizeTodayAttendance({
      schedules: [
        schedule(1, 1, '2026-12-07', morning),
        schedule(2, 2, '2026-12-07', morning),
        schedule(3, 3, '2026-12-07', evening),
        schedule(4, 4, '2026-12-07', morning, 'leave'),
        schedule(5, 5, '2026-12-08', morning),
      ],
      attendances: [attendance(1, '2026-12-07T06:58:00+08:00'), attendance(2, null)],
      todayKey: '2026-12-07',
      nowTime: '09:00:00',
    })
    expect(result).toMatchObject({ scheduled: 3, expected: 2, clockedIn: 1 })
    expect(result.missing).toEqual([{ employeeId: 2, name: '員工2', shiftName: '早班', startTime: '07:00' }])
  })

  it('一人兩班看最早那班', () => {
    const result = summarizeTodayAttendance({
      schedules: [schedule(1, 1, '2026-12-07', evening), schedule(2, 1, '2026-12-07', morning)],
      attendances: [],
      todayKey: '2026-12-07',
      nowTime: '08:00:00',
    })
    expect(result.missing.map((m) => m.shiftName)).toEqual(['早班'])
    expect(result.scheduled).toBe(1)
  })
})

describe('sumOvertime', () => {
  it('金額以分加總，沒計算金額的另外計數', () => {
    const records = [
      { hours: '1.10', calculated_amount: '0.10' },
      { hours: '2.20', calculated_amount: '0.20' },
      { hours: '0.5', calculated_amount: null },
    ] as OvertimeRecord[]
    expect(sumOvertime(records)).toEqual({ amount: 0.3, hours: 3.8, uncalculated: 1 })
  })
})

describe('buildWeekHeatmap', () => {
  const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']

  it('依員工編號排序、班別依開始時間；請假標記、取消忽略、週外忽略', () => {
    const result = buildWeekHeatmap([
      schedule(1, 10, '2026-12-07', evening),
      schedule(2, 10, '2026-12-07', morning),
      schedule(3, 2, '2026-12-08', morning, 'leave'),
      schedule(4, 2, '2026-12-09', morning, 'cancelled'),
      schedule(5, 2, '2026-12-20', morning),
    ], week)
    expect(result.rows.map((r) => r.code)).toEqual(['EMP002', 'EMP010'])
    expect(result.rows[1].cells[0].shifts.map((s) => s.name)).toEqual(['早班', '晚班'])
    expect(result.rows[0].cells[1]).toEqual({ shifts: [], leave: true })
    expect(result.rows[0].cells[2]).toEqual({ shifts: [], leave: false })
    expect(result.shifts.map((s) => s.name)).toEqual(['早班', '晚班'])
  })
})

describe('pickWeekVersions', () => {
  const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']
  const onVersion = (id: number, versionId: number) => ({ ...schedule(id, id, '2026-12-07', morning), schedule_version: versionId }) as Schedule

  it('同分店：本週有班的優先，其次已簽核', () => {
    const versions = [
      version(1, { status: 'approved' }),
      version(2, { status: 'draft', updated_at: '2026-12-06T00:00:00Z' }),
      version(3, { status: 'draft' }),
    ]
    const picked = pickWeekVersions(versions, [onVersion(1, 2), onVersion(2, 3)], week)
    expect(picked.map((v) => v.id)).toEqual([2])
  })

  it('每個分店各挑一份；封存、期間沒重疊的不選', () => {
    const versions = [
      version(1, { branch: 1, branch_name: '信義' }),
      version(2, { branch: 2, branch_name: '大安' }),
      version(3, { branch: 1, branch_name: '信義', status: 'archived' }),
      version(4, { branch: 3, branch_name: '中山', period_start: '2026-11-01', period_end: '2026-11-30' }),
    ]
    expect(pickWeekVersions(versions, [onVersion(1, 1), onVersion(2, 2)], week).map((v) => v.id)).toEqual([2, 1])
  })

  it('實際班表有班就不看法規版；實際班表都沒班才退回法規版', () => {
    const versions = [version(1, { version_type: 'legal' }), version(2, { version_type: 'actual' })]
    expect(pickWeekVersions(versions, [onVersion(1, 1), onVersion(2, 2)], week).map((v) => v.id)).toEqual([2])
    expect(pickWeekVersions(versions, [onVersion(1, 1)], week).map((v) => v.id)).toEqual([1])
  })

  it('待簽核草稿只算還沒結束的', () => {
    const versions = [version(1, {}), version(2, { period_end: '2026-11-30' }), version(3, { status: 'approved' })]
    expect(pendingDraftVersions(versions, '2026-12-07').map((v) => v.id)).toEqual([1])
  })
})

describe('dropOverlappingSchedules', () => {
  const on = (id: number, employeeId: number, versionId: number, date = '2026-12-07') =>
    ({ ...schedule(id, employeeId, date, morning), schedule_version: versionId }) as Schedule
  const org = (patch: Partial<ScheduleVersion> = {}) => version(1, patch)
  const branch = (patch: Partial<ScheduleVersion> = {}) => version(2, { branch: 5, branch_name: '信義', ...patch })
  const ids = (list: Schedule[]) => list.map((s) => s.id)

  it('同一人兩邊都有排：同狀態留分店；只在一邊的人不受影響', () => {
    const rows = [on(1, 10, 1), on(2, 10, 2), on(3, 11, 1), on(4, 12, 2)]
    expect(ids(dropOverlappingSchedules(rows, [org(), branch()]))).toEqual([2, 3, 4])
  })

  it('不同天也只看一邊：分店排休的日子不會冒出全機構版的班', () => {
    const rows = [on(1, 10, 1, '2026-12-08'), on(2, 10, 2, '2026-12-07')]
    expect(ids(dropOverlappingSchedules(rows, [org(), branch()]))).toEqual([2])
  })

  it('全機構版已簽核、分店還是草稿：留全機構版', () => {
    const rows = [on(1, 10, 1), on(2, 10, 2)]
    expect(ids(dropOverlappingSchedules(rows, [org({ status: 'approved' }), branch()]))).toEqual([1])
  })

  it('分店班表期間沒涵蓋的日子，仍看全機構版', () => {
    const rows = [on(1, 10, 1, '2026-12-07'), on(2, 10, 2, '2026-12-10')]
    expect(ids(dropOverlappingSchedules(rows, [org(), branch({ period_start: '2026-12-09' })]))).toEqual([1, 2])
  })

  it('支援其他分店（兩份都是分店班表）不去重', () => {
    const rows = [on(1, 10, 2), on(2, 10, 3)]
    expect(ids(dropOverlappingSchedules(rows, [branch(), version(3, { branch: 6 })]))).toEqual([1, 2])
  })
})
