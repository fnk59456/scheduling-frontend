import type { ReplacementCandidate, ReplacementCandidatesResponse } from '@/types/schedule'

function displayName(employee: { name: string; employee_id: string }) {
  return employee.name || employee.employee_id
}

/** 套用成功的提示（iOS／Android／網頁三個平台文案一致；每行一件事） */
export function replacementSuccessToast(
  data: Pick<ReplacementCandidatesResponse, 'mode' | 'date' | 'shift' | 'replacing'>,
  candidate: Pick<ReplacementCandidate, 'employee' | 'warnings' | 'same_branch'>,
) {
  const name = displayName(candidate.employee)
  const isReplace = data.mode === 'replace' && !!data.replacing
  const [, month, day] = data.date.split('-')
  const cell = `${month}/${day} ${data.shift.name}`
  const lines = [isReplace ? `${cell}：${displayName(data.replacing!.employee)} → ${name}` : cell]
  if (candidate.warnings.length > 0) lines.push(`提醒：${candidate.warnings[0].message}`)
  if (!candidate.same_branch) {
    const branch = candidate.employee.branch_name ? `（${candidate.employee.branch_name}）` : ''
    lines.push(`${name} 是其他分店${branch}的員工，不會出現在這張班表的員工列`)
  }
  return { title: `${isReplace ? '已換成' : '已排入'} ${name}`, description: lines.join('\n') }
}
