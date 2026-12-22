# 潮汐 AI 排軸入口

## 啟動求解器前先套用

**全隊只有一件「毒蛇之手」24 分，其餘一般裝備全部 23 分。** 包含主輸出的武器與手部、次輸出的毒蛇之手。純輔助的魔獸裝維持固定分數，不占這一件的額度。

先 `node tools/tide.cjs status`。新搜尋用 `node tools/tide.cjs hunt --target 13 --budget 300000`（T15 改 `--target 15`），不帶舊 `--seeds`、`--tier both` 或 `--tier weapon`。`loop` 與 `solve` 自動選種也使用這套預設。首次由本機比較兩名輸出配戴 24 分毒蛇的結果，查榜用 `--tier primary`。新王試組與復刻同規則。僅在使用者指定續搜原軸、核對舊紀錄或已有完整同回合紀錄鎖定配裝時沿用原等級。

根目錄、Node.js 24。先 `node tools/tide.cjs status`，下文省略 `node tools/tide.cjs`。全新或技能未知的王先讀 [建檔技能](skills/tide-add-boss/SKILL.md)，從 `boss-init --id 新ID` 開始。只模擬，不操作遊戲。AI 選目標、假設與預算；本機負責組裝、去重、驗證、入庫與離線頁。只讀單行摘要，勿掃 JSON、HTML、整庫或逐軸呼叫。重查 status、progress、cause、constraint、reverse、explore 可加 `--since 上次cursor`。

## 先選一條指令

