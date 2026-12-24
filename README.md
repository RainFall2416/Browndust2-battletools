# <img src="assets/solver.png" alt="" width="48" height="48"> Kazran · BrownDust2 Battle Tools

執行 `node tools/solver.cjs status` 或 `npm run solver -- status` 查詢目前狀態。桌面操作與 AI 共用同一個入口。舊版自動化請改用 `tools/solver.cjs`，原排軸格式仍可重播。

## 首領暫定期間

先執行 `node tools/solver.cjs status`。若 pending 為 true，名稱與屬性尚未確認，只開放研究與自由試算。依 next 讀取草稿，勿將未知屬性視為無屬性。202612 水會戰王的原始離線頁與完整重播庫保留在本機 `private/solver/archive/water-001/`。使用 `node tools/history.cjs verify --season water-001 --id R16` 抽查，封存資料不進 Git。

換季時若新王尚無資料，先停止所有工作，使用 `node tools/solver.cjs boss-init --id 新期別` 建立空草稿，再執行 `node tools/solver.cjs season-archive --season 舊期別 --id 新期別`。共用圖鑑保留。新期只有完成實測與模型鎖定才可用 `season-activate` 進入預演。

## Windows 啟動與停止

安裝 Node.js 24 後，在專案根目錄雙擊 [啟動求解器.cmd](啟動求解器.cmd)。程式會先模擬當季有效重播，顯示擊殺結果與下一個要測的回合。只需設定裝備件數、worker 數與批次大小，輸入 Y 確認。未指定的部位維持 23 分。已有同級紀錄時會鎖原裝。啟動後可關閉視窗，求解器在背景繼續執行。

雙擊 [關閉求解器.cmd](關閉求解器.cmd)，輸入畫面上的工作序號只停一條，輸入 A 停止全部。等待目前批次寫入完成，不會強制終止其他 Node 程序。操作僅限目前啟用的首領。每次啟動的結束摘要或錯誤寫入 `private/solver/solver-logs/<期別>/`。

PowerShell 也可直接帶入參數，以下為獨立操作範例。

```powershell
.\啟動求解器.cmd --workers 8 --budget 400000
node tools/solver.cjs monitor
node tools/solver.cjs loop-stop  # 僅有一項工作時
.\關閉求解器.cmd --all
```

共用啟動不填回合。未擊殺先找首殺，擊殺後測上一個我方出手回合或更早。例如劇本有五輪時，T9 擊殺就先試 T7。若已在 T5 擊殺就試 T3。原劇本仍完整重播。同回合刷新溢傷不算縮短。首輪擊殺後自動停止。只有水王專用操作才會指定 T13 或 T15。

正式期預設持續搜尋，換用另一份短劇本時會回報下一步並釋放原工作。限跑一批加 `--batches 1`。預演預設 2 workers、每批 128 次提案、只跑 1 批，持續預演需加 `--continuous`。其他可用設定包含 `--season`、`--group`、`--gear locked`、`--intervene` 及三種 24 分件數。執行中的同一目標不會重複啟動。

## AI 求解器

在專案根目錄使用 Node.js 24 執行 `node tools/solver.cjs status`。模型操作指引見 [AGENTS.md](AGENTS.md)。模型挑選目標和預算，本機 worker 搜尋、去重、重播及續跑。CLI 不會呼叫外部模型、連接遊戲或修改實裝。以下指令只輸出單行摘要。

```powershell
node tools/solver.cjs best
node tools/solver.cjs hunt --workers 2 --budget 128 --brief
node tools/solver.cjs progress
```

每個種子每 512 次提案或到達上限時寫入檢查點。工作鍵包含期別版本、策略程式、種子內容、模式和亂數流。相同工作由 SQLite 租約保護。不同工作仍以完整配裝、羈絆、技能、站位、出手、爆發、英雄和致命設定比對。相同開場及同傷害都不會直接排除。精確索引隨試算量增加，長時間執行前應確認本機磁碟空間。不要刪除正在使用的 SQLite 檔。

新建與復刻首領一律先預演，完整結果只進 F。使用者確認後才能把指定同級組最佳 F 轉成 R1。請見[預演轉正及理論配裝指南](docs/gear-records-preview.md)。未擊殺 R1 是開發基準。正式榜以最早擊殺回合優先，同回合只在相同配裝與條件下比較溢傷。輸入 `node tools/history.cjs success` 查看 current、byTurn 與失效標記。實際擊殺可以早於排軸長度。只有刷新紀錄才新增 R 號，其餘已驗證的完整重播歸入失敗歷史。詳見[重播、失效與恢復](history/README.md)。

