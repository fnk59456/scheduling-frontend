import apiClient from '@/api/client'
import { fetchAllPages } from '@/api/pagination'
import type { PaginatedResponse } from '@/types/api'
import type { OvertimeRecord } from '@/types/overtime'

export interface OvertimeRecordFilters {
  employee?: number
  date_from?: string
  date_to?: string
}

export const overtimeApi = {
  listAll: async (params?: OvertimeRecordFilters) => {
    const results = await fetchAllPages<OvertimeRecord>((page) =>
      apiClient
        .get<PaginatedResponse<OvertimeRecord>>('/overtime/records/', { params: { ...params, page } })
        .then((response) => response.data),
    )
    return { count: results.length, next: null, previous: null, results } satisfies PaginatedResponse<OvertimeRecord>
  },

  update: (id: number, data: { multiplier?: string; notes?: string }) =>
    apiClient
      .patch<OvertimeRecord>(`/overtime/records/${id}/`, data)
      .then((response) => response.data),

  /**
   * 從出勤計算加班。201＝第一次計算、新產生的紀錄；200＝這筆出勤已算過，回傳既有紀錄（2026-11-28 起不重複產生）。
   */
  calculate: (attendanceId: number) =>
    apiClient
      .post<OvertimeRecord[]>('/overtime/records/calculate/', { attendance_id: attendanceId })
      .then((response) => ({ records: response.data, alreadyCalculated: response.status === 200 })),
}
