# 搜尋基準與判讀

## 通用配裝與換隊

比較版本為 `d055967` 與新增 `hunt --develop` 的版本。使用 `test/research.test.cjs` 的兩人合成劇本 `model`，每位隊員取 `refinement.gear(B,ch,false,true,false)` 預設五件 23 分，不改副詞條。每次從相同空白隔離庫建立預演，起點總傷害 137,116。測試用觀測資料不可帶入實際首領。

- 兩版各執行三次，各次重新建庫。舊版執行 `hunt --target 13 --random 150 --workers 2 --budget 256`，新版追加 `--develop 28`。此處的 T13 只屬於測試劇本。新版 20 次試裝、8 次換隊，剩餘 228 次分給 4 隊。計時含命令啟動、驗證、寫入及發布，不含建庫。
- 本機 24 邏輯處理器。合計 Node 主程序與發布、理論子程序的 `process.cpuUsage()`，每個程序只統計一次，含內部 worker。CPU 占用為 CPU 秒除以經過秒數及邏輯處理器數。各欄取中位數。

| 指標 | 原版 | 加入配裝與換隊 |
|---|---:|---:|
| 實算候選（含開發） | 123 | 147 |
| 驗證通過（含開發） | 119 | 138 |
| 試裝後起點傷害 | 137,116 | 163,268 |
| 預演最佳傷害 | 229,572 | 571,745 |
| 經過秒數 | 0.794 | 1.006 |
| CPU 秒 | 1.076 | 1.483 |
| 占整機 CPU | 5.59% | 6.14% |

這個案例中，搜尋較多陣容提高了最佳傷害，同時增加 CPU 時間。兩版均未擊殺。這是短批合成測試，無法預測真實新王的突破幅度或長期吞吐量。既有隊伍短期續搜可省略 develop，等停滯再介入。

## 202612 水會戰王專項

### 重現

使用 Node.js 24。在新版專案根目錄執行。舊版路徑須指向自己信任的本機工作樹，指令會執行該處的程式。比較時保持相同的鎖檔、角色庫、配裝政策、硬體和背景負載。預設只在系統暫存目錄建立兩份獨立首領庫，結束即清除，正式歷史與指紋不參與。

```powershell
node tools/benchmark.cjs --root ../old-version
node tools/benchmark.cjs --brief
```

- 只適用 water-001。T13、T15 分開從當期隨附資料起跑，每個目標內保留跨批次的入庫、去重及策略記憶。預設各四批，每批 12,000 提案，單 worker。亂數從 227 開始逐批加一，關注回合自目標起每次提前兩回合，四批循環。用 `--runs` 和 `--budget` 調整。若提前達標，核對實際提案量。
- 這個基準比較 hunt 的選種與搜尋策略。loop 的自動介入另用隔離短批測試，不混進相同提案預算。耗時包含每批 CLI 啟動、求解、存檔及必要的 HTML 發布，不含建庫與最後統計。比較速度宜交替版本次序重複測量。
- 加 `--raw` 才輸出 messages。每組第一項為命令文字，第二項為去掉首尾空白的標準輸出。可在本機用相同 tokenizer 逐字串計數相加。此數不含 AI 推理、聊天歷史、工具封裝與上下文快取。一般操作不要讀 raw。
- 例如以 `o200k_base` 比較時，單獨在分析環境安裝 tiktoken，將兩個版本各自的 `--raw` 輸出存為 UTF-8 JSONL，逐檔統計。專案本身無需 Python 套件。

```python
import json, sys, tiktoken
enc = tiktoken.get_encoding("o200k_base")
for name in sys.argv[1:]:
    with open(name, encoding="utf-8-sig") as f:
        pairs = [pair for line in f for pair in json.loads(line)["messages"]]
    print(name, [sum(len(enc.encode(pair[i])) for pair in pairs) for i in (0, 1)])
```

## 先看結果，再看成本

1. 先看最短擊殺、同回合溢傷、gaps 與 improvedBatches。T13 未擊殺時計算尚缺傷害。T15 與有效紀錄比較，超越需多 1 傷害。verified 為重播驗證後超越該工作目前最佳的次數。弱起點容易累積更多局部改善，不能據此宣稱刷新紀錄。
2. proposed 等於 computed、duplicates、hits、blocked 相加。依序為實算、相同輸入、等價路徑命中、已證明不合法的前段。screened 計算實算中通過快算基本限制者。verifiedPerMillion 用實算量正規化。teams 的 represented 統計新增排軸中不同角色集合，包含首次配裝轉換，new 再排除起始庫同目標已有的集合。角色順序不同視為同隊。
3. storageBytes 是新建首領庫主檔在測試期間的大小差，bytesPerAdmission 分母為非重複提案，數值包含索引、重播與檢查點成本。waitMs 僅計算求解工作取得交易鎖的等待。這兩個指標都無法單獨代表磁碟效能。

## 調整策略

完整 hunt 的 efficiency.fronts 依序顯示 T5、T7、T9、T11 在已抽樣且狀態不同的候選中，未被其他候選全面超越的數量。比較累積傷害、下一輪起始 SP、當輪最低剩餘血量比例與估算仍在冷卻的技能數。冷卻依出手時的其他技能與本次施放後的可用輪估算，後續減冷卻可能影響實際值。僅用於選種，不能據此剪掉未驗證分支。保留原選種的前兩個位置，其餘輪替資源優勢。手動 seeds 與分組不改選種。

weights 順序是 local、splice、burst、range。初期基礎權重為 4、3、2、1，連兩批停滯後為 1、3、3、3。每次有新計算時，該模式過往統計按 7/8 衰減，依驗證次數和超越批前最佳的表現加權，最多額外 4 份。不同目標、ET、配裝條件及失效標記沿用 trend 分區。各 worker 按加權順序每 512 提案分配一段，尾段可不足，短批可能只用到部分模式。counts 的 tried、computed、verified、wins 分別為提案數、實算數、局部驗證改善數，以及有改善且超越該批開始前同條件最佳的工作段數。wins 不是新增 R 數。efficiency.perSec 只計 hunt 內部耗時。