### 配裝與並行搜尋

- **新搜尋的一般裝備預設 23 分。** 只有在使用者授權縮短回合時，才輸入 24 分武器、毒蛇之手、手部的可用件數。純輔助魔獸裝依圖鑑固定，不佔額度。同回合刷新鎖定有效紀錄的原配裝。
- `status` 顯示預設件數與階段。新搜尋一般裝備預設 23 分。指定原軸續搜保留原裝，舊資料依原版重播。
- 同回合刷溢傷保持等級。solve 和 hunt 固定各自種子等級，mix 換人取 A 的等級。已有完整新紀錄時，等級配置不同的同 T 後續軸不能取代它。舊 R16 僅有面板，無法還原完整等級，保留原基準與既有202612水會戰王 T15 的分數限制。
- hunt 可用 `--workers 1` 到 `--workers 24`。4 萬提案以上預設上限 4，較小批次上限 2，受本機可用處理器數限制。每條額外亂數流至少分配 4,096 個提案，所有工作共用總預算、資料庫與去重。普通 solve 仍按每條種子的累計上限續搜。單次提案的指紋只寫一次，未完成的批次有復原清單，程序異常終止後等租約到期由後續工作回收。

### 202612水會戰王的引擎與換季

| 檔案 | 適用範圍 |
|---|---|
| [raid-rules.js](src/raid-rules.js) | 共用的 5×5 座標、範圍、換位、動作編碼、回合奇偶與分段取整。使用前先核對新首領適用性。 |
| [raid-202612-water.js](src/raid-202612-water.js) | 當季兩支腳本共用的招式範圍、部位護盾、充能、角色及陣型規則。每次建模各自建立站位表。 |
| [raid13.js](src/raid13.js) | 舊版短軸重播，保留原本的固定參數。 |
| [raid15.js](src/raid15.js) | 現行 T13 和 T15 快算及重播，支援圖鑑參數、單 ET 和雙 ET。 |

水王已封存，三個專屬檔案繼續供當季版本複算，保留載入路徑及歷史重播。先比對實測機制與通用模型，符合才使用。僅已確認同機制復刻可沿用 `water-v1`。其他情況另建具版本號的當季模型，核對重播後才啟用。共用規則只是計算元件，不代表已完整支援新首領。

### 202612水會戰王 T15 與 T13 持續搜尋

在專案根目錄先用 `node tools/solver.cjs loop-status` 確認目標尚未啟動。分別在兩個終端機各跑一條，或依 [AGENTS.md](AGENTS.md) 在背景啟動。16 和 8 是工作執行緒上限，沒有綁定實體核心。

```powershell
node tools/solver.cjs loop --season water-001 --target 15 --workers 16 --budget 300000
node tools/solver.cjs loop --season water-001 --target 13 --workers 8 --budget 400000
```

- 每批自動換亂數流及探索回合，T13 每四批輪替其他陣容。省略 `--batches` 就持續搜尋，短測可加 `--batches 1`。每批預算由所有工作執行緒共用，無須 AI 逐批發送指令。
- T15 僅在固定等級刷新開跑基準時達標。T13 擊殺或更早擊殺優先，兩邊都停止。T15 先刷新時，T13 繼續跑。磁碟剩餘低於 8 GiB 時暫緩開新批，每 30 秒重查。
- 各目標由一個主執行緒集中寫入同一個首領庫，SQLite WAL 依序提交短交易。模擬和 HTML 產生都在寫入鎖外執行。兩頁共用同一份快照，較舊的輸出無法覆蓋已發布的新版。失敗歷程預設展開最新 2,000 筆及全期高亮。較早的重播壓縮保存在同一個離線 HTML 中，依篩選條件解壓。詳見[歷史查詢](history/README.md)。
- `loop-status` 顯示每個目標的存活狀態、已完成批數、提案、實算、已驗證重播、鎖定重試及最近一批等待時間。執行中有 `pending` 屬正常。若 `expired` 持續非零、批數長時間不變或狀態為 `error`，先查程序和剩餘空間，保留資料庫與 WAL。
- 要暫停時用 `node tools/solver.cjs loop-stop --target 15` 或 `--target 13`，待該批寫完再確認 `running` 為 false。換季前停兩邊。重開機或程序結束後需重新啟動，已測指紋會保留。

