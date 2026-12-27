import { describe, expect, it } from 'vitest'
import { employeeFieldErrors, employeeFieldErrorSummary } from './employeeFormErrors'

const http = (status: number, data: unknown) => ({ response: { status, data } })

describe('employeeFieldErrors', () => {
  it('Email 重複：對到 email 欄並翻成中文', () => {
    const error = http(400, { user: { email: 'A user with this email already exists.' } })
    expect(employeeFieldErrors(error)).toEqual({ email: '這個 Email 已經有人使用，請換一個或留空。' })
    expect(employeeFieldErrorSummary(error)).not.toContain('user:')
  })

  it('字串或陣列都能讀；其他中文訊息照後端顯示', () => {
    expect(employeeFieldErrors(http(400, {
      employee_id: '這個員工編號在此機構已經存在。',
      hire_date: ['到職日年份請輸入西元年（例如 2021），不是民國年。'],
      organization: '請選擇機構。',
    }))).toEqual({
      employee_id: '這個員工編號在此機構已經存在。',
      hire_date: '到職日年份請輸入西元年（例如 2021），不是民國年。',
      organization: '請選擇機構。',
    })
  })

  it('不是 400、不認得的欄位、網路錯誤都回空，交給 toast', () => {
    expect(employeeFieldErrors(http(500, { employee_id: 'x' }))).toEqual({})
    expect(employeeFieldErrors(http(400, { detail: 'nope' }))).toEqual({})
    expect(employeeFieldErrors(new Error('Network Error'))).toEqual({})
    expect(employeeFieldErrorSummary(null)).toBeNull()
  })
})