當期水王預設 T13、雙 ET、全致命。可加 `--target 15` 或 `--et 1`。下列 ID 僅示範 water-001，換季用本期有效 ID。前四條省略 `--id` 自動選種，細節見 [戰術分析](README.md#戰術分析)。

| 目的 | 指令 | 只看這些 |
|---|---|---|
| 哪個決策影響最大 | `cause --limit 2` | 單項改動後減原軸：net 總差、now 當輪、later 後續、peak 最大差異輪；blocked 是不可行原因。唯讀。可限 `--id F680 --turn 11 --slot 8 --kind skill` |
| 戰前效果是否必要 | `constraint --id F501` | 唯讀，固定原軸。看 best、required、trigger（逐人門檻）、payment（減費來源）、blocked。可加 `--turn 15 --start 23 --protect 3` 限開場 SP 下限、該輪前第 3 格免遭水壓驅散；reverse 也可用 |
| 指定回合要達到什麼 | `reverse --turn 11 --damage 38000000000 --sp 10` | 從目標往前調整，從 T1 重播。damage 我方結算累計、round 當輪我方傷害、sp 預付後餘額、links 當輪連鎖，皆為下限。省略 damage 預設擊殺或刷新 T15，只求資源用 `--damage 0`。看 met、missing、edits、id |
| 換人、找有潛力的組合 | `explore --slots 4,5 --limit 3` | 水王同條件跨隊重組，每組同預算。看 core、id、peak（相對原軸最佳輪與差值）、focus（指定輪傷害差、餘 SP、連鎖）、life 最低血量百分比。加 `--turn 11` 或 `--offset 3`。unseen 限當期選種池 |
| 大批搜尋 | `hunt --budget 300000` | 看 trend、best、gap、record。可加 `--seeds F680,F1002`（最多 8 條）或 T13 `--groups 3 --offset 0` 分未擊殺隊。`--turn 11` 偏重特定輪 |
| 已有組合假設 | `mix --seeds F680,F1002 --take "1:position+order,11:skills"` | A 取 B 欄位，支援 `1-5:all`、`13:hero`、`team:4+5`、`|` 多組。省略 take 自動測；加 `--budget 2500` 續搜。需要差異才用 compare |
| 累計深搜／嚴格新軸 | `solve --seeds A,B --mode auto --workers 2 --budget 10000` 或 `challenge --target 13 --rounds 30 --budget 2500` | solve 增加每軸上限續跑。challenge 每輪一條，`node tools/history.cjs audit --id 批次ID`；只稱可查紀錄內未見，私人指紋不隨 Git 移轉 |

水王 `hunt`、`solve --mode auto`、`reverse`、`explore` 自動比較已建模的戰前開關（目前僅魔法革新者自身防護罩），改動見 effects。無須逐組問 AI。required 只對固定排軸與目標成立；未達標才換動作、陣容或核對機制。

## 記錄與配裝

- `status.current` 為有效最佳。先縮短實際 kill，同回合再提高溢傷，僅計至我方結算。target 是軸長。已有 T13 停止 T15。T15 指定 `hunt --target 15 --turn 15 --budget 300000 --workers 4`，鎖原等級，只取相同等級片段。
- 只把首殺或嚴格刷新且 `node tools/history.cjs verify --id R號` 通過的新增 R 稱為紀錄。water-001 保留 R1～R16。其餘完整重播用 F 號；added、verified、met、gain、kills 各有不同含義。只回報條件、結果、編號、差額、驗證。必要時用 `turn --id F號 --turn 13` 或 `node tools/history.cjs success`（byTurn）、`failures`、`number --id UID`、`export --id F號`。可指定 `--season 期別`。失效資料僅供核對，使用者指定才 invalidate 或 restore，見 [歷史操作](history/README.md)。
- 升裝須經使用者明確授權，舊授權不套用於新搜尋。同 T 刷溢傷保持原等級。R16 僅有面板，禁止拿對照配裝當原裝。

## 跑到達標

每聊天室只管一個目標。先 `loop-status`，已 running 就追蹤。未啟動才在根目錄用 PowerShell 啟動對應 **一條**，不指定 batches，不逐批呼叫：

```powershell
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 15 --workers 16 --budget 300000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 13 --workers 8 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
```

- 低頻核對 running、pid、batches、last、busyRetries、expired、實算增量和全期 trend。jobs、pending 可為進行中工作。連兩批未突破自動輪換 splice、burst、range。換組後 last.gap、gain 或新增 F 不能代替全期 improved。重查用 `loop-status --since 上次cursor`，unchanged 不展開。
- `loop` 預設每連續 6 批全期未改善自動介入一次，改善後重新計數。可用 `--intervene N`（至少 2）改間隔，0 關閉串聯。全程本機執行，不逐批呼叫 AI。cause 交替分析領先軸和當批最佳，優先取正收益，否則挑敏感輪。reverse 用 `--focus` 給該輪三份權重，維持原擊殺或刷新目標。explore 從倒推結果輪換兩格、每次最多兩隊。下一批優先試倒推軸、換隊總分最佳及焦點輪有增益的候選，之後恢復輪換。T15 維持原等級。
- 低頻看 tactic 的 cycle、stage、focus、net、reverse、team。net 為單項改動差，負值代表原決策重要。verified 是換隊通過數，computed 是額外倒推與換隊快算，兩者不計入 hunt 統計。busy 表示鎖忙跳過。連兩次介入仍停滯、同一焦點反覆出現或無可用換隊時，AI 再檢查 constraint、改 ET、換種或 mix，記錄假設與結果。另開試驗或收到暫停要求先 `loop-stop --target 13`（或 15），確認本批寫完已停，不動另一線。遵守各自執行緒上限，試驗後未達標恢復本線。換季先停兩邊。
- T15 超過啟動時有效基準或更早擊殺就停；T13 在 T13 或更早擊殺才停。T15 刷新不影響 T13。另可在完整枚舉或有可驗證排除依據時停止，列出允許範圍、覆蓋、依據、有效最佳號碼。重複、停滯、單隊用盡均不足以證明。
- pageRetry 有檔名和錯誤碼時，先核對首領庫，暫停重新整理 HTML，繼續搜尋，勿重送。解除占用後 `node tools/history.cjs build`、`node tools/history.cjs check`。詳見 [README](README.md)。

固定單體無弱點、無屬性新王可用 `boss-team --id 新ID --file private/boss-script.json --budget 12`，只給本期模型，省略 team、seeds。依 next 加 `--from P號`，核對 comparison、配裝及實測，boss-probe 通過才鎖隊。墨菲亞動態召喚、自毀、五屬輪替與無屬性多部位尚未支援，保留研究資料，不可當單體或沿用水王。封存與 HTML 不上傳。
