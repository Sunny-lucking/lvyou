/**
 * 类小红书推荐排序：隐式反馈画像 + 内容相似度 + 热度 + 新鲜度 + 多样性探索。
 *
 * 信号优先级：收藏 > 点赞 > 评论 > 关注 > 标签/搜索 > 浏览；所有信号随时间衰减。
 * 老用户越明确的动作权重越高，新用户/未登录用户退化为「热门 + 新鲜 + 探索」。
 * 排序里加入按用户与攻略稳定的抖动值，保证同一天内翻页顺序稳定，同时留出探索空间。
 */

const EVENT_WEIGHTS = {
  view: 1.2,
  like: 5,
  favorite: 7,
  comment: 4.5,
  tag: 3,
  search: 2.4,
  follow: 3.5,
};

const HALF_LIFE_DAYS = 14;

function decay(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 0.25;
  const days = Math.max(0, (Date.now() - t) / 86_400_000);
  return Math.pow(0.5, days / HALF_LIFE_DAYS);
}

function stableHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function bump(map, key, weight) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + weight);
}

function authorIdOf(g) {
  return g.author?.id || g.authorId || null;
}

/** 从用户行为 + 收藏 + 关注构建兴趣画像 */
export function buildProfile(user, events, guides) {
  const profile = {
    tags: new Map(),
    cities: new Map(),
    scenes: new Map(),
    authors: new Map(),
    followed: new Set(),
    keywords: new Map(),
    seen: new Set(),
    favorited: new Set(),
    hasSignal: false,
  };
  const byId = new Map(guides.map((g) => [g.id, g]));

  for (const ev of events || []) {
    const weight = (EVENT_WEIGHTS[ev.type] || 0) * decay(ev.createdAt);
    if (ev.guideId) profile.seen.add(ev.guideId);
    if (ev.type === 'favorite' && ev.guideId) profile.favorited.add(ev.guideId);
    if (weight <= 0) continue;

    if (ev.type === 'tag' || ev.type === 'search') {
      const tokens = String(ev.value || '')
        .toLowerCase()
        .split(/[\s,，、#]+/)
        .filter((t) => t.length >= 2)
        .slice(0, 6);
      for (const token of tokens) bump(profile.keywords, token, weight / tokens.length);
      profile.hasSignal = true;
      continue;
    }
    if (ev.type === 'follow' && ev.value) {
      profile.followed.add(ev.value);
      bump(profile.authors, ev.value, weight);
      profile.hasSignal = true;
      continue;
    }

    const g = byId.get(ev.guideId);
    if (!g) continue;
    for (const t of g.tags || []) bump(profile.tags, t, weight);
    bump(profile.cities, g.city, weight * 1.2);
    bump(profile.scenes, g.scene, weight * 0.8);
    const author = authorIdOf(g);
    if (author) bump(profile.authors, author, weight * 0.9);
    profile.hasSignal = true;
  }

  // 收藏列表与关注列表是长期偏好，作为稳定补充信号
  for (const id of user?.favorites || []) {
    profile.favorited.add(id);
    const g = byId.get(id);
    if (!g) continue;
    for (const t of g.tags || []) bump(profile.tags, t, 2.5);
    bump(profile.cities, g.city, 2);
    bump(profile.authors, authorIdOf(g), 2);
    profile.hasSignal = true;
  }
  for (const id of user?.following || []) {
    profile.followed.add(id);
    bump(profile.authors, id, 3);
    profile.hasSignal = true;
  }

  return profile;
}

function topEntry(map) {
  let best = null;
  for (const [key, value] of map) if (!best || value > best[1]) best = [key, value];
  return best;
}

function reasonFor(g, profile, popularity, ageDays) {
  const author = authorIdOf(g);
  if (author && profile.followed.has(author)) return '来自你关注的作者';
  if (author && profile.authors.has(author)) return '你可能喜欢这位作者';

  const tag = topEntry(profile.tags);
  if (tag && (g.tags || []).includes(tag[0])) return `你可能喜欢 #${tag[0]}`;

  const city = topEntry(profile.cities);
  if (city && g.city === city[0]) return `与你关注的「${city[0]}」有关`;

  const keyword = topEntry(profile.keywords);
  if (
    keyword &&
    `${g.title} ${g.excerpt} ${(g.tags || []).join(' ')}`.toLowerCase().includes(keyword[0])
  ) {
    return `匹配你的兴趣「${keyword[0]}」`;
  }
  if (ageDays < 7) return '刚刚发布';
  if (popularity > 0.75) return '大家都在看';
  return '为你推荐';
}

/** 多样性重排：首屏内同一标签/城市不能占满，多余内容顺延到后面（仍保留全量用于翻页） */
function diversify(ranked, firstScreen) {
  const chosen = [];
  const deferred = [];
  const tagCount = new Map();
  const cityCount = new Map();
  const tagCap = Math.max(2, Math.ceil(firstScreen * 0.3));
  const cityCap = Math.max(2, Math.ceil(firstScreen * 0.4));
  let placed = 0;

  for (const item of ranked) {
    const tag = item.guide.tags?.[0] || item.guide.city || '其它';
    const city = item.guide.city || '未标注';
    if (
      placed < firstScreen &&
      ((tagCount.get(tag) || 0) >= tagCap || (cityCount.get(city) || 0) >= cityCap)
    ) {
      deferred.push(item);
      continue;
    }
    if (placed < firstScreen) {
      tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
      cityCount.set(city, (cityCount.get(city) || 0) + 1);
      placed += 1;
    }
    chosen.push(item);
  }
  return chosen.concat(deferred);
}

/**
 * 对候选攻略打分排序，返回带 `reason` 的新数组（不修改原对象）。
 * @param {object} options
 * @param {Array} options.guides 候选攻略（已按筛选条件过滤）
 * @param {object|null} options.user 当前登录用户
 * @param {Array} options.events 用户行为事件
 * @param {object} options.commentCounts guideId -> 评论数
 * @param {number} options.limit 首屏数量，用于多样性重排
 */
export function rankGuides({ guides, user = null, events = [], commentCounts = {}, limit = 12 }) {
  const profile = buildProfile(user, events, guides);
  const userId = user?.id || 'anon';
  const day = new Date().toISOString().slice(0, 10);
  const scored = [];

  for (const g of guides) {
    const author = authorIdOf(g);
    if (user && author && author === user.id) continue; // 不推荐自己发的

    let raw = 0;
    for (const t of g.tags || []) raw += profile.tags.get(t) || 0;
    raw += (profile.cities.get(g.city) || 0) * 1.2;
    raw += (profile.scenes.get(g.scene) || 0) * 0.8;
    if (author) raw += (profile.authors.get(author) || 0) * 1.1;
    const text = `${g.title} ${g.excerpt || ''} ${(g.tags || []).join(' ')} ${g.city}`.toLowerCase();
    for (const [word, weight] of profile.keywords) if (text.includes(word)) raw += weight * 1.4;
    const interest = 1 - Math.exp(-raw / 7);

    const s = g.stats || {};
    const heat =
      (s.likes || 0) * 2 +
      (s.collects || 0) * 3 +
      (s.views || 0) / 40 +
      (commentCounts[g.id] || 0) * 4;
    const popularity = Math.min(1, Math.log1p(Math.max(0, heat)) / Math.log1p(250));

    const ageDays = Math.max(
      0,
      (Date.now() - (Date.parse(g.createdAt) || Date.now())) / 86_400_000,
    );
    const freshness = Math.exp(-ageDays / 28);

    // 稳定抖动：同一用户每天对同一攻略的取值不变，翻页不会乱跳
    const explore = (stableHash(`${userId}:${g.id}:${day}`) % 1000) / 1000;

    let score;
    if (profile.hasSignal && user) {
      score = interest * 0.5 + popularity * 0.24 + freshness * 0.14 + explore * 0.12;
    } else {
      // 冷启动：没有画像时按热度与新鲜度做探索式推荐
      score = popularity * 0.45 + freshness * 0.25 + explore * 0.3;
    }
    if (profile.seen.has(g.id)) score -= 0.18;
    if (profile.favorited.has(g.id)) score -= 0.35; // 已收藏的降低曝光，不直接消失

    scored.push({ guide: g, score, popularity, ageDays });
  }

  scored.sort((a, b) => b.score - a.score);
  return diversify(scored, Math.max(1, limit)).map((item) => ({
    ...item.guide,
    reason: reasonFor(item.guide, profile, item.popularity, item.ageDays),
    score: Number(item.score.toFixed(4)),
  }));
}
