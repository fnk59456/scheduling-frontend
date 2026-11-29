import { beforeEach, describe, expect, it, vi } from 'vitest'

// 不載入真的 Axios 實例（含 Firebase／攔截器），只驗證端點函式送出的請求與回傳的形狀
const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api/client', () => ({ default: { get, post, patch: vi.fn(), put: vi.fn(), delete: vi.fn() } }))

import { overtimeApi } from './overtime'
import { scheduleVersionsApi } from './schedules'

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

describe('overtimeApi.calculate（2026-11-28 不重複產生）', () => {
  it('201 → 新產生的紀錄', async () => {
    post.mockResolvedValue({ status: 201, data: [{ id: 1 }] })
    await expect(overtimeApi.calculate(7)).resolves.toEqual({ records: [{ id: 1 }], alreadyCalculated: false })
    expect(post).toHaveBeenCalledWith('/overtime/records/calculate/', { attendance_id: 7 })
  })

  it('200 → 既有紀錄，標成已算過', async () => {
    post.mockResolvedValue({ status: 200, data: [{ id: 1 }, { id: 2 }] })
    await expect(overtimeApi.calculate(7)).resolves.toEqual({ records: [{ id: 1 }, { id: 2 }], alreadyCalculated: true })
  })
})

describe('scheduleVersionsApi.replacementCandidates', () => {
  it('換人：帶 schedule', async () => {
    get.mockResolvedValue({ data: { mode: 'replace' } })
    await expect(scheduleVersionsApi.replacementCandidates(24, { schedule: 316 })).resolves.toEqual({ mode: 'replace' })
    expect(get).toHaveBeenCalledWith('/schedules/versions/24/replacement-candidates/', { params: { schedule: 316 } })
  })

  it('補人：帶 date + shift_template，可加 include_other_branches', async () => {
    get.mockResolvedValue({ data: {} })
    await scheduleVersionsApi.replacementCandidates(24, { date: '2026-11-04', shift_template: 1, include_other_branches: true })
    expect(get).toHaveBeenCalledWith('/schedules/versions/24/replacement-candidates/', {
      params: { date: '2026-11-04', shift_template: 1, include_other_branches: true },
    })
  })
})
