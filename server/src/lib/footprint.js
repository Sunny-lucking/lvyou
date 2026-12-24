import { CITY_PROVINCE, shortProvince } from './province-map.js';
import { reverseGeocode } from './amap.js';

/** 同一篇攻略若同时出现在多个来源，优先展示更「确定去过」的关系 */
const RELATION_PRIORITY = { published: 3, favorite: 2, viewed: 1 };

function median(values) {
  const nums = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function validStops(guide) {
  const stops = guide?.route?.stops;
  if (!Array.isArray(stops)) return [];
  return stops
    .map((s) => ({ lng: Number(s?.lng), lat: Number(s?.lat) }))
    .filter(
      (p) =>
        Number.isFinite(p.lng) &&
        Number.isFinite(p.lat) &&
        Math.abs(p.lng) <= 180 &&
        Math.abs(p.lat) <= 90,
    );
}

/** 用全站攻略的地点坐标，为每个目的地算一个抗异常值的中位数坐标 */
export function buildCityCoords(guides) {
  const buckets = new Map();
  for (const g of guides) {
    const city = String(g.city || '').trim();
    if (!city) continue;
    const stops = validStops(g);
    if (!stops.length) continue;
    const list = buckets.get(city) || [];
    list.push(...stops);
    buckets.set(city, list);
  }

  const coords = new Map();
  for (const [city, points] of buckets) {
    const lng = median(points.map((p) => p.lng));
    const lat = median(points.map((p) => p.lat));
    if (lng === null || lat === null) continue;
    coords.set(city, { lng: Number(lng.toFixed(4)), lat: Number(lat.toFixed(4)) });
  }
  return coords;
}

async function provinceOf(city, coord) {
  const known = CITY_PROVINCE[city];
  if (known) return known;
  if (coord) {
    const info = await reverseGeocode(coord.lng, coord.lat);
    if (info?.province) return shortProvince(info.province);
  }
  return '';
}

/**
 * 汇总「我的足迹」：
 * 发布、收藏、浏览过的攻略所在目的地，去重合并成城市列表。
 * @param {object} opts
 * @param {Array} opts.guides 全部攻略
 * @param {object} opts.user 当前用户
 * @param {Array<{guideId:string,viewedAt:string}>} opts.history 浏览记录
 */
export async function collectFootprint({ guides, user, history = [], visitedAttractions = [] }) {
  const byId = new Map(guides.map((g) => [g.id, g]));
  const cityCoords = buildCityCoords(guides);
  const activity = new Map();

  const mark = (guideId, relation, at) => {
    if (!byId.has(guideId)) return;
    const prev = activity.get(guideId);
    if (!prev || RELATION_PRIORITY[relation] > RELATION_PRIORITY[prev.relation]) {
      activity.set(guideId, { relation, at: at || prev?.at || '' });
    } else if (at && at > (prev.at || '')) {
      activity.set(guideId, { ...prev, at });
    }
  };

  // 1) 我发布的攻略
  for (const g of guides) {
    const authorId = g.author?.id || g.authorId;
    if (authorId && authorId === user.id) mark(g.id, 'published', g.createdAt || '');
  }

  // 2) 我收藏的攻略（没有收藏时间，用攻略发布时间）
  for (const id of user.favorites || []) {
    const g = byId.get(id);
    if (g) mark(g.id, 'favorite', g.createdAt || '');
  }

  // 3) 我浏览过的攻略
  for (const item of history) {
    if (item?.guideId) mark(item.guideId, 'viewed', item.viewedAt || '');
  }

  const cities = new Map();
  for (const [guideId, { relation, at }] of activity) {
    const g = byId.get(guideId);
    const name = String(g.city || '').trim();
    if (!name) continue;

    let entry = cities.get(name);
    if (!entry) {
      entry = { name, guideMap: new Map(), latestAt: at || '' };
      cities.set(name, entry);
    }

    const prev = entry.guideMap.get(guideId);
    if (!prev || RELATION_PRIORITY[relation] > RELATION_PRIORITY[prev.relation]) {
      entry.guideMap.set(guideId, {
        id: g.id,
        title: g.title,
        cover: g.cover || g.images?.[0] || null,
        scene: g.scene || 'city',
        relation,
        at: at || g.createdAt || '',
      });
    }
    if (at && at > entry.latestAt) entry.latestAt = at;
  }

  // 4) 在景点详情页标记「我去过」的景点，所在城市也点亮
  const attractionCoords = new Map();
  for (const a of visitedAttractions) {
    const name = String(a.city || '').trim();
    if (!name) continue;
    let entry = cities.get(name);
    if (!entry) {
      entry = { name, guideMap: new Map(), latestAt: a.visited_at || '', provinceHint: a.province || '' };
      cities.set(name, entry);
    }
    const key = `attraction:${a.id}`;
    if (!entry.guideMap.has(key)) {
      entry.guideMap.set(key, {
        id: a.id,
        title: a.name,
        cover: a.cover || null,
        scene: a.category || 'scenic',
        relation: 'attraction',
        kind: 'attraction',
        at: a.visited_at || '',
      });
    }
    if (a.visited_at && a.visited_at > entry.latestAt) entry.latestAt = a.visited_at;
    if (a.province && !entry.provinceHint) entry.provinceHint = a.province;
    if (Number.isFinite(Number(a.lng)) && Number.isFinite(Number(a.lat)) && !attractionCoords.has(name)) {
      attractionCoords.set(name, { lng: Number(a.lng), lat: Number(a.lat) });
    }
  }

  const list = await Promise.all(
    Array.from(cities.values()).map(async (entry) => {
      const coord = cityCoords.get(entry.name) || attractionCoords.get(entry.name) || null;
      const province = entry.provinceHint
        ? shortProvince(entry.provinceHint)
        : await provinceOf(entry.name, coord);
      const items = Array.from(entry.guideMap.values()).sort((a, b) =>
        String(b.at).localeCompare(String(a.at)),
      );
      return {
        name: entry.name,
        province,
        lng: coord?.lng ?? null,
        lat: coord?.lat ?? null,
        count: items.length,
        latestAt: entry.latestAt,
        guides: items,
      };
    }),
  );

  list.sort((a, b) => String(b.latestAt).localeCompare(String(a.latestAt)));

  const provinceCounts = new Map();
  for (const c of list) {
    if (!c.province) continue;
    provinceCounts.set(c.province, (provinceCounts.get(c.province) || 0) + 1);
  }
  const provinces = Array.from(provinceCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));

  return {
    total: list.length,
    guideCount: activity.size,
    provinceCount: provinces.length,
    provinces,
    cities: list,
  };
}
