# 全新首領從零建檔

只在建立或校準首領時讀這份文件。日常排軸直接依專案根目錄的 AGENTS.md。以下 new-001、角色和數值是測試格式，不代表某一隻真實首領。

## 1　先留白，再做能區分假說的實驗

在專案根目錄執行。只需要期別 ID。沒有上期、沒有 HP、也沒有任何排軸時仍可開始。

```powershell
node tools/tide.cjs boss-init --id new-001
node tools/tide.cjs boss-gaps --id new-001
```

- 使用者提供遊戲錄影、逐回合截圖、技能文字或戰鬥紀錄後，先記來源、版本、畫面時間、隊伍裝備、站位、出手順序與實測數字。需要補測時只列能區分現有假說的最小實驗，不反覆索取整段資料。工具不登入遊戲。
- 先觀察低傷、全員存活的基準戰，列出每次行動。一次只改一個變因，例如角色換格但維持防禦、把增益數從門檻下方調高一項、分別在觸發前後施放護盾。檢查驅散與傷害先後、SP 回復時點、減益持續時間、弱點、免疫、階段轉換與條件反擊。
- 對每種可能規則先寫出預測。固定裝備、致命與增益狀態後再比較實測。排除亂數、四捨五入和其他變因。若兩種說法都能解釋畫面，安排預測不同的下一次測試。預留至少一場未拿來調參的實戰作最後核對。

將小批資料寫至專案內 `private/observations.json`。筆記可以單獨寫入，尚無讀數時不要填 0。以下示意同樣防禦、只改站位的兩次攻擊。

```json
{
  "id": "new-001",
  "notes": [{"topic":"範圍","source":"測試影片 T2","note":"只換受擊者位置，其他條件相同"}],
  "experiments": [
    {"topic":"範圍","source":"測試 A T2","setup":"正面","observed":100,"predictions":{"直線":100,"全體":100}},
    {"topic":"範圍","source":"測試 B T2","setup":"側面","observed":0,"predictions":{"直線":0,"全體":100}}
  ]
}
```

```powershell
node tools/tide.cjs boss-log --id new-001 --file private/observations.json
node tools/tide.cjs boss-gaps --id new-001
node tools/tide.cjs boss-gaps --id new-001 --topic 範圍
```

同一 topic 使用一致的候選名稱、單位與讀數類型。工具取各列符合實測的假說交集。空集合為 conflict，仍有多種可能或不足兩種 setup 為 test。supported 僅表示目前對照組支持單一假說，並未排除尚未提出的解釋。筆記只作背景，未確認且影響結算的效果必須另列實驗或停止建模。輸入錯誤可先按 topic 取最近的 n，再送 `{"id":"new-001","withdraw":[3]}` 撤回誤植項。保留真實反例，不能為了通過驗證而撤回。

## 2　把已知機制編進可執行模型

`fixed-v1` 僅適用固定時序、單一中性非弱點目標，使用自由排軸既有的傷害與冷卻模型。所有隊員從 T1 在場，限 1～8 人，同一套隊員與配裝。無英雄或自動召喚。驗證一個目標回合，T13 用七列，T15 用八列。無 T15 舊紀錄時省略 benchmark，以當輪擊殺為目標。已有同一期基準時才填 T15 基準總傷害。

若實測需要另外的屬性結算、物魔防分離、按血量轉相、多部位、反擊、隨機目標、不同驅散順序或尚未模擬的技能，保留研究庫，先補上引擎及實測回歸。不可把未知效果當成常數、套用 water-v1 或把技能描述直接當可執行規則。增加模型時一併核對編碼、解碼、站位、快算、逐輪重播、搜尋、歷史頁及版本鎖。

以下示範如何產生 `private/model.json`。可直接在專案根目錄用 Node 執行這段 JavaScript。正式建檔須用實測值及不同回合的實際行動取代範例。

```js
const model = {
  id: 'new-001', engine: 'fixed-v1', scope: 'single-neutral',
  catalog: 'bd2-20261220', target: 13, allCrit: true,
  boss: {name:'測試王', hp:999999999, def:0, initial:15, regen:6, normal:1, chain:10},
  conclusions: {'範圍':'直線'},
  rounds: Array.from({length:7}, (_,i) => ({
    boss:'直線攻擊', area:[12,7,2], incoming:i===6?0:100, incomingType:'物',
    clear:0, delta:0, scale:100
  })),
  team: [
    {name:'拉德爾', skills:[{id:'Lathel_1',level:5,potential:true}]},
    {name:'悠絲緹亞', skills:[{id:'Justia_2',level:5,potential:true}]}
  ]
}
require('node:fs').writeFileSync('private/model.json',JSON.stringify(model,null,2))
```

- boss 的 def 為通用防禦百分比，initial、regen、normal 是初始 SP、每輪回復、普攻回復。上限固定 30。chain 是連鎖加成百分比。conclusions 要逐項對應目前支持的假說，模型數值需另外人工確認與結論一致。
- rounds 每列代表我方奇數回合及隨後的敵方行動。area 為 5×5 格號 0～24，incoming 是防禦前傷害，incomingType 用物或魔，clear 為受擊後驅散所需增益數，0 表示不驅散。delta 是下輪額外 SP 變動，scale 是我方傷害倍率百分比。末輪回合外的額外傷害不列入達標。
- 以圖鑑名稱和服裝 ID 取角色技能。隊員可另填 ref、equipment、training，沿用自由頁的裝備與羈絆欄位。不填裝備就是空裝。遇到未支援的附加效果先確認實作。
- 可省略 seeds，此時從標準站位、全普攻建立 F1。也可填 1～16 組 seeds，每組可給 pos、order、actions，各欄為逐輪陣列，內層按隊員排列，出手順序用從 0 起算的隊員索引。動作值為 4 乘技能序號再加爆發，0 為普攻。每條均需對應實測。換人或改裝要重新校準。

## 3　實測核對與鎖定

把獨立實測寫至 `private/traces.json`。格式為 `{"id":"new-001","traces":[{"seed":1,"source":"錄影名稱與時間","turns":[...]}]}`。seed 從 1 開始。每輪一列六個非負整數，依序為開始 SP、支出 SP、結餘 SP、該輪傷害、全隊本輪受到的直接扣血合計、驅散人數。回合傷害含敵方回合末持續傷害，最終達標另扣最後一次敵方回合末傷害。禁止將 probe 的模型預測抄回當成實戰。

```powershell
node tools/tide.cjs boss-log --id new-001 --file private/traces.json
node tools/tide.cjs boss-probe --id new-001 --file private/model.json
node tools/tide.cjs boss-lock --id new-001 --file private/model.json
node tools/history.cjs verify --season new-001
```

probe 的 first 標出第一個不符的回合與兩側讀數。缺實測、實測不符、假說待測或模型不支援時，留在研究階段。lock 使用同一個 boss.sqlite，僅發布模型及對照軸到當期建庫來源。這項檢查核對輸入資料，不能認證來源真偽。建檔資料有誤時建立新 ID 修訂。

## 4　回到低用量搜尋

需要切換時先確認沒有工作正在進行。啟用後保留原期的唯讀封存與實測紀錄。

```powershell
node tools/tide.cjs season-activate --id new-001
node tools/tide.cjs status
node tools/tide.cjs best
node tools/tide.cjs solve --budget 1000
```

後續只讀 AGENTS.md 和單行摘要。對兩條候選可用 compare 與 mix。只有 T13 可跑 challenge。不要在每輪貼資料或重讀研究檔。只有實機與重播不符、發現新機制或版本變更時再開研究流程。
