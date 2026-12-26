# Kazran AI 排軸入口

新期建檔、預演轉正及理論配裝查詢先讀[操作指南](docs/gear-records-preview.md)。根目錄使用 Node.js 24，下列短命令省略 `node tools/solver.cjs`。

## 先確認期別與階段

先查 `status`。若 `pending:true`，依 next 進入當期草稿。新首領名稱與屬性欄位為 null 代表尚未確認，不得推定為無屬性，不填 T、HP、技能、門檻或隊伍。暫定期禁止啟動搜尋。已建立的草稿直接用 `boss-gaps --id 期別`，勿重建。建檔、實測及鎖定後才可依指示啟用預演。封存期別用 `node tools/history.cjs verify --season water-001 --id R16` 等指令唯讀核對。

**共用流程不指定 T。** 新王按實測填完整 rounds。啟動先重播有效 R，沒有完整 R 才用本期有效 F。target 是劇本長度，kill 是起點實際擊殺回合，aim 是下一個測試上限。kill 為 0 先追首殺，擊殺後測上一個我方回合或更早。允許跳過多輪。hunt 的 met 代表是否達到本次回合目標，won 表示有新紀錄。同回合刷新不代表縮短。正式 loop 會在同一劇本內重播新紀錄並更新 aim，首輪擊殺即停。跨劇本需重新取得工作，先檢查 next 與 loop-status。不得自行截短劇本或從外期補動作。T13、T15 只屬於 202612 水會戰王專項。

- 先看 `status` 及 `loop-status --brief`。舊正式期別保留歷史。新建或復刻從 `preview` 開始，啟用期別不會轉正。研究候選 P 不能直接升 R。
- 預演先小批 `hunt --season ID --workers 2 --budget 128 --brief`。每筆通過完整核對的結果都保留 F，包含擊殺與沒有改善的軸，成本較正式搜尋高。多次測試用 `preview-status --season ID --brief` 查各組，勿讀全庫。
- 只有明確要求準備或轉正才執行 `preview-prepare --season ID --group 組碼`。該期會停止接新批。若有 pending，等寫入完成後重查。未獲明確轉正指示就停在預覽。取消準備用 `preview-resume --season ID`，不自動重開搜尋。
- 使用者確認該期及該組後，原樣帶入 `preview-confirm --season ID --id F號 --revision 版本`。只產生 R1。用 `node tools/history.cjs verify --season ID --id R1` 和原 F 核對。已啟用該期才 build、check。intent 是續搜建議，僅在獲授權時執行。未擊殺 R1 只作開發基準，以原配裝追首殺。已擊殺繼續縮短，未獲指示不切換刷溢傷。多組用 `hunt --group 組碼 --gear locked`。固定劇本只支援模型指定長度，勿附水王專用參數。
- 同級依軸長、ET、致命模式及每個隊員槽的實際分配區分。相同件數可能屬於不同組。用 `node tools/history.cjs success` 查 byTurn。最快 T 有多組時 current 不給跨組最高傷害。用 `theory --id F號` 查該軸，`--mask 0` 查一格，`--limit 64` 補算可重建的 R 或該組最佳 F。缺格待比。勿把理論值當實際紀錄、可用種子或升裝授權。

## CPU 排程與快算

只在當期已啟用且獲准搜尋時啟動。正式期日常用 `start --cpu auto`，預演維持小批次。只查進度用 `loop-status --brief --since 上次cursor`。完整統計與核心綁定只在調校或異常時查 `loop-status`。使用者指定 worker 數時只給 `--workers N` 可保持固定，不要自行放寬上限。

| start 或 loop 參數 | 運作方式 |
| --- | --- |
| --cpu auto | 平衡模式，未指定 worker 時的預設。上限 8，優先使用較大 L3 快取。 |
| --cpu background | 同時遊戲時使用，上限 6，優先使用較小 L3 快取。 |
| --cpu full | 閒置時跨核心搜尋，預設上限 16，起始最多 12。 |
| --cpu cache | 固定 worker 數，優先使用較大 L3 快取。 |
| --cpu system | 固定 worker 數，交由作業系統排程。 |

前三種模式將 --workers 視為上限，依整機負載與等待比例逐批增減。Windows x64 偵測到兩組不等大的 L3 才嘗試綁定模擬執行緒，控制器與資料庫仍由系統排程。以 affinity.bound 確認實際數量，為 0 時沿用系統排程。無須管理員權限，不改其他程式設定。多條線共用主機時分別限制，總量自行加總。

