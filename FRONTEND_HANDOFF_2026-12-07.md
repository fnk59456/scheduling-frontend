# 前端交接（2026-12-07）— 換班推薦、班表輔助資訊、儀表板真實資料

給後端工程師：前半段說明這幾次前端上線了什麼、用到哪些 API；
後半段「需要後端處理的項目」是這次整理出的待辦與待確認事項，依優先順序排列。

## 交付狀態

| Commit | 內容 |
|---|---|
| `5be1287` | 換班推薦人選、加班重複計算提示、合規 tooltip／重新檢查／下載 |
| `b7bb6f7` | 班表員工搜尋、每日人數列、例假／休息日標示 |
| `02e83e4` | 儀表板改用真實資料 |

- GitHub：已推送至 `fnk59456/scheduling-frontend` 的 `main`
- Firebase Hosting：已部署，正式站 <https://intelligent-scheduling-system.web.app>
- 線上 bundle：`/assets/index-CWZnfjcy.js`
- **這三批前端都只用既有 API，沒有要求新的 endpoint 或 response shape。**
  下方「需要後端處理」是為了讓資料更正確或功能更完整，不是前端上線的前置條件。

---

## 一、前端新增功能

### 1. 換班推薦人選（對應 `FRONTEND_TODO_2026-11-30_REPLACEMENT_CANDIDATES.md`）

- 三個入口：班次編輯對話框「找人換班」、合規面板人力不足列「找人補班」、班表表頭人力不足徽章。
- 呼叫 `GET /api/schedules/versions/{id}/replacement-candidates/`
  - 換人：`?schedule=<id>`；補人：`?date=&shift_template=`
  - 「也看其他分店的人」加上 `include_other_branches=true`
  - 查詢不快取（`staleTime: 0`），每次打開都重抓。
- 人選依後端順序分三段顯示，不重新排序：推薦／可以排但要留意／不建議（預設收合，選了要二次確認）。
- 套用：
  - 換人：`PATCH /api/schedules/schedules/{id}/`，body `{ employee }`
  - 補人：`POST /api/schedules/schedules/`，`status: 'assigned'`、`notes: ''`
  - 遇到 `409 schedule_version_locked` 顯示「已簽核的班表不能修改，請先取消簽核」
  - 非草稿版本只能看、不能套用
- 套用成功後會在背景重跑一次 `check-compliance`，更新班表上的問題標記。

### 2. 加班重複計算提示（對應 `FRONTEND_TODO_2026-11-28.md`）

- `POST /api/overtime/records/calculate/`：前端依 HTTP 狀態碼分流
  - `201`：新算出 N 筆
  - `200`：已經算過，顯示「這筆出勤已經計算過，沿用既有的 N 筆加班紀錄」
- **請維持 201／200 的語意**，前端依賴這個區分。

### 3. 合規檢查補強

- 班次卡滑過會顯示問題摘要 tooltip（點一下看處理建議）。
- 合規面板新增「重新檢查」（重送 `check-compliance`）與「下載錯誤訊息」（前端產生 CSV，UTF-8 BOM，Excel 可直接開）。

### 4. 班表輔助資訊

- **員工搜尋**：週班表可依姓名、員工編號、職位篩選（前端篩選，不打 API）。從合規面板「定位」時會自動清除搜尋。
- **每日人數列**：班表第一列顯示每天上班人數，以及每個班別「已排／需求」。
  - 需求來自既有的每日班別計畫（shift plan）`min_staff`／`max_staff`。
  - 低於需求紅色、超過上限琥珀色，不需要先跑合規檢查。
  - `leave`、`cancelled` 不算人數；同一人一天兩班只算一人。
- **例假／休息日／國定假日標示**：空白格會標示當天類型。
  - 國定假日來自既有的 holiday calendar API。
  - **例假／休息日是前端推算的**（見下方 B3）：該週（週一～週日）最後一個沒排班的日子視為例假、倒數第二個視為休息日；
    整週沒排班不標，請假日不算。畫面上明確標示「（推算）」，並註明正式判定以合規檢查為準。

### 5. 儀表板改用真實資料

原本整頁都是寫死的假資料，現在全部接 API：

