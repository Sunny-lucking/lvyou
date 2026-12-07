/**
 * 额外示例攻略：给列表造足够多的数据，方便看分页 / 滚动加载。
 * 内容是按城市 + 主题生成的，坐标同样是近似 GCJ-02。
 */

const POI = {
  大理: [
    ['大理古城', 100.1647, 25.6935],
    ['才村码头', 100.169, 25.71],
    ['喜洲古镇', 100.123, 25.845],
    ['双廊古镇', 100.185, 25.908],
  ],
  成都: [
    ['宽窄巷子', 104.055, 30.665],
    ['人民公园', 104.055, 30.663],
    ['玉林路', 104.06, 30.63],
    ['九眼桥', 104.09, 30.64],
  ],
  重庆: [
    ['洪崖洞', 106.579, 29.564],
    ['长江索道', 106.586, 29.556],
    ['磁器口古镇', 106.45, 29.58],
    ['南山一棵树', 106.6, 29.55],
  ],
  杭州: [
    ['断桥残雪', 120.145, 30.259],
    ['白堤', 120.146, 30.26],
    ['苏堤春晓', 120.143, 30.24],
    ['雷峰塔', 120.148, 30.23],
  ],
  青岛: [
    ['栈桥', 120.32, 36.06],
    ['八大关', 120.35, 36.05],
    ['奥帆中心', 120.39, 36.06],
    ['小麦岛', 120.42, 36.06],
  ],
  厦门: [
    ['鼓浪屿', 118.06, 24.44],
    ['曾厝垵', 118.11, 24.43],
    ['环岛路', 118.12, 24.43],
    ['沙坡尾', 118.08, 24.44],
  ],
  敦煌: [
    ['莫高窟', 94.8, 40.04],
    ['鸣沙山', 94.66, 40.09],
    ['月牙泉', 94.66, 40.08],
    ['沙洲夜市', 94.66, 40.13],
  ],
  西安: [
    ['大雁塔', 108.96, 34.22],
    ['大唐不夜城', 108.96, 34.21],
    ['西安城墙', 108.95, 34.25],
    ['回民街', 108.94, 34.26],
  ],
  北京: [
    ['故宫博物院', 116.397, 39.918],
    ['景山公园', 116.396, 39.925],
    ['什刹海', 116.38, 39.94],
    ['鼓楼', 116.39, 39.94],
  ],
  上海: [
    ['外滩', 121.49, 31.24],
    ['武康路', 121.44, 31.21],
    ['陆家嘴', 121.5, 31.24],
    ['愚园路', 121.44, 31.22],
  ],
  桂林: [
    ['象鼻山', 110.29, 25.26],
    ['两江四湖', 110.29, 25.28],
    ['阳朔西街', 110.49, 24.78],
    ['遇龙河', 110.44, 24.75],
  ],
  丽江: [
    ['丽江古城', 100.23, 26.87],
    ['束河古镇', 100.2, 26.91],
    ['白沙古镇', 100.21, 26.96],
    ['玉龙雪山', 100.18, 27.1],
  ],
  稻城: [
    ['稻城县城', 100.3, 29.04],
    ['亚丁村', 100.33, 28.44],
    ['洛绒牛场', 100.33, 28.42],
    ['牛奶海', 100.35, 28.4],
  ],
  三亚: [
    ['亚龙湾', 109.64, 18.22],
    ['后海村', 109.75, 18.4],
    ['天涯海角', 109.35, 18.3],
    ['第一市场', 109.51, 18.25],
  ],
  长沙: [
    ['橘子洲', 112.96, 28.19],
    ['岳麓山', 112.94, 28.18],
    ['五一广场', 112.98, 28.19],
    ['太平老街', 112.97, 28.2],
  ],
  苏州: [
    ['拙政园', 120.63, 31.32],
    ['平江路', 120.63, 31.31],
    ['山塘街', 120.6, 31.32],
    ['金鸡湖', 120.72, 31.31],
  ],
};

