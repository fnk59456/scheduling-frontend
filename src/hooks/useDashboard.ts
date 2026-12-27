import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { scheduleVersionsApi, schedulesApi } from '@/api/endpoints/schedules'
import { anomalyApi, attendanceApi } from '@/api/endpoints/attendance'
import { leavesApi } from '@/api/endpoints/leaves'
import { overtimeApi } from '@/api/endpoints/overtime'
import { useAuthStore } from '@/stores/authStore'
import { dropOverlappingSchedules, monthRange, pickWeekVersions, toDateKey, weekDateKeys } from '@/lib/dashboardSummary'

/**
 * 儀表板用的資料。query key 沿用各功能頁的前綴（scheduleVersions、schedules、attendances…），
 * 其他頁面做完異動時的 invalidateQueries 會一併讓儀表板重抓。
 * 依角色開關：班表／出勤異常需要主管以上，加班需要管理者以上。
 */
export function useDashboardData(today: Date) {
  const hasRole = useAuthStore((state) => state.hasRole)
  const isSupervisor = hasRole(['admin', 'manager', 'supervisor'])
  const isManager = hasRole(['admin', 'manager'])

  const todayKey = toDateKey(today)
  // 依 todayKey 快取，避免每次 render 產生新陣列讓下面的 useMemo 失效
  const weekDates = useMemo(() => weekDateKeys(today), [todayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const month = monthRange(today)

  const versionsQuery = useQuery({
    queryKey: ['scheduleVersions', 'dashboard'],
    queryFn: () => scheduleVersionsApi.listAll(),
    enabled: isSupervisor,
  })
  // 本週所有版本的班一次抓回來，再挑每個分店要看的版本（不用先猜版本）
  const weekSchedulesQuery = useQuery({
    queryKey: ['schedules', 'dashboard', weekDates[0]],
    queryFn: () => schedulesApi.listAll({ date_from: weekDates[0], date_to: weekDates[6] }),
    enabled: isSupervisor,
  })

  const versionsData = versionsQuery.data
  const weekSchedulesData = weekSchedulesQuery.data
  const { versions, weekVersions, weekSchedules } = useMemo(() => {
    const allVersions = versionsData?.results ?? []
    const allSchedules = weekSchedulesData?.results ?? []
    const picked = pickWeekVersions(allVersions, allSchedules, weekDates)
    const pickedIds = new Set(picked.map((v) => v.id))
    return {
      versions: allVersions,
      weekVersions: picked,
      weekSchedules: dropOverlappingSchedules(allSchedules.filter((s) => pickedIds.has(s.schedule_version)), picked),
    }
  }, [versionsData, weekSchedulesData, weekDates])

  const todayAttendanceQuery = useQuery({
    queryKey: ['attendances', 'dashboard', todayKey],
    queryFn: () => attendanceApi.listAll({ date_from: todayKey, date_to: todayKey }),
    enabled: isSupervisor,
  })

  const anomaliesQuery = useQuery({
    queryKey: ['attendances', 'anomalies', 'dashboard'],
    queryFn: () => anomalyApi.list({ resolved: false }),
    enabled: isSupervisor,
  })

  const pendingLeavesQuery = useQuery({
    queryKey: ['leaves', 'dashboard', 'pending'],
    queryFn: () => leavesApi.list({ status: 'pending' }),
    enabled: isSupervisor,
  })

  const overtimeQuery = useQuery({
    queryKey: ['overtime-records', 'dashboard', month.start],
    queryFn: () => overtimeApi.listAll({ date_from: month.start, date_to: month.end }),
    enabled: isManager,
  })

  return {
    isSupervisor,
    isManager,
    todayKey,
    weekDates,
    versionsQuery,
    versions,
    weekVersions,
    weekSchedules,
    weekSchedulesQuery,
    todayAttendanceQuery,
    anomaliesQuery,
    pendingLeavesQuery,
    overtimeQuery,
  }
}