| 卡片 | 資料來源 | 權限 |
|---|---|---|
| 在職員工 | `GET /employees/employees/?is_active=true` 的 `count` | 主管以上 |
| 本週班次 | `GET /schedules/schedules/?date_from=&date_to=`（不帶 version，全部分頁抓回）＋ `GET /schedules/versions/` | 主管以上 |
| 今日出勤 | 同上的今日班次 ＋ `GET /attendance/attendances/?date_from=今天&date_to=今天` | 主管以上 |
| 待審請假 | `GET /leaves/requests/?status=pending` | 主管以上 |
| 本月加班費 | `GET /overtime/records/?date_from=月初&date_to=月底`，加總 `hours`、`calculated_amount` | 管理者以上（後端 `IsManager`） |
| 出勤異常 | `GET /attendance/anomalies/?resolved=false` 的 `count` | 主管以上 |

- **本週排班熱力圖**的版本挑選規則（前端邏輯，`src/lib/dashboardSummary.ts`）：
  1. 只看與本週重疊、未封存的版本。
  2. 只要有任何「實際版」本週有班，就只看實際版；否則退回法規版。
  3. 依 `branch` 分組，每組挑一份：本週有班 > 已簽核 > 已發布 > 草稿 > 本週班數多 > 最近更新。
- **今日未打卡**只計「班已經開始」的人，避免早上就把晚班的人算進去。
- **待辦事項**由資料產生：今日未打卡、待簽核草稿（`status=draft` 且還沒結束）、待審請假、出勤異常、本週沒有排班。
- 一般員工登入只顯示打卡／請假入口，不會打主管限定的 API。
- 原本假資料裡的「合規狀態 92%」「本週違規」「調班申請」三項**已拿掉**，因為目前沒有對應的後端資料（見 B4、B6）。

### 6. 測試

- `npm test`：Vitest 單元測試，41 個（推算、人數、儀表板摘要、合規文字、endpoint 契約）。
- `npm run smoke`：34 項功能標記檢查 ＋ 單元測試 ＋ build。
- `npm run smoke:api`：對本機／測試後端檢查 response shape（帳密走環境變數，不進版控）。
  - 加 `SMOKE_ALLOW_WRITES=1` 會實際打 overtime calculate，驗證 201 → 200。
  - **後端改動 response shape 時，建議先跑一次這支。**

---

## 二、需要後端處理的項目

### P1 — 資料正確性（建議優先處理）

#### B1. `OvertimeRecord.calculated_amount` 從來沒有被寫入

- 搜尋整個 `apps/`，`calculated_amount` 只有 model 定義、serializer、admin，**沒有任何地方計算或寫入**。
- 結果：儀表板「本月加班費」永遠是 NT$ 0，旁邊顯示「N 筆未算金額」。
- 建議：在 `OvertimeRecordViewSet._calculate_overtime()`／`_holiday_record()` 建立紀錄時一併計算：
  - 時薪制：時薪 × `hours` × `multiplier`
  - 月薪制：依勞基法以「月薪 ÷ 30 ÷ 8」換算平日每小時工資（或貴方採用的公式）× `hours` × `multiplier`
  - 薪資來源可用有效中的 `EmployeeContract.base_salary`；查不到薪資時維持 `null`，前端會照常顯示「未算金額」。
  - 管理者用 `PATCH` 修改 `multiplier` 時也要重算。
  - 全程用 `Decimal`，不要轉 `float`。

#### B2. 加班計算找班次時沒有限定版本

- `apps/overtime/views.py` `_calculate_overtime()`：

  ```python
  schedule = Schedule.objects.filter(
      employee=attendance.employee,
      schedule_date=attendance.work_date,
  ).first()
  ```

- 同一天同一人在法規版、實際版、草稿版都可能各有一筆班次，`.first()` 會拿到任意一筆，用來比對的「應上班時數」可能來自錯的版本。
- 建議：限定 `schedule_version__version_type='actual'`、`schedule_version__status='approved'`（找不到再依序退回），排除 `leave`／`cancelled`；同一天多班時應加總而不是只取一筆。

### P2 — 讓前端功能更完整

#### B3. 例假／休息日由後端指定

- 現況：`_check_weekly_rest_days()` 只數每個 ISO 週（週一～週日）休幾天，**不指定哪一天是例假、哪一天是休息日**，所以前端只能推算並標「（推算）」。
- 推算的限制：
  - 勞基法上例假與休息日的法律效果不同（例假原則上不得出勤；休息日出勤要另計加班費），推算結果不能當正式依據。
  - 機構若採用變形工時（§30-1 四週、§30 二週／八週），週期不是固定的週一～週日。
