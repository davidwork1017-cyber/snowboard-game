/* 按流派设计的活动。开始时自动换上对应流派；没学过的流派先去找教练。
   along / d / side：起点在哪条雪道的第几米、往右几米。only 只算哪一类动作。
   link：刻过去的弯和压雪动作接着加分，搓雪、摔倒就断；butter：平花动作接着加分；其余沿用大跳和自由式的算法。 */
export const STYLE_ACTS = [
  { id: 'link-red', kind: 'link', style: 'carve', along: 'red', d: 190, time: 45, radius: 900, region: 'resort', name: { zh: '云脊连弯', en: 'Ridge Link' }, note: { zh: '45 秒，一弯接一弯刻下去，板一横就断。', en: '45 seconds. Link clean carves. A skid breaks the chain.' } },
  { id: 'link-blue', kind: 'link', style: 'carve', along: 'blue', d: 560, time: 60, radius: 1100, region: 'resort', name: { zh: '西坡长弯', en: 'West Side Carves' }, note: { zh: '60 秒，坡长人少，弯可以画得很大。', en: '60 seconds on a long quiet slope. Go big and round.' } },
  { id: 'butter-blue', kind: 'butter', style: 'flat', along: 'blue', d: 1330, time: 40, radius: 700, region: 'resort', name: { zh: '缓坡连花', en: 'Mellow Butters' }, note: { zh: '40 秒，一个快做完就按下一个，接得越多分越高。', en: '40 seconds. Chain each move into the next.' } },
  { id: 'butter-bend', kind: 'butter', style: 'flat', along: 'blue', d: 330, time: 40, radius: 700, region: 'resort', name: { zh: '大弯平花', en: 'Big Bend Butters' }, note: { zh: '40 秒，坡稍陡，先把速度压下来。', en: '40 seconds. A bit steeper, so check your speed.' } },
  { id: 'best-park', kind: 'bigair', style: 'park', along: 'park', d: 836, side: -6, kicker: 2, radius: 260, region: 'resort', name: { zh: '一跳定分', en: 'One Shot' }, note: { zh: '公园里最大的跳台，只跳一次。', en: 'The biggest jump in the park. One try.' } },
  { id: 'flip-park', kind: 'freestyle', only: 'flip', style: 'park', along: 'park', d: 700, side: -9, time: 45, radius: 600, region: 'resort', name: { zh: '只算翻的', en: 'Flips Only' }, note: { zh: '45 秒，只有 {act1} 翻出来的才算分。', en: '45 seconds. Only {act1} flips count.' } },
  { id: 'spin-blue', kind: 'freestyle', only: 'spin', style: 'free', along: 'blue', d: 900, time: 45, radius: 900, region: 'resort', name: { zh: '转圈赛', en: 'Spin to Win' }, note: { zh: '45 秒，转出来的才算分，转得越多越好。', en: '45 seconds. Only spins count, the more the better.' } },
  { id: 'grab-red', kind: 'freestyle', only: 'grab', style: 'free', along: 'red', d: 700, time: 45, radius: 900, region: 'resort', name: { zh: '抓板赛', en: 'Grab Bag' }, note: { zh: '45 秒，腾空抓住板才算分，换着抓。', en: '45 seconds. Only grabs count. Mix them up.' } },
];