### 跨批次停滯與離線頁發布

`hunt` 將進度保存在當期首領庫，依目標回合、ET、裝備條件與失效標記分開。全期同條件最高傷害連兩批沒突破，第三批起輪替片段重組、爆發轉移與擴大變動。優先探索其他傷害、SP 餘裕與生存配置，保留原本的逐批去重及完整重播。手動指定種子或分組仍遵照指定範圍。觸發轉向不代表已搜盡所有排軸。查看 `loop-status` 的 trend 與 cycle 可追蹤停滯及輪替進度。

Windows 瀏覽器讀取 HTML 時可能短暫阻止檔案替換。發布遇到 EPERM、EBUSY 或 EACCES 會在 SQLite 寫入鎖外等待，最多重試五次。仍受阻時，已入庫的搜尋結果保留，`loop-status` 的 pageRetry 顯示待重試檔名、錯誤與重試時間。下次有新資料即重新發布，沒有新增資料時，30 秒後的下一次搜尋也會補發。若搜尋已停止，解除佔用後執行 `node tools/history.cjs build` 和 `node tools/history.cjs check`。瀏覽器顯示的兩頁可能暫時不同步，以首領庫為準。

首次開啟舊版可寫入首領庫時自動更新歷史檢視表，不改既有重播、編號與去重指紋。唯讀封存庫保持原樣。

### 202612水會戰王 T15 提高溢傷

本期 `loop`、`hunt`、`best`、`solve`、`challenge`、`reverse`、`explore` 可帶 `--weapon24`、`--ring24`、`--gloves24`，各 0～7，未指定為 0。例如 `node tools/solver.cjs hunt --target 13 --weapon24 1 --ring24 2 --budget 12000 --brief` 最多使用一件武器、兩件毒蛇，手部維持 23。明確指定舊模式或原軸時保留原配裝。

初始化時按陣容挑選有效起點，將一般裝備調到 23 分後重播。直接傷害佔可穿裝備隊員合計至少 1% 者列為輸出。按實際穿戴部位分配，毒蛇額度不會替換其他飾品。逐部位實算可行組合，每一步最多保留 8 組，再以較早擊殺及較高結算傷害排序。這是估算，持續傷害、召喚物或增益貢獻未列入直接傷害佔比。換隊時重算，批次內固定裝備。額度池只儲存對應關係，完全相同的重播沿用原流水號。

`loop-status` 的 loadout 會列出件數上限 limits、使用量 used、輸出人數 outputs 和角色配裝 actors，依武器／毒蛇／手部排列。完整啟動流程見 [AGENTS.md](AGENTS.md)。

`node tools/solver.cjs hunt --target 15 --turn 15 --budget 300000 --workers 4` 會鎖定同一套裝備等級，使用獨立亂數流測試出手、技能、站位和爆發，核算我方 T15 結算。已有完整紀錄時使用紀錄的分數，否則本期預設使用一般裝備全 23 的起點。明確指定 `--gear locked` 時必須有完整的同回合紀錄，只有面板時拒絕啟動。可指定同分數的種子。有同級完整紀錄才算刷新差距，否則先算距首領 HP 的差額，over 是最佳擊殺溢傷。已達成較短擊殺時停止 T15 搜尋。多程序同時工作時，以首領庫最後的有效紀錄為準。

### 從不同失敗陣容找突破

`node tools/solver.cjs hunt --groups 3 --budget 30000 --workers 2` 會從當期相同條件的 T13 未擊殺重播按成員分組，包含 challenge 獨有的重播，排除失效與重複輸入。限定 water-v1，預設雙 ET、全致命，配裝依期別決定。單 ET 加 `--et 1`。每批 1～4 組，依各組最高傷害排序。下一批可加 `--offset 3`。搜尋期間名次可能變動。

各組保留最高傷害軸，從前段名次、逐輪強項與抽樣重播挑出 SP 和剩餘血量比例較好的起點。可用 `--turn 11` 加選指定回合。總提案量先均分給各組，再分配給各組起點。跨隊只取相容站位和出手順序。輸出 available 為可選隊數，core 為202612水會戰王第 4、5 格隊員，count 為該組歷史軸數，tested 含去重與快取命中，best 包含舊起點，gain 比較同組起跑時最高傷害。刷新須完整重播，最優僅限已測範圍。

### 戰術分析