- 建議（擇一）：
  - **方案 A（建議）**：新增「例假／休息日指定」資料（例如 `RestDayDesignation(employee, date, kind='regular'|'rest')`），由 AI 排班產生、主管可調整；合規檢查改依指定判斷「例假出勤＝硬性違規、休息日出勤＝提醒＋加班費」。
  - **方案 B**：保留現有計數邏輯，但在 `check-compliance` 回傳或新增 `GET /schedules/versions/{id}/rest-days/`，回傳後端判定的每人每週例假／休息日。
  - 另外建議在 `OrgComplianceSettings` 加上工時制度（一般／二週／四週／八週變形）與週期起算日。
- 後端提供後，前端會改讀後端資料並拿掉「（推算）」。

#### B4. 不用重跑就能讀到合規結果

- 現況：合規結果只有 `POST check-compliance` 時即時算出，沒有保存，所以儀表板無法顯示「本週違規 N 筆」（已從儀表板移除）。
- 建議：在 `ScheduleVersion` 保存最近一次檢查的摘要（`last_compliance_checked_at`、hard／soft／人力不足筆數），或提供 `GET /schedules/versions/{id}/compliance-summary/`。
  - 班次異動後摘要應標為過期（例如回傳 `is_stale: true`），前端會提示「班表已異動，請重新檢查」。

#### B5. 分頁大小／儀表板彙總（效能）

- 全域 `PAGE_SIZE = 20`，且沒有開 `page_size_query_param`。
- 儀表板抓一週班次時要逐頁抓：50 人的機構一週約 350 筆，就是 18 個請求；週班表、合規、匯出也有同樣情況。
- 建議（擇一或都做）：
  - **快速改善**：自訂 pagination class，開放 `page_size_query_param='page_size'`，上限例如 500。前端會在 `fetchAllPages` 帶上 `page_size`。
  - **進一步**：新增 `GET /api/dashboard/summary/`，一次回傳上表各卡片的數字（前端目前打 7 支 API）。

#### B6. 調班申請（產品決策）

- 舊儀表板假資料有「3 筆調班申請」，但後端沒有調班／換班申請的 model 與 API，已從儀表板移除。
- 如果產品要做員工自助換班（員工 A 申請與 B 互換 → 主管核准），需要後端新增申請流程；可以沿用換班推薦的 `replacement-candidates` 判斷資格。
- 請跟 PM 確認是否排進後續版本。

### P3 — 需要後端確認的規則

| # | 問題 | 前端目前的做法 |
|---|---|---|
| C1 | `ScheduleVersion.branch = null` 代表「全機構」還是「未指定分店」？ | 視為一個獨立分組。若 `null` 其實涵蓋所有分店，儀表板可能把同一人同時列在全機構版與分店版。 |
| C2 | `published`（已發布）在流程中何時使用？是否也算「待簽核」？ | 只把 `draft` 且還沒結束的版本算成「待簽核草稿」。 |
| C3 | 加班紀錄 API 是 `IsManager`，督導（supervisor）看不到。這是預期的嗎？ | 儀表板對 supervisor 隱藏「本月加班費」卡片。 |
| C4 | 出勤異常沒有日期篩選，`resolved=false` 會包含很久以前的未處理異常。是否要加 `date_from`／`date_to`？ | 顯示所有未處理異常的總數。 |

---

## 三、相關檔案（前端）

- `src/lib/rosterInsights.ts`：例假／休息日推算、每日人數、員工搜尋比對
- `src/lib/dashboardSummary.ts`：儀表板版本挑選、今日出勤、加班加總、熱力圖
- `src/hooks/useDashboard.ts`：儀表板的 API 查詢（query key 沿用各功能頁前綴，其他頁面異動後會一起刷新）
- `src/pages/DashboardPage.tsx`、`src/pages/schedules/SchedulesPage.tsx`
- `src/pages/schedules/ReplacementCandidatesDialog.tsx`、`ComplianceResultsPanel.tsx`
- `scripts/smoke-frontend.mjs`、`scripts/smoke-api.mjs`
