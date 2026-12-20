'use strict';
// Handwritten toy inputs, without catalog records, accounts or real formations.
function exampleArchive() {
  const boss = {
    HP: 100000000000,
    初始SP: 16,
    回合回复: 4,
    部位: 'A1 A2 A3 B1 B2 B3 C1 C2 C3 D1 D2 D3 E1 E2 E3',
    弱点: 'B1 C2 D1',
  };
  const stats = { HP: 85000, 魔法力: 1200, '暴击率%': 35, '暴伤%': 125, '物防%': 60, '风伤%': 35 };
  const skills = [
    ['测试靶', null, boss],
    ['内肯达莉亚', null, stats],
    ['达非', null, { ...stats, 魔法力: 1600 }],
  ];
  for (const name of [
    '水上精灵',
    '纯白祝福',
    '贪梦之星',
    '顶尖偶像',
    'B级偶像',
    '客栈晴晖',
    '未知探究者',
    '反乌托邦',
    '暗黑圣女',
    '温泉管理员',
    '奇迹玫瑰',
    '天守传人',
    '纠察队',
    'ET001',
    '神枪手',
    '白绫轻缠',
    '暑假',
    '明月',
    '机智恋人',
    '葛洛堤女王',
    '净化巫女',
    '魔法匠心',
  ]) {
    skills.push([name, null, { SP: 2, CD: 1, 回复SP: 0, 爆发上限: 2 }]);
  }
  const row = (skills, order, p) => [...skills.map((k) => k * 4), order, { p }, 0];
  const plan = [
    ...row([1, 4, 7, 0, 0, 14, 0, 17], [0, 1, 2, 3, 4, 5, 6, 7], [12, 7, 8, 16, 17, 6, 11, 13]),
    ...row([3, 6, 0, 0, 0, 14, 16, 18], [7, 0, 2, 5, 3, 4, 6, 1], [7, 3, 15, 21, 23, 17, 11, 13]),
    ...row([2, 5, 7, 0, 12, 14, 15, 17], [0, 7, 2, 3, 4, 5, 6, 1], [7, 6, 12, 18, 9, 17, 13, 11]),
  ];
  const options = { hp: boss.HP, slot: 0, allCrit: true, glacia: 1000, checkGauge: true };
  return { skills, cases: [{ name: '演示队 · 虚构参数', options, plan }] };
}
if (typeof module !== 'undefined') module.exports = exampleArchive;
