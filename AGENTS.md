# 潮汐 AI 排軸入口

## 啟動求解器前先套用

先執行 `node tools/tide.cjs status` 和 `node tools/tide.cjs loop-status --brief`。**新搜尋預設全隊只有主輸出的一件「毒蛇之手」24 分。只有使用者明確授權本次縮短回合時，才可改用三件 24。** 停滯再久也不得自行升裝。純輔助魔獸裝維持固定分數。一般盔甲、頭盔和其他一般裝備均 23。

202612水會戰王的 `loop` 和 `hunt` 支援下列配裝。分數順序固定為武器／毒蛇之手／手部。

| 使用情境 | 啟動參數 | 主輸出 | 次輸出 | 查榜 |
|---|---|---|---|---|
| 一般新搜尋 | `--gear ring24` | 23/24/23 | 23/23/23 | `best --target 13 --tier primary` |
| 已明確授權 T13 主輸出武器、毒蛇、手部 24 | `--gear main24` | 24/24/24 | 23/23/23 | `best --target 13 --tier main24` |
| 已明確授權 T13 所有輸出或雙輸出各三件 24 | `--gear all24` | 24/24/24 | 24/24/24 | `best --target 13 --tier all24` |
| 同回合刷新完整紀錄 | `--gear locked` | 依有效紀錄 | 依有效紀錄 | `status.current` |

單一主輸出首次會比較兩個位置。各模式分開選種、去重與計算停滯。使用者說「所有輸出」時選 `all24`，限本期第 7、8 格兩名輸出。沿用符合條件的舊軸與指紋，資料庫 tier 仍為 both。舊 both 還包含升裝輔助，不能只用 tier 判斷。驗收必須看到 gear=all24，且 loadout.main、secondary 均為 24/24/24。自動介入與手動實驗後恢復搜尋都要保留這個模式。

已有同回合完整紀錄時省略 gear 自動鎖定。R16 只有面板，無法用 locked 還原原裝，禁止私自改用對照軸。新王試組與復刻回到單毒蛇。除使用者指定原軸續搜或核對舊軸，新搜尋不帶舊 seeds。

**啟動驗收** 先核對原線。若正在執行且條件不同，使用者授權切換後先 `loop-stop --target 13` 並等 running=false。依要求把 gear 實際寫進命令，含實驗後恢復搜尋。等 `loop-status --target 13 --brief` 顯示本次 running、workers、gear 和解碼後的 loadout.main、secondary，首批完成再核對完整狀態中的 last.workers、last.best 和 loadout。啟動中尚無 loadout 不能宣稱已套用。若不符，立即停本線並報原因，禁止退回預設繼續算。status.grades 只表示期別預設。自動介入會繼承同組配裝，手動分析須以該線的 leader 或 last.best 作 `--id`，省略 ID 可能選到預設池。

根目錄、Node.js 24。先 `node tools/tide.cjs status`，下文省略 `node tools/tide.cjs`。全新或技能未知的王先讀 [建檔技能](skills/tide-add-boss/SKILL.md)，從 `boss-init --id 新ID` 開始。只模擬，不操作遊戲。AI 選目標、假設與預算；本機負責組裝、去重、驗證、入庫與離線頁。只讀單行摘要，勿掃 JSON、HTML、整庫或逐軸呼叫。重查 status、progress、cause、constraint、reverse、explore 可加 `--since 上次cursor`。

## 省 Token 的決策流程

- 監看本線先用 `loop-status --target 13 --brief`（或 15），下次加 `--since 上次cursor`。unchanged 就不展開。next 是建議，monitor 讓本機續算，stopped 先查停機原因，inspect 看完整錯誤。不要為讀摘要喚起第二個搜尋。只在需要查 PID、各策略統計、配裝或異常時移除 `--brief`。
- 短測先用 `hunt --target 13 --budget 12000 --brief`。best 對應 batchGap，gap 與 improved 以相同條件的全期最佳為準。verified 是通過重播的局部改善次數。T15 gap 以嚴格超越原紀錄為準。預設自動分配，測單一假設才加 `--phase local`、`splice`、`burst` 或 `range`，分別偏重微調、拼接、爆發轉移、廣域變異。phase 控制搜尋模式，仍有共用的起始片段與擾動。
- 需要推演時先用 `cause --brief --id 本期有效編號`。up 是可能改善的改動，risk 是更動後損失大的操作，trade 是換取餘 SP 的代價，blocked 是常見失敗原因。缺欄表示沒有對應樣本。保留 risk，先試 up，再評估 trade。若 next 提示 constraint、explore、mix，先看原因與候選編號，依下表調整。實驗前先按下方規範停本線。
- **202612水會戰王**（`water-001`）當季繼續用 `water-v1`。T13 與 T15 共用 `src/raid15.js` 快算，`src/raid13.js` 負責舊短軸重播。換季將兩支與 `src/raid-202612-water.js` 視為歸檔版本，保持重播入口可用。先驗證 `src/raid-rules.js` 中可沿用的共用規則與現有模型。若無適用模型，另建當季專屬引擎，勿覆寫舊腳本。

