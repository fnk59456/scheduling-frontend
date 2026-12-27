// 後端 API 契約 smoke：確認前端依賴的回應形狀還成立（換班推薦人選、加班重複計算）。
// 只打本機或測試環境；帳密從環境變數讀，不寫在檔案裡。
//
//   SMOKE_USERNAME=... SMOKE_PASSWORD=... npm run smoke:api
//   SMOKE_API_BASE   預設 http://localhost:8000/api
//   SMOKE_ALLOW_WRITES=1  才會呼叫加班計算（會在資料庫建立加班紀錄）

const base = (process.env.SMOKE_API_BASE || 'http://localhost:8000/api').replace(/\/$/, '')
const { SMOKE_USERNAME: username, SMOKE_PASSWORD: password } = process.env
const allowWrites = process.env.SMOKE_ALLOW_WRITES === '1'

if (!username || !password) {
  console.error('請設定 SMOKE_USERNAME 與 SMOKE_PASSWORD（用本機 seed 帳號）')
  process.exit(2)
}

let token = ''
const call = async (method, path, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Token ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  return { status: response.status, data: text ? JSON.parse(text) : null }
}

const results = []
const check = (name, passed, detail = '') => results.push({ name, passed: Boolean(passed), detail })
const skip = (name, reason) => results.push({ name, passed: true, detail: `略過：${reason}` })

const login = await call('POST', '/auth/login/', { username, password })
token = login.data?.token ?? ''
check('登入取得 Token', login.status === 200 && token)
if (!token) { report(); process.exit(1) }

// ===== 換班推薦人選 =====
const versions = (await call('GET', '/schedules/versions/?status=draft')).data?.results ?? []
let version = null
let schedule = null
for (const item of versions) {
  const list = (await call('GET', `/schedules/schedules/?version=${item.id}`)).data?.results ?? []
  const working = list.find((row) => !['leave', 'cancelled'].includes(row.status))
  if (working) { version = item; schedule = working; break }
}

if (!schedule) {
  skip('換班推薦人選', '沒有含班次的草稿版本')
} else {
  const rank = { recommended: 0, warning: 1, blocked: 2 }
  const replace = await call('GET', `/schedules/versions/${version.id}/replacement-candidates/?schedule=${schedule.id}`)
  const r = replace.data ?? {}
  check('換人：200 且 mode=replace', replace.status === 200 && r.mode === 'replace', `status ${replace.status}`)
  check('換人：replacing.schedule_id 指向原班次', r.replacing?.schedule_id === schedule.id)
  check('換人：原本的人不在人選裡', !(r.candidates ?? []).some((c) => c.employee.id === schedule.employee.id))
  check('人選依 recommended → warning → blocked 排序',
    (r.candidates ?? []).every((c, i, all) => i === 0 || rank[all[i - 1].status] <= rank[c.status]))
  check('summary 筆數與清單一致', ['recommended', 'warning', 'blocked'].every(
    (status) => r.summary?.[status] === (r.candidates ?? []).filter((c) => c.status === status).length,
  ) && r.summary?.total === (r.candidates ?? []).length)
  check('blocked 都有 blockers、warning 都有 warnings',
    (r.candidates ?? []).every((c) => (c.status !== 'blocked' || c.blockers.length > 0) && (c.status !== 'warning' || c.warnings.length > 0)))
  check('blockers／warnings 都是 {code, message} 且 message 非空',
    (r.candidates ?? []).flatMap((c) => [...c.blockers, ...c.warnings]).every((i) => typeof i.code === 'string' && i.message))
  check('人選帶本週工時數字', (r.candidates ?? []).every((c) => typeof c.week_hours_before === 'number' && typeof c.week_hours_after === 'number'))
  check('人選帶 assignable，回應帶 version_branch／include_other_branches', (r.candidates ?? []).every((c) => typeof c.assignable === 'boolean')
    && 'version_branch' in r && typeof r.include_other_branches === 'boolean')
  check('shift 帶 hours 供「加人」送 expected_hours', typeof r.shift?.hours === 'number')

  const add = await call('GET', `/schedules/versions/${version.id}/replacement-candidates/?date=${schedule.schedule_date}&shift_template=${schedule.shift_template.id}`)
  check('加人：200、mode=add、replacing=null', add.status === 200 && add.data?.mode === 'add' && add.data?.replacing === null, `status ${add.status}`)
  check('加人：assigned_after = assigned + 1', add.data?.coverage?.assigned_after === add.data?.coverage?.assigned + 1)

  const bad = await call('GET', `/schedules/versions/${version.id}/replacement-candidates/`)
  check('缺參數回 400', bad.status === 400, `status ${bad.status}`)
}

// ===== 加班重複計算 =====
if (!allowWrites) {
  skip('加班重複計算 201 → 200', '沒有設定 SMOKE_ALLOW_WRITES=1')
} else {
  const attendances = (await call('GET', '/attendance/attendances/')).data?.results ?? []
  const done = attendances.find((a) => a.actual_hours !== null && Number(a.actual_hours) > 0)
  if (!done) {
    skip('加班重複計算 201 → 200', '沒有已下班的出勤紀錄')
  } else {
    const first = await call('POST', '/overtime/records/calculate/', { attendance_id: done.id })
    const second = await call('POST', '/overtime/records/calculate/', { attendance_id: done.id })
    check('加班計算第一次 201（或先前已算過則 200）', [200, 201].includes(first.status), `status ${first.status}`)
    if ((second.data ?? []).length > 0) {
      check('重複計算回 200 且沿用同一批紀錄', second.status === 200
        && JSON.stringify(second.data.map((x) => x.id).sort()) === JSON.stringify((first.data ?? []).map((x) => x.id).sort()),
      `status ${second.status}`)
    } else {
      skip('重複計算回 200', '這筆出勤沒有超時，不會產生紀錄')
    }
  }
  const missing = await call('POST', '/overtime/records/calculate/', { attendance_id: 999999999 })
  check('不存在的出勤回 404', missing.status === 404, `status ${missing.status}`)
}

report()
process.exit(results.some((r) => !r.passed) ? 1 : 0)

function report() {
  for (const { name, passed, detail } of results) console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `（${detail}）` : ''}`)
  const failed = results.filter((r) => !r.passed).length
  console.log(failed ? `\n${failed} 項 API smoke 失敗` : `\n${results.length} 項 API smoke 全部通過`)
}