- 同一個 loop 跨批共用 worker 與圖鑑。每條種子各自建立戰鬥快取。fixed-v1 快篩重用裝備面板，僅在已證明失敗的完整前綴一致時跳過。入庫仍須全程模擬與重播核對。更新引擎、圖鑑或換季前先正常停機。
- 看 perf 的 searchMs、theoryMs、publishMs 與結束時的 perSec 評估整體效益。last.cpuPct 是搜尋核心階段的程序 CPU 用量占整機比例。systemPct 含其他程式。last.db.workerMs 是各執行緒時間加總，不可當成實際經過時間。waitPct 包含排隊與資料傳遞，鎖等待另看 last.db.waitMs。比較時固定種子、提案量與配裝，同看 computed、verified 和正式紀錄。
- 無新成果的進度與下批去重合併提交。完整重播仍即時入庫。背景搜尋的離線頁依批次合併更新，排程滿 60 秒後於批次邊界發布，取得紀錄或結束時提前發布。pageRetry.code 為 queued 代表等待合併。異常中斷後用 history:build 補建並以 history:check 核對。勿重送已寫入的軸。

## 啟動求解器前先套用

先執行 `node tools/solver.cjs status` 和 `node tools/solver.cjs loop-status --brief`。**所有支援引擎的新搜尋，沒有給 24 分件數的部位一律 23。** 純輔助的魔獸裝固定，不占額度。一般盔甲與頭盔維持 23。升裝須由使用者明確授權縮短回合，停滯時不得自行增加。

按使用者給的上限輸入 `--weapon24 N`（武器）、`--ring24 N`（毒蛇之手）、`--gloves24 N`（手部），各 0～7，不指定即 0。不用指定輸出角色、格號或人數。三個數字順序固定為武器／毒蛇／手部。適用 water-v1 與 fixed-v1。舊模式只供原期別復現。

| 使用者要求 | 新搜尋指令範例 |
|---|---|
| 沒給裝備 | `hunt --budget 12000 --brief` |
| 一件武器、兩件毒蛇，手部全 23 | `hunt --weapon24 1 --ring24 2 --budget 12000 --brief` |
| 各兩件，交由求解器決定分配 | `hunt --weapon24 2 --ring24 2 --gloves24 2 --budget 12000 --brief` |
| 同回合刷新完整紀錄 | `hunt --target 已核對軸長 --gear locked --budget 12000 --brief` |

首次按陣容用 23 分重播。能穿裝備且直接傷害占可穿裝備隊員合計至少 1% 者列入輸出，排除 ET。只提升實際穿戴的對應部位，毒蛇額度不能用在其他飾品。件數不夠時會比較隊伍結算，優先較早擊殺，再比傷害。換隊時重算。每種額度獨立選種和計算停滯，相同實際輸入共用去重指紋與重播。查榜 `best` 帶同樣件數，未初始化的組合可能空白。`solve`、`challenge` 自動選種也支援件數。原軸續搜保留原裝，別將舊 seeds 混入新配額。

**驗收** 核對原線。若正在執行且授權切換，單線先 `loop-stop`，等 running=false。把件數實際寫入啟動命令，含實驗後恢復。從 `loop-status --brief` 確認 workers、gear、loadout。例 `auto-2-2-2` 的 limits 應為 [2,2,2]，used 為實際使用量，outputs 是輸出人數，actors 列出各人分數。有剩餘件數時核對是否有足夠輸出及適用裝備。首批後再看完整狀態的 last.workers、last.best 並核對重播。僅有 PID、status.grades 或 tier 不能證明設定生效。條件不符先停本線，禁止自行降回預設。手動 reverse、explore 用該線的 leader 或 last.best 及相同件數。

完整同回合紀錄自動鎖原裝。R16 只有面板，無法還原裝備。原有明確指定的 `--gear ring24`、`main24`、`all24` 保留供復現舊模式，不能混用件數。舊 all24 固定第 7、8 格，按件模式會自行判斷輸出。

