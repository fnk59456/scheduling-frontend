import { describe, expect, it } from 'vitest'
import type { ReplacementCandidate, ReplacementCandidatesResponse } from '@/types/schedule'
import { replacementSuccessToast } from './replacementMessages'

const data = (mode: 'replace' | 'add') => ({
  mode,
  date: '2026-11-04',
  shift: { name: '早班' },
  replacing: mode === 'replace' ? { employee: { name: '林小華', employee_id: '3' } } : null,
}) as ReplacementCandidatesResponse

const candidate = (patch: Partial<ReplacementCandidate> = {}) => ({
  employee: { name: '王小美', employee_id: '7', branch_name: '總部' },
  same_branch: true,
  warnings: [],
  ...patch,
}) as ReplacementCandidate

describe('replacementSuccessToast', () => {
  it('換人', () => {
    expect(replacementSuccessToast(data('replace'), candidate())).toEqual({
      title: '已換成 王小美', description: '11/04 早班：林小華 → 王小美',
    })
  })

  it('加人只寫日期與班別', () => {
    expect(replacementSuccessToast(data('add'), candidate())).toEqual({ title: '已排入 王小美', description: '11/04 早班' })
  })

  it('只帶第一則提醒；其他分店的人最後多一行', () => {
    const result = replacementSuccessToast(data('add'), candidate({
      same_branch: false,
      warnings: [{ code: 'a', message: '第一則' }, { code: 'b', message: '第二則' }],
    }))
    expect(result.description.split('\n')).toEqual([
      '11/04 早班', '提醒：第一則', '王小美 是其他分店（總部）的員工，不會出現在這張班表的員工列',
    ])
  })
})
