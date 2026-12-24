# <img src="assets/solver.png" alt="" width="48" height="48"> Kazran · BrownDust2 Battle Tools

Kazran 是《棕色塵埃 2》的離線排軸工具。你可以手動安排隊伍與行動，或用求解器搜尋更早的擊殺回合，再逐輪核對結果。

## 快速開始

安裝 Node.js 24，在專案根目錄執行以下指令。

```powershell
npm run build
node tools/solver.cjs status
```

雙擊 `solver.html` 即可離線排軸。若狀態顯示 `pending: true`，首領仍在建檔，暫時只能自由試算與研究。未知屬性不能當作無屬性。

## 自由排軸

1. 點「新增」選擇戰鬥模式，再用「新增隊員」設定角色、服裝與潛能。
2. 逐輪選擇技能，拖曳調整出手順序與站位。在「首領覆蓋」與「回合設定」填入攻擊範圍及回合事件。
3. 檢查 SP、冷卻與指令衝突。「試排順序」可比較交換前後的結果，按「套用」才會寫入。

瀏覽器只自動保留目前的草稿。切換方案前請用 Ctrl+S 匯出 [JSON](FORMAT.md)，方便備份或交給隊友繼續編輯。只需分享圖片時，可從「整軸總覽」匯出 PNG。

## Windows 背景搜尋

啟用首領後，雙擊 [啟動求解器.cmd](啟動求解器.cmd)，設定裝備件數、工作執行緒數與批次大小，輸入 Y 確認。求解器會先重播有效方案，尚未擊殺就找首殺，已擊殺則嘗試更早的回合。無須指定回合數。

- **查看進度**　執行 `node tools/solver.cjs monitor`。執行紀錄位於 `private/solver/solver-logs/`。
- **停止搜尋**　雙擊 [關閉求解器.cmd](關閉求解器.cmd)，輸入工作序號或按 A 停止全部，等待本批寫入完成。
- **檢視結果**　執行 `npm run history:build`，再開啟 `solver-history.html` 或 `solver-failures.html`。詳見[重播與紀錄管理](history/README.md)。

## 戰術分析

AI 請先讀 [AGENTS.md](AGENTS.md)，依 `status` 回傳的 `next` 操作。用 `cause` 檢查單一動作的影響，`constraint` 找出調整限制，`reverse` 從傷害與 SP 目標回推條件，`explore` 探索替代陣容。先比較摘要，再重播有潛力的方案。

## 新首領與換季

角色與裝備共用圖鑑，每期首領使用獨立資料庫。換季前先停止搜尋並封存舊期。本機資料保存在 `private/solver/`，不隨 Git 同步。

依[首領建檔指南](skills/solver-add-boss/SKILL.md)完成實測與模型鎖定後進入預演。預演結果一律先存入失敗歷程，經使用者確認後才建立首筆正式紀錄。詳見[配裝與預演轉正指南](docs/gear-records-preview.md)。

## 開發與授權

執行 `npm test` 測試程式，`npm run build:check` 檢查建置產物，`npm run verify:season` 核對當期資料。

本專案為玩家製作的非官方工具。原創程式、文件與排軸範例採用 [MIT 授權條款](LICENSE)。遊戲商標及第三方內容的權利歸各自權利人所有。
