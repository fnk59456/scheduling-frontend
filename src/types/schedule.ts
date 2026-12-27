export type ScheduleVersionType = 'legal' | 'actual'
export type ScheduleVersionStatus = 'draft' | 'published' | 'approved' | 'archived'

export interface ScheduleVersion {
  id: number
  organization: number
  organization_name: string
  branch: number | null
  branch_name: string | null
  version_label: string
  version_type: ScheduleVersionType
  version_type_display: string
  period_start: string
  period_end: string
  status: ScheduleVersionStatus
  status_display: string
  approved_by: number | null
  approved_at: string | null
  created_by: number | null
  schedule_count: number
  derived_from: number | null
  created_at: string
  updated_at: string
}

export interface ScheduleVersionCreateRequest {
  organization: number
  branch?: number | null
  version_label: string
  version_type: ScheduleVersionType
  period_start?: string
  period_end?: string
}

export type ScheduleStatus = 'draft' | 'assigned' | 'confirmed' | 'completed' | 'cancelled' | 'leave'

export interface ScheduleEmployeeLite {
  id: number
  employee_id: string
  user_name: string
  user_email: string
  position: string
  branch_name: string
  is_active: boolean
}

export interface ScheduleShiftTemplateLite {
  id: number
  name: string
  start_time: string
  end_time: string
  duration_hours: number
}

export interface Schedule {
  id: number
  schedule_version: number
  employee: ScheduleEmployeeLite
  shift_template: ScheduleShiftTemplateLite
  schedule_date: string
  expected_hours: string
  status: ScheduleStatus
  status_display: string
  notes: string
  created_at: string
  updated_at: string
}

export interface ScheduleCreateRequest {
  schedule_version: number
  employee: number
  shift_template: number
  schedule_date: string
  expected_hours?: number
  status?: ScheduleStatus
  notes?: string
}

export interface ScheduleUpdateRequest {
  employee?: number
  shift_template?: number
  schedule_date?: string
  expected_hours?: number
  status?: ScheduleStatus
  notes?: string
}

export type ScheduleChangeType = 'substitute' | 'split' | 'transfer' | 'cancel' | 'modify'

export interface ScheduleChange {
  id: number
  schedule: number
  change_type: ScheduleChangeType
  change_type_display: string
  original_employee: number | null
  replacement_employee: number | null
  reason: string
  changed_by: number | null
  changed_at: string
  approved_by: number | null
  approved_at: string | null
}

export type ScheduleOverlapDecisionType = 'select' | 'coexist'

export interface ScheduleOverlapDecision {
  id: number
  conflict_key: string
  organization: number
  branch: number | null
  version_type: ScheduleVersionType
  employee: number
  schedule_date: string
  schedule_ids: number[]
  decision: ScheduleOverlapDecisionType
  selected_schedule_ids: number[]
  comment: string
  decided_by: number | null
  decided_by_name: string
  decided_at: string
  created_at: string
}

export interface ApprovedTimelineConflict {
  conflict_key: string
  starts_at: string
  ends_at: string
  employee_id: number
  schedule_ids: number[]
  schedules: Schedule[]
  decision: ScheduleOverlapDecision | null
}

export interface ApprovedTimelineResponse {
  versions: ScheduleVersion[]
  schedules: Schedule[]
  conflicts: ApprovedTimelineConflict[]
  unresolved_conflict_count: number
}

export interface ScheduleDayOverviewVersion {
  id: number
  version_label: string
  version_type: ScheduleVersionType
  status: ScheduleVersionStatus
  branch: number | null
  branch_name: string | null
  period_start: string
  period_end: string
}

export interface ScheduleDayOverviewEntry {
  version: ScheduleDayOverviewVersion
  schedules: Schedule[]
}

export interface ScheduleDayOverviewResponse {
  date: string
  entries: ScheduleDayOverviewEntry[]
}

// ===== 合規檢查 (POST /schedules/versions/{id}/check-compliance/) =====

export type ComplianceSeverity = 'hard' | 'soft'

export interface ComplianceViolation {
  rule: string
  rule_label: string
  severity: ComplianceSeverity
  employee_pk: number
  employee_code: string
  employee_name: string
  schedule_date: string
  shift_template_id: number | null
  related_dates: string[]
  detail: Record<string, unknown>
}

export interface CheckComplianceRequest {
  rules?: Record<string, number>
  soft_rule_types?: string[]
}

export interface CheckComplianceResult {
  schedule_version_id: number
  rules_applied: Record<string, number>
  soft_rule_types: string[]
  total_count: number
  summary_by_rule: Record<string, number>
  violations: ComplianceViolation[]
  coverage: StaffingCoverage[]
  coverage_summary: { under: number; over: number; ok: number }
}

export interface StaffingCoverage {
  date: string
  shift_template_id: number | null
  shift_name: string | null
  required_min: number
  required_max: number | null
  assigned: number
  status: 'ok' | 'under' | 'over'
  /** plan＝每日班別計畫；unplanned＝計畫沒開卻有人；rule/template 只出現在沒有計畫的舊版本 */
  source: 'plan' | 'unplanned' | 'rule' | 'template'
}

// ===== 換班推薦人選 (GET /schedules/versions/{id}/replacement-candidates/，2026-11-30) =====

export interface ReplacementIssue {
  code: string
  /** 後端已組好、可直接顯示的中文句子 */
  message: string
}

export interface ReplacementEmployee {
  id: number
  employee_id: string
  name: string
  position: string
  branch: number | null
  branch_name: string | null
  contract_type: string
  pay_type: 'monthly' | 'hourly'
}

