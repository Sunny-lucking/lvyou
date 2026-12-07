import { MODE_META } from './geo.js';

const stripMd = (s = '') => s.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').trim();

function firstParagraph(content = '') {
  const blocks = content.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const body = blocks.find((b) => !b.startsWith('#') && !b.startsWith('-'));
  return stripMd((body || blocks[0] || '').split('\n')[0] || '');
}

function bullets(content = '') {
  return content
    .split('\n')
    .filter((l) => l.trim().startsWith('- '))
    .map((l) => stripMd(l.trim().slice(2)))
    .slice(0, 3);
}

const GREETING = /^(你好|hi|hello|在吗|嗨|哈喽|早上好|晚上好)[\s!！。.~]*$/i;

/**
 * 本地 Mock 回答：不联网，靠种子数据拼出「像样」的旅行建议。
 */
export function composeMockAnswer(question, guides) {
  const q = String(question || '').trim();
  if (!q) return { text: '想聊哪座城市？告诉我目的地和天数，我给你排条路线。', sources: [] };
  if (GREETING.test(q)) {
    return {
      text: `你好，我是培歌行 AI 助手 👋

我可以帮你：
- **按城市/天数排一条路线**，并告诉你用什么交通、大概多久
- **查社区里已有的攻略**，把踩过坑的经验总结给你
- **算通行时间**，比如「大理古城到双廊骑电动车要多久」

说说你想去哪、几天、几个人，我直接给你方案。`,
      sources: [],
    };
  }

  const cities = [...new Set(guides.map((g) => g.city))];
  const hitCity = cities.find((c) => q.includes(c));
  const hitTag = [...new Set(guides.flatMap((g) => g.tags || []))].find((t) => q.includes(t));

  let pool = guides;
  if (hitCity) pool = guides.filter((g) => g.city === hitCity);
  else if (hitTag) pool = guides.filter((g) => (g.tags || []).includes(hitTag));
  else {
    // 用问题里的字去模糊匹配标题
    pool = guides.filter((g) =>
      q.split(/[\s，,。？?！!、]/).some((w) => w.length >= 2 && g.title.includes(w)),
    );
  }

  if (!pool.length) {
    const top = guides.slice(0, 3);
    return {
      text: `这个问题我暂时没有现成的路线数据，不过社区里这几条最值得先看：

${top.map((g, i) => `${i + 1}. 《${g.title}》· ${g.city} · 人均 ${g.budget || '—'}`).join('\n')}

你也可以告诉我**目的地 + 天数 + 想怎么玩**（暴走打卡 / 慢慢逛 / 自驾），我按这个给你排。`,
      sources: top.map((g) => ({ id: g.id, title: g.title, city: g.city })),
    };
  }

  // 相关度排序：标签命中 > 正文提到的玩法 > 热度，避免刚发布的测试内容排在前面
  const relevance = (item) => {
    let score = 0;
    for (const t of item.tags || []) if (q.includes(t)) score += 4;
    if (q.includes(item.city)) score += 3;
    for (const s of item.route?.stops || []) if (q.includes(s.name)) score += 2;
    score += Math.min(3, (item.stats?.likes || 0) / 1500);
    return score;
  };
  pool = pool.slice().sort((a, b) => relevance(b) - relevance(a));

  const g = pool[0];
  const stops = g.route?.stops || [];
  const legModes = g.route?.modes?.length
    ? g.route.modes
    : [g.route?.mode || 'walking'];
  const modeNames = [...new Set(legModes)]
    .map((m) => MODE_META[m]?.label)
    .filter(Boolean);
  const modeLabel = modeNames.length > 1 ? modeNames.join(' + ') : modeNames[0] || '步行';
  const routeLine = stops.map((s) => s.name).join(' → ');
  const tips = bullets(g.content);
  const intro = firstParagraph(g.content);

  const text = `关于「${g.city}」，社区里最贴合你问题的是这篇：

**《${g.title}》**

**建议走法**
${routeLine || '（这篇没有标路线）'}

**交通与时间**
主要用${modeLabel}，全程 ${stops.length || '—'} 个点位，人均 ${g.budget || '—'}。${g.bestSeason ? `${g.bestSeason} 去最舒服。` : ''}

**为什么这么排**
${intro}

${tips.length ? `**容易踩的坑**\n${tips.map((t) => `- ${t}`).join('\n')}\n` : ''}
如果你告诉我具体出发日期和天数，我可以把这条线拆成上午/下午的具体时间点；也可以说「换成公共交通」，我重新算一遍通行时间。`;

  return {
    text,
    sources: pool.slice(0, 3).map((x) => ({ id: x.id, title: x.title, city: x.city })),
  };
}

export const FOLLOW_UPS = [
  '大理 3 天怎么玩？',
  '成都 city walk 要多久？',
  '重庆夜景坐什么交通最快？',
  '青海湖自驾 3 天路线',
];
