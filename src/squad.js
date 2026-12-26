'use strict';
// Equipped items read from the seven character sheets. Bond IDs are inferred from the panels.
const SolverSquad = {
  Refithea: [
    2,
    [
      ['白夜匕首', 24, 'ATK DEF HP%'],
      ['不死黃金盔甲', 17, 'HP% HP HP%'],
      ['殺戮頭盔', 18, 'CDMG CDMG CDMG'],
      ['魅惑之眼', 17, 'HP% HP% HP%'],
      ['高級憤怒之環', 17, 'HP HP CDMG'],
    ],
  ],
  Glacia: [
    2,
    [
      ['冰霜女王', 18, 'MATK% MATK% MATK%', 'MATK', 'MATK%'],
      ['不屈的甲冑', 18, 'DEF DEF DEF'],
      ['守護的榮耀', 18, 'CDMG CDMG CDMG'],
      ['毒蛇之手', 24, 'ATK% ATK% ATK%'],
      ['守護的龍鱗', 22, 'MDEF HP HP'],
    ],
  ],
  Diana: [
    2,
    [
      ['魔王的禁書', 16, 'MATK% MATK CDMG', 'MATK', 'MATK'],
      ['不屈的甲冑', 18, 'DEF DEF DEF'],
      ['紅鶴皇冠', 24, 'ATK% MDEF CR'],
      ['毒蛇之手', 20, 'MATK% MATK% MATK%'],
      ['守護的龍鱗', 22, 'MDEF MATK DEF'],
    ],
  ],
  Granadair: [
    2,
    [
      ['欲望之杖', 24, 'HP HP% MATK'],
      ['毒蛇胸甲', 24, 'HP% HP DEF'],
      ['塔納托里亞', 24, 'HP ATK% DEF'],
      ['頂級魅惑之眼', 17, 'MATK CDMG MDEF'],
      ['塔洛斯・穆斯', 24, 'MDEF HP% DEF'],
    ],
  ],
  Nekyndalia: [
    1,
    [
      ['雪白遺骸', 19, 'MATK% MATK% MATK%', 'MATK', 'MATK%'],
      ['不屈的甲冑', 18, 'CDMG CDMG CDMG'],
      ['殺戮頭盔', 19, 'CDMG CDMG CDMG'],
      ['毒蛇之手', 22, 'MATK% MATK% MATK%'],
      ['守護的龍鱗', 23, 'MATK% MATK% MATK%'],
    ],
  ],
  Helena: [
    2,
    [
      ['旅行之神的摯友', 20, 'HP% HP% HP%'],
      ['廢鐵裝甲', 24, 'HP HP% CR'],
      ['殺戮頭盔', 17, 'DEF DEF DEF'],
      ['死亡哨笛', 24, 'MATK% CR MATK'],
      ['守護的龍鱗', 22, 'MATK% MATK% MATK%'],
    ],
  ],
  Dalvi: [
    2,
    [
      ['毀滅者之眼', 22, 'MATK% MATK% MATK%'],
      ['不屈的甲冑', 20, 'CDMG CDMG CDMG'],
      ['千年簪', 17, 'MATK% MATK% MATK%', 'DEF', 'DEF'],
      ['毒蛇之手', 21, 'CDMG CDMG CDMG'],
      ['守護的龍鱗', 23, 'MATK% MATK% MATK%'],
    ],
  ],
  Liberta: [
    3,
    [
      ['呀吼南瓜魔杖', 24, 'HP HP MATK%'],
      ['黑暗玫瑰念珠', 18, 'HP HP% HP%', 'CDMG', 'HP%'],
      ['憤怒之環', 20, 'HP% HP HP'],
    ],
  ],
};
if (typeof module !== 'undefined') module.exports = SolverSquad;