根目錄、Node.js 24。先 `node tools/solver.cjs status`，下文省略 `node tools/solver.cjs`。全新或技能未知的王先讀 [建檔技能](skills/solver-add-boss/SKILL.md)，從 `boss-init --id 新ID` 開始。只模擬，不操作遊戲。AI 選目標、假設與預算；本機負責組裝、去重、驗證、入庫與離線頁。只讀單行摘要，勿掃 JSON、HTML、整庫或逐軸呼叫。重查 status、progress、cause、constraint、reverse、explore 可加 `--since 上次cursor`。

## 省 Token 的決策流程

- 監看本線先用 `loop-status --brief`，多線才加 `--target 當季工作軸長`，下次加 `--since 上次cursor`。unchanged 就不展開。next 是建議，monitor 讓本機續算，stopped 先查停機原因，inspect 看完整錯誤。不要為讀摘要喚起第二個搜尋。只在需要查 PID、各策略統計、配裝或異常時移除 `--brief`。
- 短測先用 `hunt --budget 12000 --brief`。best 對應 batchGap，gap 與 improved 以相同條件的全期最佳為準。正式搜尋的 verified 計通過重播的局部改善，預演計所有通過重播的結果。T15 同級有完整紀錄時 gap 以嚴格超越該紀錄為準。預設自動分配，測單一假設才加 `--phase local`、`splice`、`burst` 或 `range`，分別偏重微調、拼接、爆發轉移、廣域變異。phase 控制搜尋模式，仍有共用的起始片段與擾動。
- 需要推演時先用 `cause --brief --id 本期有效編號`。up 是可能改善的改動，risk 是更動後損失大的操作，trade 是換取餘 SP 的代價，blocked 是常見失敗原因。缺欄表示沒有對應樣本。保留 risk，先試 up，再評估 trade。若 next 提示 constraint、explore、mix，先看原因與候選編號，依下表調整。實驗前先按下方規範停本線。
- **202612水會戰王**（`water-001`）已封存，保留 `water-v1` 重播。專屬腳本已移至 `src/archive/water-001/`。`search.js` 供該期搜尋與完整重播，`short-replay.js` 供舊短軸重播，`rules.js` 保留當期規則。T13、T15 是歷史資料的引擎識別，不是通用目標。新首領先驗證 `src/raid-rules.js` 中可沿用的共用規則與現有模型。若無適用模型，另建當季專屬引擎，勿覆寫舊腳本。

## 先選一條指令

