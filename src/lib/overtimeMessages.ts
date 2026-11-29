/** 計算加班的提示文案；200（已算過）時說明沿用既有紀錄，而不是「已產生」 */
export function overtimeCalculationToast(count: number, alreadyCalculated: boolean) {
  if (alreadyCalculated && count > 0) {
    return {
      title: '已經計算過',
      description: `這筆出勤已經計算過，沿用既有的 ${count} 筆加班紀錄`,
    }
  }
  return count > 0
    ? { title: '計算完成', description: `已產生 ${count} 筆加班紀錄` }
    : { title: '無需建立加班紀錄', description: '此筆出勤沒有超出排定工時。' }
}