```powershell
node tools/solver.cjs cause --id F680 --turn 11 --slot 8 --kind skill
node tools/solver.cjs constraint --id F501 --turn 15 --start 23 --protect 3
node tools/solver.cjs reverse --turn 11 --damage 38000000000 --sp 10
node tools/solver.cjs explore --slots 4,5 --turn 13 --limit 3
```

四條指令只輸出單行摘要。省略 `--id` 自動取有效起點；202612水會戰王沿用 hunt 的 `--target 13|15`、`--et 1|2`、全致命與配裝限制。指定 ID 時自動推斷軸長及 ET。`cause`、`constraint` 也可檢查其他當期配裝。固定劇本沒有可切換的潛能，換人請在建檔階段用 boss-team。重查可傳 `--since 上次cursor`，摘要相同時只回 unchanged 與 cursor；搜尋仍會執行。測試用 ID 僅適用 water-001。

- **cause：單項調整。** 同一套配裝與其餘決策固定，從 T1 逐次重播。`--kind` 可選 skill（整招改普攻，含移除爆發）、burst（同招降至零爆發）、hero（取消該輪英雄行動）、order（與上一位交換出手）、position（與下一位交換格位）。`--slot` 以 1 起算，指改動發起者。保留 ET 登場時序。按結算傷害差絕對值取前 `--limit` 筆（預設 3，最多 6），不寫入候選。net、now、later 是改動後減原軸的總差、當輪及後續差；當輪包含接續敵方結算，末輪扣除敵方持續傷害。sp、links 為該輪差值。peak 是絕對差最大的回合，hit 為該輪直接傷害差最大的隊員、傷害差及身上增益數量差。blocked 列常見不可行原因及次數。各項效果會交互影響，不能相加預測多項改動。
- **constraint：固定動作，唯讀比較戰前效果。** `--start` 指定我方 `--turn` 開場 SP 下限；`--protect 3` 要求第 3 格在該輪之前避開「收縮水壓」驅散，其他隊員獨立判定。未指定時只要求整軸可行。trials 首筆為原設定，trigger 列首領回合、增益數和門檻；payment 列首次減費差異、全隊支出和減費來源（回合、角色、技能）。blocked 的分支不計結算傷害。best 在符合條件者中優先較早擊殺、再比總傷，平手沿用原設定。required 代表所有可切換組合都已測過且只有一組達標。`cause --kind effect` 可用 `--slot` 限定開關持有人。一般 `cause` 未指定輪次與類型時只附必要設定。
- **reverse：倒推指定回合條件。** `--turn` 指軸內我方奇數回合，預設末輪。可沿用 `--start`、`--protect`。`--damage` 累計傷害、`--round` 單輪傷害都截至該輪我方結算，`--sp` 是行動預付後餘額，`--links` 是該輪連鎖。未設 damage 時以擊殺為目標，T15 末輪要求嚴格刷新或提前擊殺；可明設 `--damage 0` 只求其他條件。從目標輪往前調整技能、爆發、順序和站位，保留差額小或 SP 有餘裕的候選，嘗試從前輪轉移爆發。每次從頭快算，按各項相對不足比例之和排序，保護失敗計 1，同分先比擊殺回合，再比結算總傷。before、at 是原軸及結果，missing 列未滿足的差額，edits 列改動回合。prefix 是進入該輪前的累計值及維持該輪輸出時所需的累計值；改前段後須重新驗證。met 只代表指定條件。提早擊殺沒有後續輪的 SP、連鎖或單輪傷害可供採計。
- **explore：陣容結構探索。** 從有效同條件排軸（含 challenge）取每格人選，`--slots` 選 1～2 個非 ET 格，預設 4,5。交替嘗試已見陣容與池內尚未出現的組合。保留起點等級，換入對應隊員的裝備、羈絆和技能，分別套用起點及來源軸時序。每組取較佳可行起點，以相同預算續搜。`--offset` 從 0 起，`--limit` 預設 3、最多 6；入庫後順序可能改變。available 包含尚未驗證的組合，blocked 只表示本次未取得可用起點。peak 是相對原軸傷害差最大的輪次與差值，focus 列指定輪的傷害差、餘 SP、連鎖，life 是最低剩餘血量百分比，gain 是相對該組續搜前的傷害增量。`--turn` 只選比較輪次。

