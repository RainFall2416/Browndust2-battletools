# 潮汐 AI 排軸入口

**全新或技能未知的首領**先讀 [建檔技能](skills/tide-add-boss/SKILL.md)，從 `node tools/tide.cjs boss-init --id 新ID` 開始。只在建檔階段讀實測與假說。啟用後回到以下短指令，依 status 的 next 查種子。fixed-v1 使用已驗證隊伍，不套用水王參數或 team 換人。

在專案根目錄用 Node.js 24。先跑 `node tools/tide.cjs status`，接著用回傳的 best 指令取種子。模型負責提出策略和決定預算。所有組裝、去重、驗證、入庫與離線頁更新交給 CLI。只模擬配裝，不操作遊戲。不要掃描 JSON、HTML、整庫或逐條呼叫。

## 用最少指令驗證推想

對玩家回報當期 F 流水號和簡介，內部 UID 用 `node tools/history.cjs number --id UID` 轉換。F 號可用於 turn、verify、export 和種子查詢。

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

每輪取一條新軸。重送自動換亂數流。只可稱「可查紀錄內未見」，私人指紋不隨 Git 移轉。T13 我方結束前擊殺，T15 需擊殺且超過當期基準。重播、種子提升、當期新高與達標分開說明。

達標用 `node tools/history.cjs verify --id ID`。按需查 success、failures、export 或 `node tools/tide.cjs turn --id ID --turn 13`。僅回報條件、結果、ID、差額和驗證。查歷史只用首領庫，可加 `--season 期別`。不讀舊 JSON。換季先讀 [tide-add-boss](skills/tide-add-boss/SKILL.md)，本機封存與 HTML 不上傳。