/* 每个城市：封面风格、默认交通方式序列、几个标签 */
const CITY_STYLE = {
  大理: { scene: 'lake', modes: ['bicycling', 'walking', 'transit'], tags: ['湖泊', '骑行'] },
  成都: { scene: 'city', modes: ['walking', 'transit'], tags: ['城市漫步', '美食'] },
  重庆: { scene: 'city', modes: ['transit', 'walking'], tags: ['夜景', '公共交通'] },
  杭州: { scene: 'lake', modes: ['walking', 'bicycling'], tags: ['湖泊', '徒步'] },
  青岛: { scene: 'coast', modes: ['walking', 'transit'], tags: ['海岸', '拍照'] },
  厦门: { scene: 'coast', modes: ['walking', 'transit'], tags: ['海岛', '咖啡'] },
  敦煌: { scene: 'desert', modes: ['driving', 'walking'], tags: ['沙漠', '日落'] },
  西安: { scene: 'city', modes: ['walking', 'transit'], tags: ['古城', '美食'] },
  北京: { scene: 'city', modes: ['walking', 'transit'], tags: ['历史', '城市漫步'] },
  上海: { scene: 'city', modes: ['walking', 'transit'], tags: ['城市漫步', '拍照'] },
  桂林: { scene: 'mountain', modes: ['driving', 'walking'], tags: ['山水', '自驾'] },
  丽江: { scene: 'mountain', modes: ['walking', 'driving'], tags: ['古镇', '徒步'] },
  稻城: { scene: 'mountain', modes: ['driving', 'walking'], tags: ['高原', '徒步'] },
  三亚: { scene: 'coast', modes: ['driving', 'walking'], tags: ['海岛', '亲子'] },
  长沙: { scene: 'city', modes: ['walking', 'transit'], tags: ['美食', '夜景'] },
  苏州: { scene: 'city', modes: ['walking', 'bicycling'], tags: ['园林', '古镇'] },
};

const THEMES = [
  { suffix: '2 天 1 夜路线', days: 2, dur: '2 天 1 夜' },
  { suffix: '一日慢游路线：不赶时间版', days: 1, dur: '一日' },
  { suffix: '本地人带路，避开人最多的三个点', days: 1, dur: '一日' },
];

const AUTHORS = ['u_lin', 'u_yu', 'u_zhi', 'u_lao', 'u_qiu'];

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

function makeGuide(city, themeIndex, legIndex, seq) {
  const style = CITY_STYLE[city];
  const pois = POI[city];
  const theme = THEMES[themeIndex];
  const id = `g_auto_${String(seq).padStart(2, '0')}`;

  const stopCount = theme.days === 2 ? 4 : 3;
  const stops = pois.slice(0, Math.min(stopCount, pois.length)).map(([name, lng, lat]) => ({
    name,
    lng,
    lat,
  }));

  const legs = stops.length - 1;
  const modes = Array.from({ length: legs }, (_, i) => style.modes[(i + legIndex) % style.modes.length]);

  const likes = 260 + ((seq * 173) % 4600);
  const views = likes * (6 + (seq % 5));
  const collects = Math.round(likes * 0.32);

  const first = stops[0].name;
  const last = stops[stops.length - 1].name;

  return {
    id,
    title: `${city} · ${theme.suffix}｜${first} → ${last}`,
    city,
    scene: style.scene,
    tags: [...style.tags, theme.days === 2 ? '2天1夜' : '一日', city],
    excerpt: `从${first}出发，全程 ${stops.length - 1} 段，每一段都标了交通方式和用时。`,
    content: `## 路线
第 1 段从${first}出发，按下面的分段方式走，路上不用做太多决定。

${stops
  .slice(0, -1)
  .map((s, i) => `- ${s.name} → ${stops[i + 1].name}`)
  .join('\n')}

## 花费
人均 ${180 + ((seq * 37) % 420)} 元，主要在交通和吃上。门票加起来 ${30 + (seq % 6) * 20} 元左右。

## 小提示
- 早上 8 点前出发，人少、光好
- 这一段路上卫生间不多，提前解决
- 太阳落山前留 40 分钟往回走`,
    budget: `人均 ${180 + ((seq * 37) % 420)} 元`,
    duration: theme.dur,
    bestSeason: ['3-5 月', '6-8 月', '9-11 月', '全年'][seq % 4],
    author: { id: AUTHORS[seq % AUTHORS.length] },
    route: { mode: modes[0] || 'walking', modes, stops, city },
    stats: { likes, collects, views },
    createdAt: daysAgo(1 + seq * 0.85),
    updatedAt: daysAgo(1 + seq * 0.85),
    status: 'published',
  };
}

/** 生成 48 篇：16 个城市 × 3 个主题 */
export const EXTRA_GUIDES = (() => {
  const out = [];
  let seq = 1;
  const cities = Object.keys(POI);
  for (let t = 0; t < THEMES.length; t += 1) {
    for (const city of cities) {
      out.push(makeGuide(city, t, seq + t, seq));
      seq += 1;
    }
  }
  return out;
})();