202612水會戰王目前只支援黛安娜「魔法革新者 +5 潛能」自身防護罩 `shield`，保留召喚與其餘潛能，整場固定。只有使用該技能才比較開關。`hunt`、`solve --mode auto`、`reverse`、`explore` 自動測試各設定，沿用原預算，分開去重及快取，最佳設定有變時列 effects。指定單一動作策略仍固定戰前設定。例：F501 關盾後，T12 黛安娜增益 9 個，低於 10 個的驅散門檻，保住水上精靈減費；T13 花 18 SP，T15 正好有 23 SP。開盾則差 1 SP。

reverse、explore 的 `--budget` 為每個可行起點的快算上限（1～5000，預設 1200、320）。有限搜尋不保證全域最優。僅保存完整模擬、輸入往返及重播通過的最佳候選；added 表示新增，既有輸入沿用原號，record 才代表新紀錄。新增時自動更新離線頁。可用 `node tools/history.cjs verify --id 編號` 複查。

### 讓模型決定怎麼組合

```powershell
node tools/solver.cjs compare --seeds F680,F1002
node tools/solver.cjs mix --seeds F680,F1002 --take "1:position+order,11:skills|1-5:all,13:hero"
node tools/solver.cjs mix --seeds F680,F1002 --budget 2500
node tools/solver.cjs challenge --target 13 --rounds 30 --budget 2500 --random 12220031
node tools/history.cjs audit --id 批次ID
```

- `compare` 只回傳兩個傷害總數、不同隊員和逐輪差異。turns 每列為回合、A 該輪傷害、B 減 A、兩者預付後可用 SP、不同欄位。傷害受之前回合影響，選好接法後由 mix 從 T1 完整驗證。
- `mix` 以 A 為底，從 B 取代所選回合的 position 站位、order 順位、skills 技能連同爆發、hero 英雄或 all 整輪。逗號串起同一個方案，直線分隔最多 16 個想法。用 `team:4+5` 移植第 4、5 位隊員的角色、配裝、羈絆和各輪技能。隊員從 1 起算，ET 跟隨召喚者。不同角色間不直接套用技能編號。最終受202612水會戰王引擎可用組合限制。A、B 須同目標、ET 數和致命模式。
- 省略 take 即由本機嘗試兩軸前後段、單輪或整套欄位及隊員組合。可選 budget 讓最多三條最佳新軸各深搜指定次數，已有達標軸時停止後續深搜。gain 是相對較強來源的變化，gap 是距目標差額。重複時若有完整重播，單一指定接法會回傳 prior。mix 與 solve 按完整輸入去重。
- `solve` 同批只能一種目標。選種可用 seeds 或 target、tier、et、crit、limit。配裝 tier 可用 standard、weapon、gloves、both、crossWG、crossGW、partial，et 為 1 或 2，crit 1 強制致命、0 採期望值。模式 auto、order、position、skill、burst。每條種子的陣容、裝備和召喚時機固定。相同 random、種子及模式增加 budget 可續跑，另換 random 開新工作。busy 代表已有工作，cached 代表已完成。租約 120 秒。
- 嚴格新軸用 `challenge`。目前限定 T13，budget 是每輪提案量。每輪選一條經過完整重播的軸，與已保存的行動指紋比對，忽略未登場的 ET，並檢查舊長軸的 T13 前綴。重送另開亂數流。本機未保存的舊試算無法逐條核對。audit 驗證整批的完整性、去重及結算。
- 一般查詢含 `status`、`progress`、`boss`、`skill --id Dalvi_3`、`gear --id icon_equipment4504_88` 和 `turn --id F680 --turn 13`。turn 依出手順序回傳姓名、格號、技能序號、爆發。status 和 progress 可加 `--since 上次cursor` 只查變動。

## 圖鑑更新及換季

### 首次遇到的首領

不需要上一期資料、舊軸或 T15 成績。先使用 `node tools/solver.cjs boss-init --id 新ID` 建立空白首領庫。使用 `boss-log` 匯入觀測與對照組，`boss-gaps` 查待測項目，`boss-probe` 逐輪比較模型與實測，`boss-lock` 鎖定後再驗證與切換。完整指令與資料格式見[從零建檔](skills/solver-add-boss/references/first-encounter.md)。

建檔時可投入較多推理來選擇實驗、推導機制與核對例外。證據表保留在同一個首領庫，日常搜尋只讀已定版的設定與排軸。啟用後使用 `status` 的 next，再用 `compare`、`mix`、`solve` 或 T13 的 `challenge`。AI 只在需要判斷下一批策略時取得摘要。