export type ReplacementCandidateStatus = 'recommended' | 'warning' | 'blocked'

export interface ReplacementCandidate {
  employee: ReplacementEmployee
  status: ReplacementCandidateStatus
  /** false = 已經排在這個班，存不進去，不要給套用按鈕 */
  assignable: boolean
  /** 只用來排序，不顯示 */
  score: number
  same_branch: boolean
  blockers: ReplacementIssue[]
  warnings: ReplacementIssue[]
  reasons: string[]
  new_violations: ComplianceViolation[]
  week_hours_before: number
  week_hours_after: number
  agreed_hours_per_week: number
  same_day_shifts: { shift_template_id: number; name: string; start_time: string; end_time: string }[]
}

export type ReplacementCandidatesParams =
  | { schedule: number; include_other_branches?: boolean }
  | { date: string; shift_template: number; employee?: number; include_other_branches?: boolean }

export interface ReplacementCandidatesResponse {
  schedule_version_id: number
  version_status: ScheduleVersionStatus
  date: string
  /** 0 = 週一 */
  weekday: number
  mode: 'replace' | 'add'
  scope: 'branch' | 'organization'
  /** 班表綁的分店；null = 班表本來就是全機構 */
  version_branch: number | null
  /** 這次回應有沒有把其他分店的人也列進來 */
  include_other_branches: boolean
  shift: {
    id: number
    name: string
    start_time: string
    end_time: string
    hours: number
    required_certifications: { id: number; name: string }[]
  }
  replacing: null | {
    employee: ReplacementEmployee
    schedule_id: number
    resolves: (ComplianceViolation & { message: string })[]
    remaining_count: number
  }
  coverage: {
    /** null = 這張班表沒有每日班別計畫 */
    planned: boolean | null
    required_min: number | null
    required_max: number | null
    assigned: number
    assigned_after: number
  }
  cell_notes: { code: string; severity: ComplianceSeverity; message: string }[]
  summary: { recommended: number; warning: number; blocked: number; total: number }
  /** 後端已排好順序，前端不要重排 */
  candidates: ReplacementCandidate[]
}

// ===== 每日班別計畫 (GET/PUT /schedules/versions/{id}/shift-plan/，2026-10-31) =====

/** 星期範本鍵：'0'＝週一 … '6'＝週日 */
export type ShiftPlanWeekdayKey = '0' | '1' | '2' | '3' | '4' | '5' | '6'

/** 寫入用；後端回傳的範本以 shift_template_id 表示班別 */
export interface ShiftPlanEntry {
  shift_template?: number
  shift_template_id?: number
  min_staff: number
  max_staff?: number | null
}

export type ShiftPlanTemplate = Partial<Record<ShiftPlanWeekdayKey, ShiftPlanEntry[]>>

export interface ShiftPlanRow {
  date: string
  shift_template: number
  shift_name: string
  min_staff: number
  max_staff: number | null
}

export interface ShiftPlan {
  schedule_version: number
  period_start: string
  period_end: string
  template: ShiftPlanTemplate
  rows: ShiftPlanRow[]
  summary: {
    rows: number
    days_planned: number
    days_in_period: number
    days_without_plan: number
  }
}

export interface ShiftPlanApplyTemplateRequest {
  template: ShiftPlanTemplate
  period_start?: string
  period_end?: string
  overwrite?: boolean
}

export interface ShiftPlanCopyFromRequest {
  source_version_id: number
  period_start?: string
  period_end?: string
  overwrite?: boolean
}

export interface ShiftPlanDayRequest {
  date: string
  shifts: ShiftPlanEntry[]
}

// ===== 派生 A (POST /schedules/versions/{B_id}/derive-legal/) =====

export interface DeriveLegalRequest {
  today?: string
  time_decay_n?: number
  drift_weight?: number
  constraints?: Record<string, number>
  soft_rule_types?: string[]
  label?: string
  consume_token?: boolean
}

export interface DeriveLegalDiffSummary {
  cells_in_b: number
  cells_in_a: number
  cells_unchanged: number
  cells_removed_from_b: number
  cells_added_in_a: number
}

export interface DeriveLegalCellDiff {
  employee_id: number
  date: string
  shift_id: number
}

export interface DeriveLegalBilling {
  billing_mode: string
  tokens_charged: number
  period_usage_after: number
}

export interface DeriveLegalResult {
  legal_version_id: number
  derived_from_id: number
  diff_summary: DeriveLegalDiffSummary
  removed_cells: DeriveLegalCellDiff[]
  added_cells: DeriveLegalCellDiff[]
  billing?: DeriveLegalBilling
}

// 402 月度上限已滿
export interface BillingCapExceededError {
  error: string
  billing_mode?: string
  tokens_required?: number
  current_period_tokens?: number
  projected_period_tokens?: number
  monthly_cap_tokens?: number
}

// ===== 版本比對 (後端 2026-04 修正：differences 從永遠空陣列 → 真實差異) =====
// 同 (employee_id, schedule_date, shift_template_id) 下，
// expected_hours / status / notes 不同時會出現在 differences 陣列。

export interface ScheduleDifference {
  key: string // "employeeId_date_shiftTemplateId"
  version1: Schedule
  version2: Schedule
}

export interface ScheduleCompareResult {
  version1: ScheduleVersion
  version2: ScheduleVersion
  only_in_version1: string[]
  only_in_version2: string[]
  differences: ScheduleDifference[]
}

