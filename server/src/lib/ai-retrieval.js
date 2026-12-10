/**
 * 攻略检索：给 AI 回答提供「社区里真实存在」的路线作为上下文。
 * Mock 和真实模型共用同一套检索，保证两边引用的攻略一致。
 */

import { MODE_META } from './geo.js';

const STOP = new Set([
  '怎么',
  '什么',
  '如何',
  '可以',
  '我想',
  '帮我',
  '推荐',
  '一个',
  '一下',
  '两天',
  '三天',
  '几天',
  '多久',
  '多少',
  '在哪',
  '有没',
  '没有',
  '是不',
]);

/** 把问题拆成可用于匹配的词 */
function termsOf(question) {
  return String(question || '')
    .toLowerCase()
    .split(/[\s，,。？?！!、；;：:「」『』()（）]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP.has(w));
}

/** 给一条攻略算相关度分数，0 表示不相关 */
function scoreOf(guide, question, terms) {
  const q = String(question || '').toLowerCase();
  let score = 0;

  if (guide.city && q.includes(guide.city.toLowerCase())) score += 6;
  for (const tag of guide.tags || []) {
    if (q.includes(String(tag).toLowerCase())) score += 3;
  }
  for (const t of terms) {
    if (guide.title?.toLowerCase().includes(t)) score += 2;
    if (guide.city?.toLowerCase() === t) score += 4;
    if ((guide.tags || []).some((tag) => String(tag).toLowerCase().includes(t))) score += 1;
  }
  // 有路线（带途经点）的更值得参考
  if ((guide.route?.stops || []).length >= 2) score += 1;

  return score;
}

/**
 * 检索与问题最相关的攻略。
 * @returns {Array<{id,title,city,budget,days,modes,stops,excerpt,brief,stats}>}
 */
export function retrieveGuides(question, guides, limit = 3) {
  const terms = termsOf(question);
  const wantDays = daysOf(question);

  const scored = (guides || [])
    .map((g) => {
      let score = scoreOf(g, question, terms);
      // 问「两天」时，2 天 1 夜的攻略更贴合
      if (wantDays && score > 0 && daysOf(g.duration) === wantDays) score += 3;
      return { g, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.g.stats?.likes || 0) - (a.g.stats?.likes || 0))
    .slice(0, limit)
    .map((x) => x.g);

  // 一个都没命中时，给最热的几条兜底，避免模型完全没上下文
  if (!scored.length) {
    return (guides || [])
      .slice()
      .sort((a, b) => (b.stats?.likes || 0) - (a.stats?.likes || 0))
      .slice(0, limit);
  }
  return scored;
}

/** 前端引用的攻略卡片数据 */
export function toSources(guides) {
  return (guides || []).map((g) => ({
    id: g.id,
    title: g.title,
    city: g.city,
    cover: g.cover || g.images?.[0] || null,
    scene: g.scene || null,
    stats: { likes: g.stats?.likes || 0 },
    author: g.author?.name || '',
  }));
}

/** 把 bicycling 这类内部 key 换成「骑行」，模型更好理解 */
function modeLabel(mode) {
  return MODE_META[mode]?.label || mode;
}

/** 把问题里的「两天 / 2 天」统一成天数，用来和攻略的行程匹配 */
function daysOf(text) {
  const s = String(text || '');
  const cn = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
  const m = s.match(/([一两二三四五六七\d]+)\s*[天日]/);
  if (!m) return 0;
  const raw = m[1];
  return /^\d+$/.test(raw) ? Number(raw) : cn[raw] || 0;
}

/** 给模型看的紧凑文本，控制 token 用量 */
export function toContext(guides) {
  return (guides || [])
    .map((g, i) => {
      const stops = (g.route?.stops || []).map((s) => s.name);
      const modes = g.route?.modes || (g.route?.mode ? [g.route.mode] : []);
      const parts = [
        `[${i + 1}] 《${g.title}》`,
        `城市：${g.city}`,
        stops.length ? `路线：${stops.join(' → ')}` : '',
        modes.length ? `每段交通：${[...new Set(modes)].map(modeLabel).join(' / ')}` : '',
        g.duration ? `行程：${g.duration}` : '',
        g.budget ? `花费：${g.budget}` : '',
        g.excerpt ? `摘要：${g.excerpt}` : '',
      ];
      return parts.filter(Boolean).join('\n');
    })
    .join('\n\n');
}