## 先選一條指令

當期 202612水會戰王預設 T13、雙 ET、全致命。可加 `--target 15` 或 `--et 1`。下列 ID 僅示範 water-001，換季用本期有效 ID。前四條省略 `--id` 自動選種，細節見 [戰術分析](README.md#戰術分析)。

| 目的 | 指令 | 只看這些 |
|---|---|---|
| 哪個決策影響最大 | `cause --limit 2` | 單項改動後減原軸：net 總差、now 當輪、later 後續、peak 最大差異輪；blocked 是不可行原因。唯讀。可限 `--id F680 --turn 11 --slot 8 --kind skill` |
| 戰前效果是否必要 | `constraint --id F501` | 唯讀，固定原軸。看 best、required、trigger（逐人門檻）、payment（減費來源）、blocked。可加 `--turn 15 --start 23 --protect 3` 限開場 SP 下限、該輪前第 3 格免遭水壓驅散；reverse 也可用 |
| 指定回合要達到什麼 | `reverse --turn 11 --damage 38000000000 --sp 10` | 從目標往前調整，從 T1 重播。damage 我方結算累計、round 當輪我方傷害、sp 預付後餘額、links 當輪連鎖，皆為下限。省略 damage 預設擊殺或刷新 T15，只求資源用 `--damage 0`。看 met、missing、edits、id |
| 換人、找有潛力的組合 | `explore --slots 4,5 --limit 3` | 202612水會戰王同條件跨隊重組，每組同預算。看 core、id、peak（相對原軸最佳輪與差值）、focus（指定輪傷害差、餘 SP、連鎖）、life 最低血量百分比。加 `--turn 11` 或 `--offset 3`。unseen 限當期選種池 |
| 大批搜尋 | `hunt --budget 300000` | 看 trend、best、gap、record。可加 `--seeds F680,F1002`（最多 8 條）或 T13 `--groups 3 --offset 0` 分未擊殺隊。`--turn 11` 偏重特定輪 |
| 已有組合假設 | `mix --seeds F680,F1002 --take "1:position+order,11:skills"` | A 取 B 欄位，支援 `1-5:all`、`13:hero`、`team:4+5`、`|` 多組。省略 take 自動測；加 `--budget 2500` 續搜。需要差異才用 compare |
| 累計深搜／嚴格新軸 | `solve --seeds A,B --mode auto --workers 2 --budget 10000` 或 `challenge --target 13 --rounds 30 --budget 2500` | solve 增加每軸上限續跑。challenge 每輪一條，`node tools/history.cjs audit --id 批次ID`；只稱可查紀錄內未見，私人指紋不隨 Git 移轉 |

202612水會戰王 `hunt`、`solve --mode auto`、`reverse`、`explore` 自動比較已建模的戰前開關（目前僅魔法革新者自身防護罩），改動見 effects。無須逐組問 AI。required 只對固定排軸與目標成立；未達標才換動作、陣容或核對機制。

## 記錄與配裝

- `status.current` 為有效最佳。先縮短實際 kill，同回合再提高溢傷，僅計至我方結算。target 是軸長。已有 T13 停止 T15。T15 指定 `hunt --target 15 --turn 15 --budget 300000 --workers 4`，鎖原等級，只取相同等級片段。
- 只把首殺或嚴格刷新且 `node tools/history.cjs verify --id R號` 通過的新增 R 稱為紀錄。water-001 保留 R1～R16。其餘完整重播用 F 號；added、verified、met、gain、kills 各有不同含義。只回報條件、結果、編號、差額、驗證。必要時用 `turn --id F號 --turn 13` 或 `node tools/history.cjs success`（byTurn）、`failures`、`number --id UID`、`export --id F號`。可指定 `--season 期別`。失效資料僅供核對，使用者指定才 invalidate 或 restore，見 [歷史操作](history/README.md)。
- 升裝須經使用者明確授權，舊授權不套用於新搜尋。同 T 刷溢傷保持原等級。R16 僅有面板，禁止拿對照配裝當原裝。

## 跑到達標

每聊天室只管一個目標。先 `loop-status`，已 running 就追蹤。未啟動才在根目錄用 PowerShell 啟動對應 **一條**，不指定 batches，不逐批呼叫：

```powershell
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 15 --workers 16 --budget 300000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 13 --workers 8 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
# 僅限本次已明確授權主輸出三件 24 且指定 16 worker 時，取代上一行
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 13 --gear main24 --workers 16 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
# 僅限明確授權所有輸出各三件 24，取代其他 T13 指令
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 13 --gear all24 --workers 16 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
```

- 低頻核對 running、batches、busyRetries、expired、實算增量和全期 trend。jobs、pending 可為進行中工作。自動選種在 T5、T7、T9、T11 比較累積傷害、下一輪 SP、存活與冷卻，保留互有優勢的種子。指定 seeds 或 groups 尊重原選種。連兩批未突破提高拼接、爆發與廣域探索占比，同條件依歷批驗證收益調整各模式預算。換組後 last.gap、gain 或新增 F 不能代替全期 improved。重查用 `loop-status --since 上次cursor`，unchanged 不展開。
- `loop` 預設每連續 6 批全期未改善自動介入一次，改善後重新計數。可用 `--intervene N`（至少 2）改間隔，0 關閉串聯。全程本機執行，不逐批呼叫 AI。cause 交替分析領先軸和當批最佳，從全部可行改動優先取正收益，否則交替考慮 SP 交換與敏感輪。reverse 用 `--focus` 給該輪三份權重，維持原擊殺或刷新目標。explore 從倒推結果輪換兩格、每次最多兩隊。下一批優先試倒推軸、換隊總分最佳及焦點輪有增益的候選，之後恢復輪換。T15 維持原等級。
- 低頻看 tactic 的 cycle、stage、focus、net、reverse、team。net 為單項改動差，負值代表原決策重要。verified 是換隊通過數，computed 是額外倒推與換隊快算，兩者不計入 hunt 統計。busy 表示鎖忙跳過。連兩次介入仍停滯、同一焦點反覆出現或無可用換隊時，AI 再檢查 constraint、改 ET、換種或 mix，記錄假設與結果。另開試驗或收到暫停要求先 `loop-stop --target 13`（或 15），確認本批寫完已停，不動另一線。遵守各自執行緒上限，試驗後未達標恢復本線。換季先停兩邊。
- T15 超過啟動時有效基準或更早擊殺就停；T13 在 T13 或更早擊殺才停。T15 刷新不影響 T13。另可在完整枚舉或有可驗證排除依據時停止，列出允許範圍、覆蓋、依據、有效最佳號碼。重複、停滯、單隊用盡均不足以證明。
- pageRetry 有檔名和錯誤碼時，先核對首領庫，暫停重新整理 HTML，繼續搜尋，勿重送。解除占用後 `node tools/history.cjs build`、`node tools/history.cjs check`。詳見 [README](README.md)。

要比較版本才跑 `node tools/benchmark.cjs --brief`，預設單執行緒、T13 與 T15 各四批，每批 12,000 提案。僅適用當期 water-001。詳細口徑見 [搜尋基準](docs/search-benchmark.md)。勿將抽樣改善當成破紀錄。

固定單體無弱點、無屬性新王可用 `boss-team --id 新ID --file private/boss-script.json --budget 12`，只給本期模型，省略 team、seeds。依 next 加 `--from P號`，核對 comparison、配裝及實測，boss-probe 通過才鎖隊。墨菲亞動態召喚、自毀、五屬輪替與無屬性多部位尚未支援，保留研究資料，不可當單體或沿用202612水會戰王。封存與 HTML 不上傳。
