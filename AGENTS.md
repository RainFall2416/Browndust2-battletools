# 潮汐 AI 排軸入口

**全新或技能未知的首領**先讀 [建檔技能](skills/tide-add-boss/SKILL.md)，從 `node tools/tide.cjs boss-init --id 新ID` 開始。只在建檔階段讀實測與假說。啟用後回到以下短指令。固定單體無弱點、無屬性王可用 `node tools/tide.cjs boss-team --id 新ID --file private/boss-script.json --budget 12`，只給本期模型，省略 team、seeds。依 next 加 `--from P號` 換人，核對 comparison。P 僅供試組，先核對配裝與實測，用 boss-probe 核對後才鎖隊。墨菲亞召喚、自毀、五屬輪替與無屬性多部位王尚未支援，保留研究資料，禁止當成單體或沿用水王。

在專案根目錄用 Node.js 24。先跑 `node tools/tide.cjs status`。當期 carry71 水王 T13 直接用 hunt，其餘依 next 查種子。模型負責提出策略和決定預算。所有組裝、去重、驗證、入庫與離線頁更新交給 CLI。只模擬配裝，不操作遊戲。不要掃描 JSON、HTML、整庫或逐條呼叫。

## 先看最短擊殺回合

- status.current 是有效最佳紀錄。需要歷代各回合最高紀錄才查 `node tools/history.cjs success` 的 byTurn。先縮短實際擊殺回合，再提高該回合溢傷。已有 T13 時不追 T15。target 是排軸長度，kill 才是擊殺回合，僅計至我方結算。提早擊殺直接按實際回合收錄。
- 當期首殺或嚴格破紀錄才發 R 號。water-001 沿用 R1～R16，新紀錄從 R17 起。只改善起點、同分或較慢的完整重播歸入 F。保留以往有效的破紀錄重播。用 `node tools/history.cjs verify --id R17` 核對，回報實際號碼。
- 失效資料只供核對，不得作種子或戰績依據。使用者指定後才可 `node tools/history.cjs invalidate --id R17 --reason "實測不符"`，或 `node tools/history.cjs restore --id R17` 取消。可用 F 號。詳見 [歷史操作](history/README.md)。

## 配裝限制

主輸出武器、毒蛇之手、手部 24，甲與頭 23。次輸出五件 23，飾品用毒蛇之手。純輔助魔獸裝另計。只在極長時間無法縮短 T 且使用者明確授權本期時才可升裝，不能以耗時或試算量自動解鎖。water-001 已獲准挑戰 T13，換季不延續。同 T 刷溢傷一律保持原等級，優先用該次破紀錄的 R 號續搜。舊 R16 僅有面板，不能拿對照配裝當原裝。

## 兩個聊天室持續測試

使用者要求跑到達標時，每個聊天室只負責一個目標。先查 `node tools/tide.cjs loop-status`。同目標已 running 時直接追蹤。未啟動才在專案根目錄用 PowerShell 啟動對應的 **一條** 指令。不要指定 batches，不需要逐批讓 AI 再下命令。

```powershell
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 15 --workers 16 --budget 300000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/tide.cjs loop --season water-001 --target 13 --workers 8 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
```

- 重查 loop-status 確認 running、pid、batches、last、busyRetries。jobs 和 pending 是當下進行中的工作，不能直接當故障。排查時看 expired、控制程序是否存活與進度是否持續增加。
- `pageRetry` 為 null 表示沒有待重試的頁面。若出現檔名及 EPERM、EACCES 或 EBUSY，先以 `history.cjs success`、`history.cjs failures` 和 `verify --id` 核對首領庫。暫停重新整理 HTML，搜尋可繼續，勿重送同一批。解除占用後可用 `node tools/history.cjs build` 補發，再執行 `node tools/history.cjs check`。待寫重播看 pending，與頁面發布分開判讀。
- T15 固定裝備分數，超過啟動時的有效基準或出現較短擊殺就停。T13 在 T13 或更早擊殺後停。先達成 T15 不影響 T13。用 history success、verify 核對實際紀錄。
- 每個聊天室負責監控自己的目標，也負責在搜尋停滯時調整策略。接手時先查已完成批次與全期最佳，沿用現有進度。低頻對照同條件最佳、實算增量、已驗證新軸與重複情況。換組後的 last.gap 只反映該組，verified 增加不等於全期紀錄進步。
- 每次 `hunt` 回傳 trend，持續搜尋可查 `loop-status` 的各線 trend。best 是同條件的最高結算傷害，gap 是達標還差的傷害，stale 是連續未提升批數。即使分組或換種後 gain 大於零，只有超過全期同條件最佳才算 improved。分數相同和新增 F 號不重設停滯。
- 連續兩批沒進步時，下一批自動從 local 轉為 splice（重組強項）、burst（轉移爆發）、range（擴大變動）輪替。strategy 指當批模式。暫停再啟動會保留回合和分組輪次，勿為歸零計數重啟。若長期卡住，先分析不同有效軸的逐輪優勢，依下方規範更換種子、隊伍、ET、回合或組合片段，記下假設與結果。另開試驗前先用 loop-stop 讓自己的目標寫完該批並確認已停，保留另一線運算，遵守各自的執行緒上限和原配裝限制。試驗後未達停止條件就恢復本線。
- 使用者也允許在確認無其他非重複可能性時停止。必須能列出允許的搜尋範圍、已覆蓋的選項，以及完整枚舉或可驗證的排除依據。單批全重複、隨機搜尋長期沒有改善或單一隊伍用盡都不足以證明。停止時記錄依據及有效最佳重播號碼。無法證明就繼續找新方向。
- 收到暫停要求用 `node tools/tide.cjs loop-stop --target 15` 或 `--target 13`，該批寫完後自動停。換季前先停兩邊。重新啟動不清除已測指紋。其他操作見 [README](README.md)。