未定隊伍時，給 `boss-team` 不含 team 和 seeds 的首領劇本。它會從本期圖鑑選支援的角色與服裝，以基準配裝試組並依存活、SP、連鎖和傷害換人。加 `--from P1` 可比較替代隊。模型挑選候選、核對可用角色與配裝，再用 boss-probe 比較實測。P 號留在研究庫，只有經過實測核對的配置才可鎖定。詳見[適用範圍與驗證](skills/solver-add-boss/references/first-encounter.md)。

`fixed-v1` 使用自由排軸的通用模擬，限單一中性非弱點、固定時序與已驗證的同隊配置。支援站位、出手順序、技能、爆發、受擊、驅散門檻與 SP 變化。若需要血量轉階段、反擊、多部位等其他機制，可先建檔研究，必須擴充並驗證相符的引擎後才可正式排軸。觀測須來自可核對的遊戲資料，程式不登入或操作遊戲。

### 同機制 202612水會戰王復刻

新增當季首領請參閱 [solver-add-boss 技能文件](skills/solver-add-boss/SKILL.md)，內含輸入欄位、棋盤座標、移植種子與驗證流程。

圖鑑來源在 `data/catalog/<版本>.json`，各期共用 `private/solver/catalog.sqlite`。建立新版本時複製上一版來源到 private，依 characterId、costumeId、weaponId 修改或新增完整項目。每套服裝需有 0 至 5 級各兩種潛能。圖鑑完成不代表專項技能已實作。

一期一隻首領用一個 ID，即使復刻也建立新 ID。專案內的 `private/solver/current/<ID>/boss.sqlite` 同時保存首領、代表軸、成功和失敗重播、去重索引與檢查點。`seasons/current` 是可攜的當期建庫來源和版本鎖。日常歷史查詢只用 SQLite。

`season-new` 先在 `private/solver/drafts/<新ID>` 新建獨立首領庫，只移植指定種子並重算，編號從 F1 開始。確認資料後先停下搜尋再執行 `season-activate`。這會把舊庫和原期建庫來源一起移入 `private/solver/archive/<舊ID>`，啟用新庫並重建 HTML。舊庫以 `--season 舊ID` 唯讀查詢，需要續算時重新啟用。不要覆寫已發布的圖鑑與鎖檔。

以下是假設202612水會戰王復刻的示範。先備妥完整圖鑑及首領 JSON，例如 `{"name":"202612水會戰王復刻","hp":71070033000}`。未指定欄位沿用來源期別。benchmark 填入本期 T15 基準總傷害，不填溢傷。沿用圖鑑可省略 catalog-add 及 --version。

```powershell
node tools/solver.cjs catalog-add --version bd2-next --file private/catalog-next.json
node tools/solver.cjs season-new --id water-002 --version bd2-next --boss private/boss-next.json --benchmark 96000000000 --seeds F680,F950
node tools/history.cjs verify --season water-002
node tools/solver.cjs season-activate --id water-002
node tools/history.cjs verify --season water-001 --id R16
```

目前自動排軸支援 water-v1 機制及 carry71 配裝規則。可改首領名稱、HP、部位、弱點和既有機制的部分門檻。其他首領的新技能、結算規則及角色組合需要額外的引擎支援。引擎原始碼有變時鎖檔會阻止使用舊結果續算，須用相符版本驗證歷史。Git 保留共用圖鑑與當期精簡來源，過季資料、測試輸出、舊版 JSON、SQLite 和產出 HTML 留在本機。換電腦前另行備份本機封存及 private。

## 玩家離線頁

首次使用執行 `npm run build`，開啟 `solver.html`。暫定期間，兩個歷史頁提供本機封存入口。啟用已驗證的首領後，執行 `npm run history:build` 產生當期歷史頁。當期 hunt、solve、mix、challenge 有新重播時自動更新兩個歷史頁，已開啟的瀏覽器重新整理即可。頁面全程離線，無須伺服器。以下下載連結屬於既有 0.3 發行版。

