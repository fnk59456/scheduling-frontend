/** 員工表單可以直接顯示在欄位下方的錯誤 */
export type EmployeeFieldErrors = Partial<Record<'email' | 'employee_id' | 'hire_date' | 'organization', string>>

const translations: Record<string, string> = {
  'A user with this email already exists.': '這個 Email 已經有人使用，請換一個或留空。',
  'Enter a valid email address.': 'Email 格式不正確。',
}

function firstMessage(value: unknown): string | undefined {
  if (typeof value === 'string') return translations[value] ?? value
  if (Array.isArray(value)) return firstMessage(value[0])
  return undefined
}

/** 從後端 400 回應取出欄位錯誤；不是欄位錯誤（或不是 400）就回空物件，由 toast 顯示 */
export function employeeFieldErrors(error: unknown): EmployeeFieldErrors {
  const response = (error as { response?: { status?: number; data?: unknown } } | null)?.response
  if (response?.status !== 400 || !response.data || typeof response.data !== 'object') return {}
  const data = response.data as Record<string, unknown>
  const user = data.user && typeof data.user === 'object' ? data.user as Record<string, unknown> : {}
  const result: EmployeeFieldErrors = {}
  const entries = { email: user.email, employee_id: data.employee_id, hire_date: data.hire_date, organization: data.organization }
  for (const [key, value] of Object.entries(entries)) {
    const message = firstMessage(value)
    if (message) result[key as keyof EmployeeFieldErrors] = message
  }
  return result
}

/** toast 用：有欄位錯誤就只講中文訊息，不帶 `user: email:` 這種欄位路徑 */
export function employeeFieldErrorSummary(error: unknown) {
  return Object.values(employeeFieldErrors(error)).join('；') || null
}
