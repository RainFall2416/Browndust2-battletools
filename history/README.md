# Kazran · 歷代排軸館

首領啟用後，在專案根目錄執行 `npm run history:build`。搜尋產生新重播後，重新整理離線頁面即可查看。首領尚在建檔時，執行 `npm run build` 可查看本機封存入口。

| 頁面 | 收錄內容 |
| --- | --- |
| `solver-history.html` | 正式紀錄（R）。優先採用最早擊殺回合，同回合只比較相同配裝分配、軸長與戰鬥條件下的溢傷。 |
| `solver-failures.html` | 失敗歷程（F）。包含預演、未擊殺及已擊殺但未刷新紀錄的完整重播。只經快篩的候選不列入。 |

預演結束後，依[轉正指南](../docs/gear-records-preview.md)確認首筆紀錄。未擊殺的 R1 僅作為後續搜尋的起點。

## 查找與分享

失敗歷程預設顯示最新 2,000 筆與全期高亮紀錄，最新的排在上方。點欄名可切換升降序。查找較早的方案時，輸入編號、關鍵字或套用篩選條件即可搜尋全期。按「重設」回到預設清單。

選取方案後可逐輪核對出手順序、站位、SP 與傷害。按「匯出圖片」下載包含配裝、詞條與每輪行動的 PNG。若要繼續編輯，請匯出排軸 JSON。

## 核對、停用與恢復

離線頁面無法直接修改資料庫。點「有效／失效」取得指令，在專案根目錄執行後重新整理頁面。以下指令可分別使用，請將 `編號` 換成實際的 R 號或 F 號。

```powershell
node tools/history.cjs verify --id 編號
node tools/history.cjs invalidate --id 編號 --reason "實測時 SP 不足"
node tools/history.cjs restore --id 編號
```

停用後保留原編號、原因與重播，暫時排除於排名、統計與搜尋起點。恢復後重新計算有效紀錄。封存期別只供查閱，可用 `node tools/history.cjs verify --season 期別 --id 編號` 核對重播。