**[下載 0.3 玩家包 ZIP](https://github.com/accleracter/Browndust2-battletools/releases/download/v0.3.0/Tide-0.3-Offline.zip)**　·　[只下載自由排軸](https://github.com/accleracter/Browndust2-battletools/releases/download/v0.3.0/Tide.html)　·　[只下載歷代排軸館](https://github.com/accleracter/Browndust2-battletools/releases/download/v0.3.0/Tide-History.html)　·　[發行說明與原始碼](https://github.com/accleracter/Browndust2-battletools/releases/tag/v0.3.0)

舊版 0.3 玩家包保留原檔名。解壓縮後可用 Edge 或 Chrome 開啟，無須安裝、登入或連線遊戲。

- **自己排軸**　雙擊 `Tide.html`，點「新增」從空隊開始，也可以用隊友發來的 JSON 繼續排。
- **看 16 條代表軸**　雙擊 `Tide-History.html`，點「示範模式」播放每輪出手與站位。點「傷害核算」檢視血線和末擊，點「逐輪對比」對照兩條路線。
- **改一條歷史軸**　在排軸館點「匯出排軸」，回到 `Tide.html` 點「匯入」。0.3 已支援保留狂潮行動。自由模式按通用規則估算傷害，歷史成績請在排軸館複算。

在瀏覽器裡編排《棕色塵埃 2》的公會聯合戰和魔獸追蹤者行動。可以從空隊開始，自己加角色、寫技能、換站位、查 SP 和冷卻，也能匯入朋友的方案繼續改。

**需要舊版專項複算時**，在發行頁的 Assets 中下載 Source code (zip)，解壓後用 Edge 或 Chrome 開啟 [index.html](index.html)，保留全部子目錄。

| 入口 | 用途 |
| --- | --- |
| `solver.html` | 單檔離線排軸，內含角色、服裝、技能與傳說裝備資料 |
| `solver-failures.html` | 未達目標的完整排軸，包含逐輪重播、傷害差額、裝備與匯出 JSON。 |
| `solver-history.html` | 當期成績、逐輪重播、代表方案、5×5 站位、SP 與增益核對。詳見[複算說明](history/README.md) |
| [index.html](index.html) | 多檔案完整版，包含自由排軸和專項複算入口。保留所有子目錄 |
| [replay.html](replay.html) | 舊版水之統治者 T13 / T15 專項模型，複核對應版本的存檔 |
| [FORMAT.md](FORMAT.md) | 自由方案、舊回放格式與計算約定 |

## 第一次排軸

1. **從空隊開始。** 點選「新增」，選公會聯合戰或魔獸追蹤者。選擇空白編隊、全普攻練習隊、範例軸或複製當前方案。我方行動列可以從 1 輪到 20 輪。
2. **配隊。** 點「新增隊員」搜尋角色，勾選服裝、強化等級和潛能，加入編隊後確認面板。點「編輯技能」能調整已選的服裝。也可自建角色或從其他自由方案借用隊員。
3. **排動作。** 在每個 T 標籤選擇服裝、爆發或待機。拖動順位或按上下箭頭換序。點姓名後點棋盤可移動或交換，桌面端也可以拖動。點選每行最右側的傷害或輔助按鈕，設定命中數、弱點並核對增益。
4. **設首領事件。** 切到「首領覆蓋」畫出受擊範圍。在「回合設定」填入驅散門檻、SP 增減、直傷係數、額外傷害和備註，也可以複製、插入或刪除回合。公會戰可單獨指定蘭斯洛特行動。
5. **檢查和比較。** 紅色標記提示 SP、冷卻和指令衝突，保留後續預演。點選「試填普攻位」預覽自動草稿，或用「試排順序」比較本輪兩人互換。兩種操作都需要按下「套用」才會寫入。可用撤銷和重做還原編輯。

想快速驗證站位的作用，可在公會戰範例中選 T1 芮彼泰雅，將她從中央移到角落，再看 T3 的預付餘量。也可以把 T3 末位的海倫娜上移，比較客棧的目標和明月的冷卻時間。

## 給隊友看，或讓隊友繼續改

- **可編輯**　「匯出方案」或 Ctrl+S 儲存 JSON。將 JSON 和單檔版發給隊友，對方點「匯入」即可修改。JSON 內含陣容、參數、備註和每輪設定，分享前檢查自填資訊。
- **只看圖**　開啟「整軸總覽」匯出 PNG，或列印並另存 PDF。圖片的紅實框表示命中，紅虛框表示額外覆蓋。長名稱會截斷，精確資料以 JSON 為準。
- **保留多個版本**　瀏覽器本機僅自動儲存當前自由草稿。新建、匯入或清除瀏覽資料前，請分別匯出重要方案。不同裝置、檔案位置及瀏覽器的草稿不保證互通。
- **舊檔轉入**　自由模式匯入歷史 JSON 後選一條方案。轉換保留可對應的技能、順序、站位、爆發及面板資訊。需補錄首領行動與命中部位，歷史計算結果不會帶入。

## 計算範圍

單檔版內含 [BD2DB](https://browndust2-db.souseha.com/tw/stat-calculator) 的 88 位角色、194 套服裝和 193 件裝備。裝備分為 88 件角色專用 EX UR、30 件一般傳說 UR4 和 75 件魔獸 UR。服裝可選 +0 至 +5 與潛能全開、全關。

- 練習隊沿用原陣容、站位和動作，預設 +5 開潛能。七人的配裝來自實測面板，羈絆由數值推估。芮彼泰雅和葛拉娜德已穿戴的非傳說裝備僅保留在個人配裝。新裝備預設煉製 22 分，可單件設定。魔獸 UR 固定 24 分。
- 「編隊與技能」可調整配裝。請填未加成的基礎資料，穿戴後的數字顯示在「目前面板」。更換角色時會先試算該輪傷害。完成本輪或前往後續輪次時會記錄裝備。匯出 JSON 包含各輪配裝、面板和增益試算明細。原有草稿會保留。
- 青框顯示當次技能範圍，紫色虛線標出持續光環。光環按站位重算，一般增益留在施放時命中的隊員身上。點行動列右側的傷害數字或「輔助」檢視開場、行動時及敵方行動前的增益。隊員倒下後不再出手。
- 公會聯合戰最多 9 個行動位，魔獸追蹤者最多 5 個。自由排軸支援同部位連鎖、保鏈、弱點、部分條件增傷、持續傷害、出血引爆、護盾與治療。首領動作和傷害通常需在「回合設定」填入。技能卡會列出部分尚未模擬的效果，未驗證所有服裝與爆發組合。
- 水王封存版的「建立方案」可選擇「公會聯合戰 · 水之統治者 Lv.15」，帶入本場 T1 至 T15 的首領行動、弱點和部位範圍。這份試算以七人與 ET001、全程必定致命、沒有觸發血量階段轉換為前提。T4 先驅散再受擊與傷害基準由實戰推估。其他服裝的命中範圍可能需要手動指定。蘭斯洛特充能顯示在每輪開場，召喚技能須手選，直接傷害需手填。
- 「試填」按技能列表順序嘗試零爆發服裝，保留已指定的主動技能和待機。「試排」只比較本輪原順序和一次兩人互換。專項複算沿用原有陣容、首領與雙 ET 路線規則。

## 開發與複驗

使用 Node.js 24。建置、SQLite 求解和測試都只用內建模組。water-001 直接從首領庫執行專項測試。其他期別執行當期全部重播與通用引擎測試，不依賴已封存的上一期。

```sh
npm test
node tools/history.cjs verify
node tools/build.cjs
node tools/build.cjs --check
```

| 程式碼 | 用途 |
| --- | --- |
| [planner.js](src/planner.js) | 自由排軸結構、校驗、按序結算、試填和試排 |
| [teams.js](src/teams.js) | 練習模板和專項檔案轉換 |
| [book.js](src/book.js) 和 [bookdata.js](src/bookdata.js) | 角色與裝備查詢、服裝設定及排軸技能轉換 |
| [editor.js](src/editor.js) 與 [poster.js](src/poster.js) | 編輯、撤銷、檔案操作、列印及圖片 |
| [build.cjs](tools/build.cjs) 和 [history.cjs](tools/history.cjs) | 分別建置自由排軸與歷史頁面，並校驗輸出 |
| [history](history/) | 精選方案、歷史模型、逐輪核算和示範頁面原始碼 |
| [raid13.js](src/raid13.js)、[raid15.js](src/raid15.js)、[replay.js](src/replay.js) | 兩個專項規則快照及其複算入口 |
| [gear.js](src/gear.js) | 獨立配裝 API，輸入範例見 [專項測試](test/core.test.cjs) |

修改自由編輯器後重新構建單檔版。靜態託管時使用倉庫根目錄作為站點目錄，入口為 index.html。專案無須後端，網頁不請求外部介面。

## 授權狀態

本專案的原創程式、文件和排軸範例以 [MIT 授權條款](LICENSE) 釋出。複製或再分發時請保留版權及許可宣告。

這是玩家制作的非官方工具，與遊戲開發商及發行商無隸屬關係。遊戲名稱、角色與技能名稱用於識別適配物件，相關商標和第三方內容的權利歸各自權利人所有。
