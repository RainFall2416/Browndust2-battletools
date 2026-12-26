# 全新首領從零建檔

只在建立或校準首領時讀這份文件。日常排軸直接依專案根目錄的 AGENTS.md。以下 new-001、角色和數值是測試格式，不代表某一隻真實首領。

## 1　先留白，再做能區分假說的實驗

在專案根目錄執行。只需要期別 ID。沒有上期、沒有 HP、也沒有任何排軸時仍可開始。

```powershell
node tools/solver.cjs boss-init --id new-001
node tools/solver.cjs boss-gaps --id new-001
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
node tools/solver.cjs boss-log --id new-001 --file private/observations.json
node tools/solver.cjs boss-gaps --id new-001
node tools/solver.cjs boss-gaps --id new-001 --topic 範圍
```

同一 topic 使用一致的候選名稱、單位與讀數類型。工具取各列符合實測的假說交集。空集合為 conflict，仍有多種可能或不足兩種 setup 為 test。supported 僅表示目前對照組支持單一假說，並未排除尚未提出的解釋。筆記只作背景，未確認且影響結算的效果必須另列實驗或停止建模。輸入錯誤可先按 topic 取最近的 n，再送 `{"id":"new-001","withdraw":[3]}` 撤回誤植項。保留真實反例，不能為了通過驗證而撤回。

## 2　把已知機制編進可執行模型

`fixed-v1` 適用固定時序的單一中性非弱點目標或已校準的多部位目標，使用自由排軸既有的傷害與冷卻模型。所有隊員從 T1 在場，限 1～8 人，每條重播維持同一套隊員與配裝。無英雄或自動召喚。完整列出本期實測的 1～20 輪敵方行動，省略 target。劇本長度由 rounds 推得，舊檔的 target 若保留就必須與劇本一致。沒有同一期基準總傷害就省略 benchmark。boss-probe 回傳 horizon 和第一條的 kill。前者是最後一個我方行動回合，後者為 0 代表尚未擊殺。以實測核對後才可鎖定，勿將模型預測當作觀測值。

若實測需要另外的屬性結算、物魔防分離、按血量轉相、反擊、隨機目標、不同驅散順序或尚未模擬的技能，保留研究庫，先補上引擎及實測回歸。不可把未知效果當成常數、套用 water-v1 或把技能描述直接當可執行規則。增加模型時一併核對編碼、解碼、站位、快算、逐輪重播、搜尋、歷史頁及版本鎖。

以下示範如何產生 `private/model.json`。可直接在專案根目錄用 Node 執行這段 JavaScript。正式建檔須用實測值及不同回合的實際行動取代範例。

