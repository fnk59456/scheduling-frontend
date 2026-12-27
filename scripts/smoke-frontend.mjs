import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const schedules = read('src/pages/schedules/SchedulesPage.tsx')
const compliancePanel = read('src/pages/schedules/ComplianceResultsPanel.tsx')
const complianceLib = read('src/lib/scheduleCompliance.ts')
const approval = read('src/pages/schedules/ApprovalScheduleSummaryPage.tsx')
const employeeForm = read('src/pages/employees/EmployeeFormDialog.tsx')
const replacementDialog = read('src/pages/schedules/ReplacementCandidatesDialog.tsx')
const scheduleHooks = read('src/hooks/useSchedules.ts')
const overtimeApi = read('src/api/endpoints/overtime.ts')
const overtimeHooks = read('src/hooks/useOvertime.ts')
const issueTooltip = read('src/pages/schedules/ScheduleIssueTooltip.tsx')
const rosterInsights = read('src/lib/rosterInsights.ts')
const employeesPage = read('src/pages/employees/EmployeesPage.tsx')
const employeeTypes = read('src/types/employee.ts')
const dashboardHook = read('src/hooks/useDashboard.ts')
const dashboard = read('src/pages/DashboardPage.tsx')

const checks = [
  ['簽核總表使用員工編號自然排序', approval.includes("localeCompare(b.employee_id, 'zh-TW', { numeric: true })")],
  ['民國年只轉換 1–150 年', employeeForm.includes('year < 1 || year > 150')],
  ['到職日提示預留固定高度', employeeForm.includes('min-h-9 text-xs')],
  ['拖曳模式預設為移動', schedules.includes("useState<'move' | 'copy'>('move')")],
  ['複製模式建立新班次', schedules.includes("if (dragMode === 'copy')") && schedules.includes('await schedulesApi.create')],
  ['移動模式更新原班次', schedules.includes('await schedulesApi.update(src.id')],
  ['複製模式不複製備註', schedules.includes("status: 'assigned'") && schedules.includes("notes: ''")],
  ['合規違規以陣列保留同格多筆', schedules.includes('map.set(key, [...(map.get(key) ?? []), v])')],
  ['班表提供違規與提醒篩選', schedules.includes('僅看違規') && schedules.includes('僅看提醒')],
  ['班次卡顯示問題數量', schedules.includes('>!{issues.length}</span>')],
  ['班次詳情提供合規診斷', schedules.includes('班次合規診斷')],
  ['合規抽屜提供範圍、分類與逐筆班表定位', ['整個檢查範圍', '人力異常', 'onNavigate(target)'].every((marker) => compliancePanel.includes(marker))],
  ['所有交辦的合規規則都有固定說明', [
    'max_daily_hours', 'max_daily_total_hours', 'min_rest_hours', 'max_weekly_hours',
    'max_consecutive_days', 'weekly_rest_days', 'holiday_scheduling',
    'holiday_work_refused', 'org_closed_day', 'female_night_shift',
    'max_monthly_overtime_hours', 'min_break_minutes',
  ].every((rule) => complianceLib.includes(`${rule}: {`))],
  // ===== 2026-11-30 換班推薦人選 =====
  ['換班人選查詢不快取', scheduleHooks.includes('replacementCandidates') && scheduleHooks.includes('staleTime: 0')],
  ['換人走 PATCH employee、加人走 POST', scheduleHooks.includes('schedulesApi.update(input.scheduleId, { employee: input.employeeId })')
    && scheduleHooks.includes("status: 'assigned'")],
  ['套用遇到 409 顯示已簽核提示', scheduleHooks.includes('已簽核的班表不能修改，請先取消簽核')],
  ['人選分三段且不重排', ['推薦', '可以排，但要留意', '不建議'].every((marker) => replacementDialog.includes(marker))
    && !/candidates[^\n]*\.sort\(/.test(replacementDialog)],
  ['不建議預設收合、選了要確認', replacementDialog.includes('useState(false)') && replacementDialog.includes('仍要排入')],
  ['非草稿版本不顯示套用按鈕', replacementDialog.includes("version_status === 'draft'")],
  ['可加查其他分店', replacementDialog.includes('也看其他分店的人') && replacementDialog.includes('include_other_branches: true') && replacementDialog.includes('version_branch != null')],
  ['三個入口都有', schedules.includes('openReplacement({ schedule: editingSchedule.id })')
    && compliancePanel.includes('找人補班') && schedules.includes('openCoverageReplacement(item)')],
  ['套用後重跑合規檢查', schedules.includes('refreshAfterReplacement')],
  // ===== 2026-11-28 加班重複計算 =====
  ['加班計算回傳是否已算過', overtimeApi.includes('alreadyCalculated: response.status === 200')],
  ['加班提示依狀態分流', overtimeHooks.includes('overtimeCalculationToast(records.length, alreadyCalculated)')],
  // ===== 合規補強（參考競品） =====
  ['班次卡滑過顯示問題', issueTooltip.includes('點一下查看處理建議') && schedules.includes('<ScheduleIssueTooltip')],
  ['合規面板可重新檢查與下載', compliancePanel.includes('重新檢查') && compliancePanel.includes('下載錯誤訊息')],
  // ===== 2026-12 競品對照第一批 =====
  ['班表可搜尋員工', schedules.includes('搜尋員工姓名、編號或職位') && schedules.includes('visibleEmployees.map((e)')],
  ['定位問題前清除搜尋', schedules.includes("setEmployeeQuery('')")],
  ['班表有每日人數列', schedules.includes('當日人數') && schedules.includes('buildDailyHeadcount')],
  // ===== 2026-12-26 員工帳號、密碼改由後端處理 =====
  ['員工表單不送帳號密碼', !/username|password/.test(employeeForm) && employeeForm.includes('Email（選填）')],
  ['員工請求型別沒有密碼', !employeeTypes.includes('password')],
  ['員工搜尋不比對內部帳號', !employeesPage.includes('user.username') && !schedules.includes('user.username')],
  ['員工表單錯誤顯示在欄位下方', ['email', 'employee_id', 'hire_date', 'organization'].every((key) => employeeForm.includes(`{fieldErrors.${key}}`))],
  ['存不進去的人選沒有套用按鈕', replacementDialog.includes('candidate.assignable !== false')],
  ['其他分店開關跟著回應', replacementDialog.includes('checked={data.include_other_branches}')],
  ['儀表板全機構與分店班表不重複計算', dashboardHook.includes('dropOverlappingSchedules(')],
  // ===== 2026-12 儀表板改用真實資料 =====
  ['儀表板不再使用假資料', !/mock|NT\$ 23,480|2026\/W17|台北中山店/.test(dashboard)],
  ['儀表板資料走 hook', dashboard.includes('useDashboardData(now)') && !dashboard.includes('apiClient')],
  ['儀表板依角色顯示（員工看不到主管資料、加班限管理者）', dashboard.includes('!isSupervisor ?') && dashboard.includes('...(isManager ?')],
  ['儀表板未打卡只算已開班', dashboard.includes('summarizeTodayAttendance')],
  ['例假／休息日推算並標示為推算', rosterInsights.includes('inferWeeklyDaysOff') && schedules.includes('（推算）')],
]

let failed = 0
for (const [name, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`)
  if (!passed) failed += 1
}

if (failed > 0) {
  console.error(`\n${failed} 項 smoke check 失敗`)
  process.exit(1)
}

console.log(`\n${checks.length} 項 smoke check 全部通過`)
