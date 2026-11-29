import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { scheduleVersionsApi, schedulesApi, scheduleChangesApi, scheduleOverlapDecisionsApi } from '@/api/endpoints/schedules'
import { parseApiErrorMessage } from '@/api/errors'
import type {
  ScheduleVersionCreateRequest,
  ScheduleCreateRequest,
  ScheduleUpdateRequest,
  CheckComplianceRequest,
  DeriveLegalRequest,
  ScheduleOverlapDecisionType,
  ShiftPlan,
  ShiftPlanApplyTemplateRequest,
  ShiftPlanCopyFromRequest,
  ShiftPlanDayRequest,
  ReplacementCandidatesParams,
} from '@/types/schedule'
import { toast } from '@/hooks/use-toast'
import axios from 'axios'
import { aiApi } from '@/api/endpoints/ai'
import type { AIRestQuotaRequest, LLMScheduleRequest } from '@/types/ai'

const VERSIONS_KEY = ['scheduleVersions']
const SCHEDULES_KEY = ['schedules']
const CHANGES_KEY = ['scheduleChanges']
const SHIFT_PLAN_KEY = ['scheduleShiftPlan']

export function useScheduleVersions(params?: { organization?: number; version_type?: string; status?: string; search?: string }) {
  return useQuery({
    queryKey: [...VERSIONS_KEY, params],
    queryFn: () => scheduleVersionsApi.list(params),
  })
}

export function useScheduleVersion(id: number) {
  return useQuery({
    queryKey: [...VERSIONS_KEY, id],
    queryFn: () => scheduleVersionsApi.get(id),
    enabled: !!id,
  })
}

export function useCreateScheduleVersion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: ScheduleVersionCreateRequest) => scheduleVersionsApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      toast({ title: '建立成功', description: '排班版本已建立' })
    },
    onError: (err) => toast({
      title: '建立失敗',
      description: parseApiErrorMessage(err, '無法建立排班版本'),
      variant: 'destructive',
    }),
  })
}

export function useApproveScheduleVersion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => scheduleVersionsApi.approve(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      toast({ title: '簽核成功', description: '排班版本已簽核' })
    },
    onError: () => toast({ title: '簽核失敗', description: '無法簽核排班版本', variant: 'destructive' }),
  })
}

export function useUnapproveScheduleVersion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      scheduleVersionsApi.unapprove(id, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      qc.invalidateQueries({ queryKey: ['approvedScheduleTimeline'] })
      toast({ title: '已取消簽核', description: '版本已回到草稿狀態' })
    },
    onError: (err) => toast({
      title: '取消簽核失敗',
      description: parseApiErrorMessage(err, '無法取消簽核版本'),
      variant: 'destructive',
    }),
  })
}

export function useDecideScheduleOverlap() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      conflict_key: string
      schedule_ids: number[]
      decision: ScheduleOverlapDecisionType
      selected_schedule_ids: number[]
      comment: string
    }) => scheduleOverlapDecisionsApi.decide(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['approvedScheduleTimeline'] })
      toast({ title: '裁決已保存', description: '簽核總表已更新' })
    },
    onError: (err) => toast({
      title: '裁決失敗',
      description: parseApiErrorMessage(err, '無法保存重疊時段裁決'),
      variant: 'destructive',
    }),
  })
}

export function useCreateDualVersions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (legalVersionId: number) => scheduleVersionsApi.createDualVersions(legalVersionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      toast({ title: '建立成功', description: '已建立新版本並複製排班' })
    },
    onError: () => toast({ title: '建立失敗', description: '無法建立新的排班版本', variant: 'destructive' }),
  })
}

export function useSchedules(params?: { version?: number; employee?: number; date_from?: string; date_to?: string }) {
  return useQuery({
    queryKey: [...SCHEDULES_KEY, params],
    queryFn: () => schedulesApi.listAll(params),
    enabled: !!params?.version,
  })
}

export function useCreateSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: ScheduleCreateRequest) => schedulesApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULES_KEY })
      toast({ title: '新增成功', description: '已新增排班' })
    },
    onError: (err) => toast({
      title: '新增失敗',
      description: parseApiErrorMessage(err, '無法新增排班'),
      variant: 'destructive',
    }),
  })
}