已封存的 202612水會戰王使用雙 ET、全致命。可加 `--target 15` 或 `--et 1`。下列 ID 僅示範 water-001，換季用本期有效 ID。前四條省略 `--id` 自動選種，細節見 [戰術分析](README.md#戰術分析)。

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

Windows 可直接用 `node tools/solver.cjs start --season 期別 --workers 8 --budget 400000` 在背景啟動，此命令已自行分離程序，勿再包一層 Start-Process。使用者雙擊的「啟動求解器.cmd」與「關閉求解器.cmd」使用相同控制器。用 `node tools/solver.cjs stop --season 期別` 等本批收尾，未授權全部停止時勿加 --all。預演預設一小批，只有明確要求持續預演才加 --continuous。AI 監看仍用 `node tools/solver.cjs loop-status --brief`。

### 202612 水會戰王指定雙線時才使用以下範例

每聊天室只管一個目標。先 `loop-status`，已 running 就追蹤。未啟動才在根目錄用 PowerShell 啟動對應 **一條**，不指定 batches，不逐批呼叫：

```powershell
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/solver.cjs loop --season water-001 --target 15 --workers 16 --budget 300000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/solver.cjs loop --season water-001 --target 13 --workers 8 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
# 已授權武器、毒蛇、手部各兩件 24，16 worker，取代上方的 T13 指令
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'tools/solver.cjs loop --season water-001 --target 13 --weapon24 2 --ring24 2 --gloves24 2 --workers 16 --budget 400000' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
```

- 低頻核對 running、batches、busyRetries、expired、實算增量和全期 trend。jobs、pending 可為進行中工作。自動選種在 T5、T7、T9、T11 比較累積傷害、下一輪 SP、存活與冷卻，保留互有優勢的種子。指定 seeds 或 groups 尊重原選種。連兩批未突破提高拼接、爆發與廣域探索占比，同條件依歷批驗證收益調整各模式預算。換組後 last.gap、gain 或新增 F 不能代替全期 improved。重查用 `loop-status --since 上次cursor`，unchanged 不展開。
- `loop` 預設每連續 6 批全期未改善自動介入一次，改善後重新計數。可用 `--intervene N`（至少 2）改間隔，0 關閉串聯。全程本機執行，不逐批呼叫 AI。cause 交替分析領先軸和當批最佳，從全部可行改動優先取正收益，否則交替考慮 SP 交換與敏感輪。reverse 用 `--focus` 給該輪三份權重，維持原擊殺或刷新目標。explore 從倒推結果輪換兩格、每次最多兩隊。下一批優先試倒推軸、換隊總分最佳及焦點輪有增益的候選，之後恢復輪換。T15 維持原等級。
- 低頻看 tactic 的 cycle、stage、focus、net、reverse、team。net 為單項改動差，負值代表原決策重要。verified 是換隊通過數，computed 是額外倒推與換隊快算，兩者不計入 hunt 統計。busy 表示鎖忙跳過。連兩次介入仍停滯、同一焦點反覆出現或無可用換隊時，AI 再檢查 constraint、改 ET、換種或 mix，記錄假設與結果。另開試驗或收到暫停要求先 `loop-stop --target 13`（或 15），確認本批寫完已停，不動另一線。遵守各自執行緒上限，試驗後未達標恢復本線。換季先停兩邊。
- T15 超過啟動時有效基準或更早擊殺就停；T13 在 T13 或更早擊殺才停。T15 刷新不影響 T13。另可在完整枚舉或有可驗證排除依據時停止，列出允許範圍、覆蓋、依據、有效最佳號碼。重複、停滯、單隊用盡均不足以證明。
- pageRetry 非 queued 且有檔名和錯誤碼時，先核對首領庫，暫停重新整理 HTML，繼續搜尋，勿重送。解除占用後 `node tools/history.cjs build`、`node tools/history.cjs check`。詳見 [README](README.md)。

要比較版本才跑 `node tools/benchmark.cjs --brief`，預設單執行緒、T13 與 T15 各四批，每批 12,000 提案。僅適用 water-001 啟用期間。詳細口徑見 [搜尋基準](docs/search-benchmark.md)。勿將抽樣改善當成破紀錄。

已確認固定時序的新首領可以用 `fixed-v1`。單體無弱點無屬性選 `single-neutral`，已測得各屬性、命中部位或轉相選 `parts-v1`。先讀[劇本與實測欄位](skills/solver-add-boss/references/first-encounter.md)。未確認屬性、血量觸發轉相、墨菲亞動態召喚或自毀保留在研究庫。封存資料與 HTML 不上傳。

## 從零試隊與低用量搜尋

先用 `coverage --file private/boss-script.json` 看這份 fixed-v1 劇本能試哪些效果。尚未建檔可用 `coverage --version 圖鑑版本` 看單體基準。eligible 為可入隊人數，usable 為服裝數，blocked 與 effects 說明排除原因。+5 開潛能僅代表圖鑑能力，帳號持有、範圍與條件要另外核實。缺少部位範圍、未解析效果、特殊形態與動態召喚不當成可用技能。舊 P 仍保留，新試組使用獨立版本，請從同版本的 P 接續。

1. 用 `boss-team --id 新ID --file private/boss-script.json --budget 12`，輸入當期劇本，省略 team 和 seeds。看 top、next、failure，必要時用同一命令加 `--from P號`。P 只是試組。確認角色、服裝與實際可用裝備，取得獨立遊戲實測，按指南做 boss-probe、boss-log、boss-lock。禁止把預測當實測。
2. 當期已啟用，想同時試裝、試隊和排軸，先用 `hunt --budget 256 --develop 28 --workers 2 --brief`。develop 從總預算中取 28 次，最多 20 次換裝和 8 次試隊，剩餘預算按候選隊均分。可填 2～896，至少留 8 次排軸。看 development.fit.delta、team、gains 及 teams 各隊的 id、budget、computed、verified、best、delta。排軸計數與 development 分列，勿漏算。預演中用 `preview-status --season ID` 確認各組領先者。
3. 已有目標隊伍就直接 `hunt --seeds F1,F2 --budget 256 --workers 2 --brief`。最多 4 個同級有效起點，不與 develop、groups 混用。自動選隊可加 `--groups 1` 到 `--groups 4`，預算滿 64 預設最多 4 隊。以角色和服裝區別核心。每隊至少 8 次。只在同組比較，失效軸不可當起點或提供片段。
4. `tune --id F1 --budget 96` 逐件試主詞條一、二及三個副詞條，可加 `--slot 1` 限定隊員或 `--offset 3` 輪換候選。上限 4096。圖鑑主詞條依各自選項，副詞條可重複，順序等價。可試本人同部位專屬裝，extra 隨該裝備固定生效。保留逐件煉製分數與魔獸裝限制，不替空槽補裝，不挪用其他槽的 24。先篩不同面板，再完整試算。changes 只列採用的改善。有限預算不保證全域最優。
5. `evolve --id F1 --budget 24 --random 7` 換人，或加 `--slot 1 --allow 艾瑞克 --skill Alec_1` 指定角色與服裝。上限 256。`evolve --id F1 --from F2 --budget 16` 從同級 F2 取優勢片段，可加 `--turn 3` 指定 T3。站位與出手順序依槽位，技能按服裝匹配，可帶入同級隊員。從 T1 重算。signals 是來源優勢，top[].gains 是重組後實得優勢，每列依序為指標、優勢最大回合、差額、之後首次不再領先回合。null 表示共同觀察期間未見消失。指標為單輪傷害、結餘 SP、最低生命、弱點命中部位數、連鎖。failures 提供未通過的原因。
6. `loop` 在固定劇本連續停滯達介入間隔時，本機另試最多 44 次配裝與換隊，下一批從同級有效候選續搜。預設每 6 批，`--intervene 0` 關閉。先看 `loop-status --brief` 的 tactic.fit、team、valid，長期無改善才人工指定另一組假設。202612 水會戰王保留原有專項流程。以上 F、回合與角色均為語法示例，須替換成當期可用資料。

### 比較新核心

- 試組時沿用原始 ID、劇本、size、allow，加 `--from P1 --slots 1,2 --swap 角色甲,角色乙 --budget 4`。正式或預演用 `evolve --id F1 --slots 1,2 --allow 角色甲,角色乙 --budget 4`。格位從 1 起，角色依序對應且不可已在隊上。三人用三格、三名與 `--budget 8`。只做這組對照，既有合法結果可重用。P 與 F 不可混用。
- synergy.ids、totals、kills 依位元遮罩對齊，雙人順序為原隊、甲、乙、甲乙，三人再接丙、甲丙、乙丙、甲乙丙。先核對有效性與擊殺回合，再看全換是否勝過所有對照。interaction 是同一擊殺回合或全未擊殺時的交互差額，雙人為甲乙減甲減乙加原隊。缺項或不同回合回傳 null。正值不代表贏過原隊，也不能單獨證明角色因果。
- 一般換人從 T1 重排技能、爆發、位置和順序，也試同級攻防詞條。指定片段重組則保留移植動作後重播。replans 為內部整軸評估次數，與 tested 的候選數分列。無指定條件且人數充足時，evolve 預算滿 8 自動加入雙人對照，滿 12 改為三人。`hunt --develop 28` 可啟動雙人，停滯介入的 44 次預算可啟動三人。
- 保留同級有效候選中未被另一隊全面壓過的解。首位依最短擊殺與同 T 總傷，其餘輪替不同優勢。advantages 列出相對領先隊較好的項目，peak 為最高單輪我方傷害，weak 為單輪弱點命中峰值，links 為最高連鎖，sp、hp 為最低結餘與最低生命，opening 為前半段累積。探索候選不等同刷新 R。失效標記和同級限制仍優先。

### 封存期盲測

在具備本機封存資料的專案根目錄執行 `node tools/blind-water.cjs --seed 227 --teams 384 --steps 12000`，再以不同 seed 重複。隔離程序只能讀取匯出的機制、圖鑑及通用模組，禁止輸入舊隊與分數。等所有批次均輸出 SHA256，才執行 `node tools/judge-water.cjs blind-water-XXXXXX blind-water-YYYYYY`，參數使用各次輸出的資料夾末段。檔案保存在 `private/solver/experiments/`。此評估限七名常駐角色、全 23、無 ET、通用水王模型。replayed 表示通用重播一致，nativeAccepted 表示通過專用引擎入口。nominalR16Pct 只是跨模型數值比例。不得據此發 R、修改封存資料或啟用該期。
