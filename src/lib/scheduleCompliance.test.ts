import { describe, expect, it } from 'vitest'
import type { CheckComplianceResult, ComplianceViolation, StaffingCoverage } from '@/types/schedule'
import {
  buildComplianceReportRows,
  complianceReportHeader,
  coverageMessage,
  isCoverageIssue,
  toCsv,
} from './scheduleCompliance'

const violation = (overrides: Partial<ComplianceViolation>): ComplianceViolation => ({
  rule: 'min_rest_hours',
  rule_label: '兩班間隔不足',
  severity: 'hard',
  employee_pk: 5,
  employee_code: 'EMP005',
  employee_name: '小玲 吳',
  schedule_date: '2026-10-02',
  shift_template_id: 3,
  related_dates: ['2026-10-01', '2026-10-02'],
  detail: { rest_hours: 8, required_hours: 11 },
  ...overrides,
})

const coverage = (overrides: Partial<StaffingCoverage>): StaffingCoverage => ({
  date: '2026-10-01',
  shift_template_id: 1,
  shift_name: '早班',
  required_min: 2,
  required_max: null,
  assigned: 1,
  status: 'under',
  source: 'plan',
  ...overrides,
})

const result = (overrides: Partial<CheckComplianceResult>): CheckComplianceResult => ({
  schedule_version_id: 2,
  rules_applied: {},
  soft_rule_types: [],
  total_count: 0,
  summary_by_rule: {},
  violations: [],
  coverage: [],
  coverage_summary: { under: 0, over: 0, ok: 0 },
  ...overrides,
})

describe('coverage helpers', () => {
  it('ok 且有開班的不算人力問題', () => {
    expect(isCoverageIssue(coverage({ status: 'ok' }))).toBe(false)
    expect(isCoverageIssue(coverage({ status: 'ok', source: 'unplanned' }))).toBe(true)
  })

  it('三類人力文案', () => {
    expect(coverageMessage(coverage({}))).toBe('已排 1 / 需要 2 人')
    expect(coverageMessage(coverage({ status: 'over', assigned: 4, required_max: 3 }))).toBe('已排 4 人，超過上限 3')
    expect(coverageMessage(coverage({ source: 'unplanned', assigned: 2 }))).toBe('計畫沒開這個班，卻排了 2 人')
  })
})

describe('buildComplianceReportRows', () => {
  const data = result({
    soft_rule_types: ['max_weekly_hours'],
    violations: [
      violation({ schedule_date: '2026-10-05', rule: 'max_weekly_hours', rule_label: '週工時', severity: 'hard',
        detail: { total_hours: 42, max_hours: 40 }, related_dates: [] }),
      violation({ schedule_date: '2026-10-03' }),
      violation({ schedule_date: '2026-10-02', rule: 'unknown_rule', rule_label: '自訂規則', detail: {}, related_dates: [] }),
    ],
    coverage: [coverage({ status: 'ok' }), coverage({ date: '2026-10-04' })],
  })
  const rows = buildComplianceReportRows(data, () => '基本訊息', (id) => (id === 3 ? '夜班' : '全日'))

  it('每列欄數和表頭一致', () => {
    expect(rows.every((row) => row.length === complianceReportHeader.length)).toBe(true)
  })

  it('排序：違規 → 提醒 → 人力，各自依日期', () => {
    expect(rows.map((row) => `${row[0]} ${row[2]}`)).toEqual([
      '違規 2026-10-02',
      '違規 2026-10-03',
      '提醒 2026-10-05',
      '人力 2026-10-04',
    ])
  })

  it('soft_rule_types 裡的規則即使 severity=hard 也算提醒', () => {
    expect(rows[2][0]).toBe('提醒')
    expect(rows[2][6]).toBe('基本訊息（本週排定 42 小時，上限 40 小時）')
  })

  it('違規列帶分類名稱、班別、含數字的內容、扣掉本日的相關日期、處理建議', () => {
    const rest = rows[1]
    expect(rest[1]).toBe('班次休息間隔不足')
    expect(rest[3]).toBe('EMP005')
    expect(rest[5]).toBe('夜班')
    expect(rest[6]).toBe('基本訊息（與前一班只隔 8 小時，至少要 11 小時）')
    expect(rest[7]).toBe('2026-10-01、2026-10-02')
    expect(rest[8]).toContain('休息時間足夠的同事')
  })

  it('未知規則沿用後端 rule_label', () => {
    expect(rows[0][1]).toBe('自訂規則')
  })

  it('ok 的人力不列出；不足的帶班名與修正方向', () => {
    expect(rows.filter((row) => row[0] === '人力')).toHaveLength(1)
    expect(rows[3].slice(1, 3)).toEqual(['人力不足', '2026-10-04'])
    expect(rows[3][5]).toBe('早班')
  })
})

describe('toCsv', () => {
  it('BOM 開頭、CRLF 分行、引號跳脫', () => {
    const csv = toCsv([['a', 'say "hi"'], ['逗,號', '']])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.slice(1)).toBe('"a","say ""hi"""\r\n"逗,號",""')
  })
})