export function useUpdateSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: ScheduleUpdateRequest }) => schedulesApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULES_KEY })
      toast({ title: '更新成功', description: '已更新排班' })
    },
    onError: (err) => toast({
      title: '更新失敗',
      description: parseApiErrorMessage(err, '無法更新排班'),
      variant: 'destructive',
    }),
  })
}

export function useDeleteSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => schedulesApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SCHEDULES_KEY })
      toast({ title: '刪除成功', description: '已刪除排班' })
    },
    onError: () => toast({ title: '刪除失敗', description: '無法刪除排班', variant: 'destructive' }),
  })
}

export function useScheduleChanges(params?: { schedule?: number; change_type?: string }) {
  return useQuery({
    queryKey: [...CHANGES_KEY, params],
    queryFn: () => scheduleChangesApi.list(params),
  })
}

export function useCheckCompliance() {
  return useMutation({
    mutationFn: ({ versionId, body }: { versionId: number; body?: CheckComplianceRequest }) =>
      scheduleVersionsApi.checkCompliance(versionId, body),
    onError: () => toast({ title: '合規檢查失敗', description: '無法完成合規檢查', variant: 'destructive' }),
  })
}

/** 換班推薦人選：面板開著才查；班表一改結果就不同，所以不快取 */
export function useReplacementCandidates(
  versionId: number | undefined,
  params: ReplacementCandidatesParams | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ['replacementCandidates', versionId, params],
    queryFn: () => scheduleVersionsApi.replacementCandidates(versionId!, params!),
    enabled: enabled && !!versionId && !!params,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}

/** 套用換班人選：換人 PATCH employee；加人 POST 一筆新班次（欄位同拖曳複製）。成功提示由呼叫端決定。 */
export function useApplyReplacement() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input:
      | { mode: 'replace'; scheduleId: number; employeeId: number }
      | { mode: 'add'; versionId: number; employeeId: number; date: string; shiftTemplateId: number; hours: number }) => (
      input.mode === 'replace'
        ? schedulesApi.update(input.scheduleId, { employee: input.employeeId })
        : schedulesApi.create({
          schedule_version: input.versionId,
          employee: input.employeeId,
          schedule_date: input.date,
          shift_template: input.shiftTemplateId,
          expected_hours: input.hours,
          status: 'assigned',
          notes: '',
        })
    ),
    onSuccess: () => {
      // 人選面板套用後就關閉，且查詢 staleTime=0，下次開啟會重查，不必在此 invalidate
      qc.invalidateQueries({ queryKey: SCHEDULES_KEY })
    },
    onError: (err) => {
      const locked = axios.isAxiosError(err) && err.response?.status === 409
      toast({
        title: '套用失敗',
        description: locked
          ? '已簽核的班表不能修改，請先取消簽核'
          : parseApiErrorMessage(err, '無法套用換班人選'),
        variant: 'destructive',
      })
    },
  })
}

export function useDeriveLegal() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ bVersionId, body }: { bVersionId: number; body?: DeriveLegalRequest }) =>
      scheduleVersionsApi.deriveLegal(bVersionId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      toast({ title: '產生成功', description: '已產生調整後的排班版本' })
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const status = err.response?.status
        const data = err.response?.data as Record<string, unknown> | undefined
        if (status === 402) {
          toast({ title: '用量上限已滿', description: String(data?.error ?? '月度 token 已用完，請至設定調整上限'), variant: 'destructive' })
          return
        }
        if (status === 409) {
          toast({ title: '無法產生調整版本', description: String(data?.error ?? '勞基法規則無法滿足，請調整人力或規則'), variant: 'destructive' })
          return
        }
      }
      toast({ title: '產生失敗', description: '無法產生調整後的排班版本', variant: 'destructive' })
    },
  })
}

export function useUpdateScheduleVersion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<ScheduleVersionCreateRequest & { status: string }> }) =>
      scheduleVersionsApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
    },
    onError: () => toast({ title: '更新失敗', description: '無法更新版本', variant: 'destructive' }),
  })
}