```js
const model = {
  id: 'new-001', engine: 'fixed-v1', scope: 'single-neutral',
  catalog: 'bd2-20261220', allCrit: true,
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
- 可省略 seeds，此時從標準站位、全普攻建立 F1。也可填 1～16 組 seeds，每組可給 pos、order、actions，各欄為逐輪陣列，內層按隊員排列，出手順序用從 0 起算的隊員索引。動作值為 4 乘技能序號再加爆發，0 為普攻。每條均需對應實測。建檔用隊伍與裝備變更後要重新校準。鎖定後可在已支援範圍內試裝與試隊。

### 五屬性與無屬性多部位

把上例 scope 改為 `parts-v1`，另給 arena。以下為格式示例，非遊戲實測。

```js
model.arena = {
  phases: [
    {turn:1, element:'無', parts:[{cell:10}, {cell:11, weak:2}]},
    {turn:5, element:'無', parts:[{cell:11, def:20, scale:0.8}]}
  ],
  moves: {
    normal:{target:'front'},
    Lathel_1:{target:'front', offsets:[[0,0],[1,0]]},
    Justia_2:{target:'fixed', cell:11}
  },
  entities:[]
}
```

- phases 從 T1 開始，按我方奇數回合嚴格遞增，未改動前沿用至該輪敵方行動結束。每階段列出全部有效敵格，與我方受擊 area 分開。兩邊各用 5×5，格號為列號乘 5 加欄號，皆從 0 起算。weak 為弱點倍率，至少 1。scale 為格子倍率，兩者預設 1。def 覆蓋首領防禦百分比。每格獨立結算連鎖、減益及持續傷害，空格不結算。相同格號沿用未到期狀態。
- element 填火、水、風、光、暗或無。五屬性每階段附 match，必須以五種我方屬性為鍵，逐項給 `{out:1,in:1,bonus:false}` 形式的實測值。out 為我方輸出基礎倍率，in 為我方受擊倍率，bonus 決定是否另加屬傷百分比。無屬性省略 match，雙向倍率均為 1，屬傷不生效，其他效果按原規則結算。不得以示例值代替未知值。
- moves 按服裝 ID 列出已測攻擊範圍，爆發差異可用 `服裝ID:爆發級` 覆蓋。普攻可設 `normal:角色名`，預設同列最前。front、skip、back 按同列有效格從小到大選第一、第二或最後一格。fixed 指定 cell，all 取全部有效格。offsets 以錨點為原點，依序給欄、列偏移，首個命中格作主目標。空格與越界不命中。動態召喚預留 entities，現階段只能省略或給空陣列。

### 尚無首隊時先試組

只適用上面的 `fixed-v1` 範圍。複製模型至 `private/boss-script.json`，移除 team、seeds，保留已確認的首領技能、回合與圖鑑版本。

```powershell
node tools/solver.cjs boss-team --id new-001 --file private/boss-script.json --budget 12
node tools/solver.cjs boss-team --id new-001 --file private/boss-script.json --budget 12 --from P1
```

- 第一次按 SP、支援、傷害、生存挑選隊員。試算普攻及自動填技，避開受擊區，優先增益後輸出。後續會依 next 補生存、SP、支援或傷害，也會獨立另組隊伍。將 P1 換成實際候選編號。comparison 比較同一父隊的最佳換人結果，delta 是傷害差，先看可行性和擊殺回合再看傷害。這是有限預算的候選搜尋。
- 用 `--size 2 --allow 拉德爾,悠絲緹亞,海倫娜` 限制人數及可用名單。預設 8 人，可選 1～8 人。每次最多測 64 隊。同劇本、版本、人數與名單依角色集合去重，重複下令可繼續探索，tested 為新隊數。更換劇本後請重新選隊。試組用 +5 開潛能、每人至多三件可模擬服裝。carries 依技能估算輸出排序，初始一般裝備全為 23 分，純輔助魔獸裝維持固定分數。預設挑選圖鑑通用裝與相符副詞條，依受擊總量側重物防或魔防，須核對實際可用裝備。升裝須等使用者明確授權，換季不得沿用升裝權限，同回合刷溢傷不得改裝備等級。尚未探索同隊所有配裝或服裝組合。
- top 是可模擬的候選。若只有 diagnostics，依 loss、next 修正假設或換人，沒有正式候選檔案。選中後複製輸出的 file 到 `private/model.json`，補齊實際配裝與技能等級，取得獨立實測後再做下一步。P 號存在該首領研究庫，不能用於正式 solve 或當成擊殺紀錄。
- 新建的單一無屬性劇本會排除技能的屬性增傷與光屬追加，保留其他效果。裝備和養成的屬傷在無屬性下不計入傷害。舊鎖定劇本不會重寫。area 是我方受擊格，無法代表敵方弱點。

### 遇到動態召喚或多部位無屬性王

先用 boss-log 記錄對照組，暫緩鎖定。圖鑑列出的技能不保證已可模擬。

1. 墨菲亞的海邊度假會召出兩種假面，白日夢兔女郎會召出一隻兔女郎之魂。現有 ET 專用邏輯不能處理這三種召喚物。記錄施放前後的空位、登場和首次可動回合、SP、增益對象、普攻、施技後自毀與再召。需要能識別主人及各次召喚，區分合法退場與陣亡，釋放格子並重置新個體狀態。逐輪重播和去重需涵蓋這些事件。
2. 同一隊只改屬性增益或弱點位置，分別核對無克制時的傷害、每招覆蓋部位、弱點命中及每格連鎖。再測首領施招、驅散與爆發窗口。202612水會戰王支援同機制弱點改位，無法改成其他屬性。其他期別使用上述 parts-v1 模型，按期別固定屬性或明列已測得的轉相回合。
3. 新模型通過快算與重播對照後，才用命中弱點數、關鍵回合傷害、SP 及存活評估不同隊伍。候選共用相同預算，每次只換一個變因並保留完整重播。

## 3　實測核對與鎖定

把獨立實測寫至 `private/traces.json`。格式為 `{"id":"new-001","traces":[{"seed":1,"source":"錄影名稱與時間","turns":[...]}]}`。seed 從 1 開始。提前擊殺只記到擊殺輪。每輪一列六個非負整數，依序為開始 SP、支出 SP、結餘 SP、該輪傷害、全隊本輪受到的直接扣血合計、驅散人數。回合傷害含敵方回合末持續傷害，最終達標另扣最後一次敵方回合末傷害。禁止將 probe 的模型預測抄回當成實戰。

```powershell
node tools/solver.cjs boss-log --id new-001 --file private/traces.json
node tools/solver.cjs boss-probe --id new-001 --file private/model.json
node tools/solver.cjs boss-lock --id new-001 --file private/model.json
node tools/history.cjs verify --season new-001
```

probe 的 first 標出第一個不符的回合與兩側讀數。缺實測、實測不符、假說待測或模型不支援時，留在研究階段。lock 使用同一個 boss.sqlite，僅發布模型及對照軸到當期建庫來源。這項檢查核對輸入資料，不能認證來源真偽。建檔資料有誤時建立新 ID 修訂。

## 4　回到低用量搜尋

需要切換時先確認沒有工作正在進行。啟用後保留原期的唯讀封存與實測紀錄。

```powershell
node tools/solver.cjs season-activate --id new-001
node tools/solver.cjs status
node tools/solver.cjs best
node tools/solver.cjs hunt --workers 2 --budget 128 --brief
```

後續只讀 AGENTS.md 和單行摘要。對兩條候選可用 compare 與 mix。共用搜尋不填 T，先確認 kill，再看 aim。已擊殺時用完整劇本嘗試提前擊殺。舊版 challenge 限指定專項，不作通用入口。不要在每輪貼資料或重讀研究檔。只有實機與重播不符、發現新機制或版本變更時再開研究流程。

## 預演與正式紀錄

新建及復刻期別從預演開始。啟用首領只切換期別，預演擊殺也存入 F。依[轉正指南](../../../docs/gear-records-preview.md)查看各配裝組，取得使用者明確指示再轉 R1。未擊殺的 R1 只作開發基準。新期一般裝備預設全 23，按件授權不可跨季。理論結果依實際分配分組，不能自動轉 R。