## 指定水王 T15 刷溢傷

使用者指定 T15 且 status.current 尚未出現更短擊殺時，用 `node tools/tide.cjs hunt --target 15 --turn 15 --budget 300000 --workers 4`。先鎖現行同條件最高軸的裝備等級，只從同等級起點取片段。可加 `--seeds F501,F1052`，只在本期且仍有效時使用。既有的 T13 升裝授權不得拿來刷 T15。T13、T15 都只計至我方末輪結束。T15 未擊殺時也須扣掉末輪敵方持續傷害。不要以原始模擬總和當戰績。over 是該批最佳實際溢傷，gap 是嚴格超越開跑基準還差的傷害，gain 是對該組舊軸的進步。只把有新 R 號且 verify 通過的結果稱為刷新。改變 --turn 11、13 或 15 試探不同回合，省略 random 會開新亂數流。若已縮短到 T13 或更早，停止 T15。

## 持續挑戰水王 T13

```powershell
node tools/tide.cjs hunt --budget 300000
```

- 想從失敗資料分隊找突破，加 `--groups 3`。按不同陣容均分預算，讀 groups 的 best、gap、gain、tested。用 `--offset 3` 取下一批，直到 available。按現有最高傷害排序，成績變動會改變順位。只選有效未擊殺軸，不與 seeds 並用。
- 一次給整批總提案數（最少 8 次，最多 200 萬次）。預設雙 ET、全致命。water-001 取雙主力升裝，復刻用單主力 24。總提案達 4 萬預設最多 4 個 workers，小批最多 2 個。省略 random 會自動換亂數流。等命令完成，只讀一行摘要，不要輪詢或逐軸查詢。單一模型統籌，平行運算交給本機 workers。
- 自動從當期重播取最高傷害、SP 餘裕與各輪強項，選最多四個起點。交叉取用 1～3 輪片段，依通過快篩的比例調整採樣。每個起點連續 8 批（每批 512 次）未刷新就輪換局部調整、片段重組、爆發轉移與大幅變動。改善後回到原策略。
- 有具體假設才加 `--turn 11` 偏重 T11，或 `--seeds F680,F1002` 指定最多 8 條起點，仍會從當期選取片段。單 ET 另跑 `--et 1`。連續兩輪 gain 為零，優先換關鍵回合、ET 或不同隊伍，再考慮手動 mix。F 號僅示範，跨期勿沿用。
- computed 是實際整軸快算，duplicates 是同輸入，hits 是同戰況快算重用，blocked 是已證實不合法的前段，probes 是額外前段檢查。merged 是選種時合併數。switches 是轉向次數，grafts、graftValid 是片段提案與通過快篩數。screened 是實算通過快篩數。皆不代表擊殺。
- verified 是刷新起點且重播相符的新增數。changed 是其中一組起點與新編號，有需要才 compare。best 包含起點，gap 是差額，gain 是相對開跑前同條件最高分的提升。won 為真時以 record 指向的 R 號核對，並確認符合本次目標。持續任務未達標就根據摘要開下一批。
- 快算重用限同一套配裝與登場時機，保留 SP、冷卻、生命、護盾、增益與首領狀態差異。只認完整模擬與重播。嚴格逐輪取新軸請用下方 challenge。

## 用最少指令驗證推想

對玩家回報當期 R 或 F 流水號和簡介，內部 UID 用 `node tools/history.cjs number --id UID` 轉換。F 號可用於 turn、verify、export 和種子查詢。

以下 ID 僅示範 water-001，實際換成本期查到的 ID。A、B 須同目標、ET 數、致命模式及當期規則。已有策略就直接 mix。

```powershell
node tools/tide.cjs compare --seeds F680,F1002
node tools/tide.cjs mix --seeds F680,F1002 --take "1:position+order,11:skills"
node tools/tide.cjs mix --seeds F680,F1002 --budget 2500
```

- compare 可省略。每列為回合、A 傷害、B 減 A、A 和 B 預付後剩餘 SP、不同欄位。注意增益跨輪，須重播。
- mix 以 A 為底，取 B 的指定欄位。可用 `1-5:all,13:hero`、`team:4+5`（第 4、5 格隊員及其技能、配裝），用 `|` 一次比較多種想法。不填 take 時自動交叉測試。加 budget 時對最多三條新軸各續搜該次數。prior 是既有重播，不當新發現。
- 深搜用 `node tools/tide.cjs solve --seeds A,B --mode auto --workers 2 --budget 10000`。每條累計上限，增加 budget 續跑。gap 越小越好。查 `progress --since 上次cursor`。參數細節見 [README](README.md)。

## 嚴格測新軸

```powershell
node tools/tide.cjs challenge --target 13 --rounds 30 --budget 2500 --random 12220031
node tools/history.cjs audit --id 批次ID
```

每輪取一條新軸。重送自動換亂數流。只可稱「可查紀錄內未見」，私人指紋不隨 Git 移轉。以 records 的 R 號判斷新增紀錄，kills 也包含未刷新的擊殺。重播、種子提升、當期新高與達標分開說明。

達標用 `node tools/history.cjs verify --id ID`。按需查 success、failures、export 或 `node tools/tide.cjs turn --id ID --turn 13`。僅回報條件、結果、ID、差額和驗證。失敗頁預設只展開高亮與最新 2,000 筆，求解器仍從全期有效資料選種和去重。查歷史只用首領庫，可加 `--season 期別`。不讀舊 JSON。換季先讀 [tide-add-boss](skills/tide-add-boss/SKILL.md)，本機封存與 HTML 不上傳。