export function useLLMGenerateSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: LLMScheduleRequest) => aiApi.llmGenerate(data),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: SCHEDULES_KEY })
      qc.invalidateQueries({ queryKey: VERSIONS_KEY })
      const staffingGapCount = result.warnings.filter((warning) =>
        /只排到\s*\d+\/\d+\s*人/.test(warning),
      ).length
      toast({
        title: staffingGapCount > 0 ? 'AI 排班完成，但仍有人力缺口' : 'AI 排班完成',
        description: `新增 ${result.created_count} 筆班次${result.rejected_count ? `，略過 ${result.rejected_count} 筆` : ''}${staffingGapCount > 0 ? `，尚有 ${staffingGapCount} 項最低人力未滿足` : ''}`,
        variant: staffingGapCount > 0 ? 'destructive' : 'default',
      })
    },
    onError: (error) => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      if (isShiftPlanRequiredError(error)) {
        toast({
          title: '請先設定每日班別',
          description: '這張班表（或所選期間）還沒有設定每天開哪些班、各需幾人，AI 無法排班。請按「每日班別」完成設定。',
          variant: 'destructive',
        })
        return
      }
      const fallback = status === 402
        ? '本月 AI 用量已達上限'
        : status === 409
          ? '此版本已鎖定，請先取消簽核'
          : status === 502
            ? '模型目前忙碌或呼叫失敗，請稍後重試'
            : status === 503
              ? '後端尚未設定 LLM API key'
              : '無法完成 AI 排班'
      toast({ title: 'AI 排班失敗', description: parseApiErrorMessage(error, fallback), variant: 'destructive' })
    },
  })
}

export function useRestQuota(params: AIRestQuotaRequest | undefined, enabled = true) {
  return useQuery({
    queryKey: ['aiRestQuota', params],
    queryFn: () => aiApi.restQuota(params!),
    enabled: enabled && !!params?.period_start && !!params?.period_end,
    staleTime: 30_000,
  })
}

/** 後端 400 `shift_plan_required`：版本或所選期間沒有任何每日班別計畫 */
export function isShiftPlanRequiredError(error: unknown) {
  if (!axios.isAxiosError(error)) return false
  const data = error.response?.data as { code?: unknown } | undefined
  return error.response?.status === 400 && data?.code === 'shift_plan_required'
}

// ===== 每日班別計畫 =====

export function useShiftPlan(versionId: number | undefined) {
  return useQuery({
    queryKey: [...SHIFT_PLAN_KEY, versionId],
    queryFn: () => scheduleVersionsApi.getShiftPlan(versionId!),
    enabled: !!versionId,
  })
}

/** 寫入後直接把回傳的計畫放進快取；期間可能被撐大，版本列表也一併刷新 */
function onShiftPlanSaved(qc: QueryClient, versionId: number, plan: ShiftPlan) {
  qc.setQueryData([...SHIFT_PLAN_KEY, versionId], plan)
  qc.invalidateQueries({ queryKey: VERSIONS_KEY })
}

function shiftPlanErrorToast(err: unknown) {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined
  toast({
    title: '每日班別儲存失敗',
    description: status === 409
      ? '已簽核版本的每日班別為唯讀，請先取消簽核。'
      : parseApiErrorMessage(err, '無法儲存每日班別'),
    variant: 'destructive',
  })
}

export function useApplyShiftPlanTemplate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ versionId, data }: { versionId: number; data: ShiftPlanApplyTemplateRequest }) =>
      scheduleVersionsApi.applyShiftPlanTemplate(versionId, data),
    onSuccess: (plan, { versionId }) => onShiftPlanSaved(qc, versionId, plan),
    onError: shiftPlanErrorToast,
  })
}

export function useCopyShiftPlanFrom() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ versionId, data }: { versionId: number; data: ShiftPlanCopyFromRequest }) =>
      scheduleVersionsApi.copyShiftPlanFrom(versionId, data),
    onSuccess: (plan, { versionId }) => onShiftPlanSaved(qc, versionId, plan),
    onError: shiftPlanErrorToast,
  })
}

export function useReplaceShiftPlanDay() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ versionId, data }: { versionId: number; data: ShiftPlanDayRequest }) =>
      scheduleVersionsApi.replaceShiftPlanDay(versionId, data),
    onSuccess: (plan, { versionId }) => onShiftPlanSaved(qc, versionId, plan),
    onError: shiftPlanErrorToast,
  })
}
