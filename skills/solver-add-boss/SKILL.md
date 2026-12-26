---
name: solver-add-boss
description: 在 Browndust2-battletools 的Kazran排軸器從零調查新首領、比對技能假說與實測、建立可重播模型，或移植202612水會戰王復刻資料及切換賽季。用於新增首領、分析新王機制、換季或更新首領設定。日常搜尋與查榜使用專案 AGENTS.md。
---

# 新增當季首領

在含有 `tools/solver.cjs` 的專案根目錄使用 Node.js 24 執行。先分辨這次的任務。

- **全新首領、無資料或技能未確認**，只走[從零建檔流程](references/first-encounter.md)。可只用 ID 開始。先測機制與對照軸，禁止複製上期技能、模板、門檻或把模擬輸出當成實測。
- **已確認同機制的202612水會戰王復刻**，才使用下面的 season-new 和舊種子。不同機制要另建模型。
- **建檔完成**，切回專案 AGENTS.md。日常搜尋無需載入本技能、截圖、測試筆記或完整歷史。

## 已確認為同機制的202612水會戰王復刻

```powershell
node tools/solver.cjs status
node tools/solver.cjs boss
node tools/solver.cjs progress
```

## 取得與核對輸入

1. 按使用者提供的當期公告、遊戲截圖、實測或指定資料核對名稱、等級、HP、屬性、部位、弱點、行動時序、SP、階段門檻及特殊機制。區分遊戲數據與實測推估，記錄來源日期。缺少必要數值時，先整理已知資料，只詢問無法確認的缺項。範例數字只用於測試。
2. 確認引擎適用。現有 `water-v1` 支援202612水會戰王既有機制。若屬性、SP、減傷、技能、施放時序、弱點結算或校準方式不同，先列出差異，將已知資料留在 private 草稿。需要擴充時查看 `tools/ai/season.cjs` 的欄位檢查、`src/battle.js` 的目標判定、`src/archive/water-001/search.js` 的階段規則及 `src/sixteen.js` 的原生重播。新機制需獨立版本和對照測試，不能只改首領名稱套用202612水會戰王成績。
3. 選未使用的期別 ID。使用 1～48 個小寫英數、底線或連字號，以英數開頭。同一隻復刻首領也用新 ID。更正已鎖定的資料時另建修訂期別，保留原期。
4. 確認這期 T15 要超越的基準總傷害。只有同一期、相同 HP 的溢傷資料時，用 HP 加溢傷換算。benchmark 至少等於 HP，工具會自行加 1 作為達標線。T13 只檢查我方末輪，不含 T14。不要拿上一期成績當預設門檻。

## 寫入首領草稿

將 UTF-8 JSON 寫至 `private/boss-next.json`。以下示範假設同機制復刻，僅提供確認過的欄位。來源期其餘欄位會沿用，務必逐項確認。不要把查詢回傳的 season 或 benchmark 寫入首領 JSON。

```json
{
  "name": "202612水會戰王復刻",
  "hp": 71070033000,
  "body": [0,4,6,7,8,10,11,12,13,16,17,18,20,24],
  "weak": [0,12,13,20],
  "pressureHP": 50,
  "breakHP": 30,
  "mineGuard": 90,
  "mineDuration": 10,
  "guaranteedCritChain": 3
}
```

- name 和 hp 必填，HP 為正整數。body 依 A1 至 E5 映射到 0～24，格號為字母從 A 開始的索引乘 5，加上欄號減 1。C3 是 12。排序、去重，每排至少兩格。weak 為非空的 body 子集。
- pressureHP 和 breakHP 填剩餘生命百分比，後者必須較低。mineGuard 填減傷百分比，mineDuration 填引擎使用的回合數。guaranteedCritChain 是弱點必暴連鎖門檻。其他變更須先確認引擎支援。
- 需要新角色或裝備時，複製 `data/catalog/<來源版本>.json` 到 private，依穩定 ID 更新完整圖鑑，再執行 `node tools/solver.cjs catalog-add --version bd2-next --file private/catalog-next.json`。建期命令另加 `--version bd2-next`。沿用原版可省略。圖鑑收錄與專項引擎支援需分開核對。

## 建期、驗證、啟用

```powershell
node tools/solver.cjs best --target 13 --tier both --et 2 --crit 1 --limit 2
node tools/solver.cjs best --target 15 --tier weapon --et 2 --crit 1 --limit 2
node tools/solver.cjs season-new --id water-002 --boss private/boss-next.json --benchmark 96000000000 --seeds F680,F950
node tools/solver.cjs status --season water-002
node tools/solver.cjs boss --season water-002
node tools/history.cjs verify --season water-002
```

替換範例 ID、基準和種子。來源期預設為當期，另指定來源用 `--season 來源ID`。選 carry71 種子，最好涵蓋兩個目標，移植後由 F1 重新編號。每一個 ID 代表一期的一隻首領。新季獨立建庫於 `private/solver/drafts/<ID>/boss.sqlite`，預設不切換。只沿用指定種子和共用圖鑑，成功、失敗、搜尋工作和去重指紋不可跨期混用。比對新首領、圖鑑、種子數及重播。重播通過只驗證模型內部一致性，另以當季實測核對關鍵回合及門檻。若驗證失敗，保留原期並回報原因。

使用者只需新增或預覽資料時，停在已驗證的本機新期。需要啟用新季時，確認兩期均無執行中的工作，避免切換時覆寫正在更新的來源。執行以下命令。

```powershell
node tools/solver.cjs season-activate --id water-002
node tools/build.cjs --check
node tools/history.cjs check
node tools/solver.cjs status
node tools/history.cjs verify
git status --short -- seasons data/catalog src/bookdata.js
```

切換時自動建置 HTML。確認當期庫為 `private/solver/current/<ID>/boss.sqlite`。舊庫與對應建庫來源移入 `private/solver/archive/<舊ID>/`，可用 `--season 舊ID` 唯讀核對，續算需重新 activate 舊 ID。核對 `node tools/history.cjs success` 和 `node tools/history.cjs failures` 未混入上期紀錄。不要手改 lock.json 或強制將本機封存、SQLite、草稿、進度、產出 HTML 加入 Git。只回報期別、首領、資料版本、基準、移植數、驗證結果、啟用狀態和待確認項目。

## 預演與正式紀錄

新建及復刻期別從預演開始。啟用首領只切換期別，預演擊殺也存入 F。依[轉正指南](../../docs/gear-records-preview.md)查看各配裝組，取得使用者明確指示再轉 R1。未擊殺的 R1 只作開發基準。新期一般裝備預設全 23，按件授權不可跨季。理論結果依實際分配分組，不能自動轉 R。
