import { describe, expect, it } from 'vitest'
import { overtimeCalculationToast } from './overtimeMessages'

describe('overtimeCalculationToast', () => {
  it('第一次計算（201）有紀錄：顯示已產生 N 筆', () => {
    expect(overtimeCalculationToast(2, false)).toEqual({ title: '計算完成', description: '已產生 2 筆加班紀錄' })
  })

  it('已算過（200）：沿用既有紀錄，不說「已產生」', () => {
    const toast = overtimeCalculationToast(3, true)
    expect(toast.description).toBe('這筆出勤已經計算過，沿用既有的 3 筆加班紀錄')
    expect(toast.description).not.toContain('已產生')
  })

  it('沒有超時（不論狀態碼）：顯示無需建立', () => {
    expect(overtimeCalculationToast(0, false).title).toBe('無需建立加班紀錄')
    expect(overtimeCalculationToast(0, true).title).toBe('無需建立加班紀錄')
  })
})
