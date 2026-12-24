import { Router } from 'express';
import { query } from '../mysql.js';
import { CONFIG } from '../config.js';
import { requireAuth } from '../lib/auth.js';
import { asyncRoute } from '../lib/async-route.js';
import { reverseGeocode } from '../lib/amap.js';
import {
  PROVINCE_DIRECT_LABEL,
  allDirectCities,
  directCitiesOf,
  isProvinceDirectLabel,
  prefectureOf,
} from '../lib/prefecture-map.js';

export const attractionsApi = Router();

const CATEGORY_LABELS = {
  scenic: '自然风光',
  culture: '人文古迹',
  ancient: '古镇村落',
  museum: '博物馆',
  temple: '寺庙道观',
  park: '公园绿地',
  theme: '主题乐园',
  other: '其他景点',
};

const SELECT_FIELDS = `
  a.id, a.name, a.alias, a.province, a.city, a.district, a.address,
  a.lng, a.lat, a.category, a.level, a.rating, a.tags, a.intro,
  a.cover, a.images, a.ticket, a.open_hours, a.best_season, a.duration,
  a.heat_score, a.source, a.source_id, a.created_at, a.updated_at,
  COALESCE(ag.n, 0) AS guide_count
`;

const FROM_JOIN = `
  FROM attractions a
  LEFT JOIN (SELECT attraction_id, COUNT(*) n FROM attraction_guides GROUP BY attraction_id) ag
    ON ag.attraction_id = a.id
`;

function jsonVal(v, fallback = []) {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v;
  try {
    const p = JSON.parse(v);
    return p ?? fallback;
  } catch {
    return fallback;
  }
}

function attractionFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    alias: row.alias || null,
    province: row.province,
    city: row.city,
    district: row.district,
    address: row.address || null,
    lng: row.lng === null ? null : Number(row.lng),
    lat: row.lat === null ? null : Number(row.lat),
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category] || '其他景点',
    level: row.level || '',
    rating: row.rating === null ? null : Number(row.rating),
    tags: jsonVal(row.tags, []),
    intro: row.intro || null,
    cover: row.cover || null,
    images: jsonVal(row.images, []),
    ticket: row.ticket || null,
    openHours: row.open_hours || null,
    bestSeason: row.best_season || null,
    duration: row.duration || null,
    heatScore: Number(row.heat_score) || 0,
    guideCount: Number(row.guide_count) || 0,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildWhere(q) {
  const where = ["a.status = 'published'"];
  const params = [];
  const kw = String(q.q || '').trim();
  if (kw) {
    where.push('(a.name LIKE ? OR a.alias LIKE ? OR a.city LIKE ? OR a.province LIKE ? OR a.district LIKE ? OR a.tags LIKE ?)');
    const like = `%${kw}%`;
    params.push(like, like, like, like, like, like);
  }
  if (q.province) { where.push('a.province = ?'); params.push(String(q.province)); }
  if (q.city) {
    const city = String(q.city);
    if (isProvinceDirectLabel(city)) {
      // 「省直辖县级行政区划」按该省下辖的省直辖县级单位展开
      const list = q.province ? directCitiesOf(q.province) : allDirectCities();
      if (list.length) {
        where.push(`a.city IN (${list.map(() => '?').join(',')})`);
        params.push(...list);
      } else {
        where.push('1 = 0');
      }
    } else {
      where.push('a.city = ?');
      params.push(city);
    }
  }
  if (q.category) { where.push('a.category = ?'); params.push(String(q.category)); }
  if (q.level) { where.push('a.level = ?'); params.push(String(q.level)); }
  if (q.bbox) {
    const parts = String(q.bbox).split(',').map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      const [minLng, minLat, maxLng, maxLat] = parts;
      if (minLng < maxLng && minLat < maxLat) {
        where.push('a.lng BETWEEN ? AND ? AND a.lat BETWEEN ? AND ?');
        params.push(minLng, maxLng, minLat, maxLat);
      }
    }
  }
  return { clause: where.join(' AND '), params };
}

/** 景点列表：筛选 + 排序 + 分页 */
attractionsApi.get(
  '/attractions',
  asyncRoute(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 24));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const { clause, params } = buildWhere(req.query);
    const sortMap = {
      heat: 'a.heat_score DESC, a.rating DESC, a.id ASC',
      rating: 'a.rating DESC, a.heat_score DESC, a.id ASC',
      name: 'a.name ASC',
      newest: 'a.created_at DESC, a.id ASC',
    };
    const order = sortMap[String(req.query.sort || 'heat')] || sortMap.heat;

    const [countRow] = await query(`SELECT COUNT(*) n ${FROM_JOIN} WHERE ${clause}`, params);
    const rows = await query(
      `SELECT ${SELECT_FIELDS} ${FROM_JOIN} WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    res.json({
      items: rows.map(attractionFromRow),
      total: Number(countRow?.n || 0),
      hasMore: offset + rows.length < Number(countRow?.n || 0),
    });
  }),
);

/** 筛选器统计信息 */
attractionsApi.get(
  '/attractions/facets',
  asyncRoute(async (_req, res) => {
    const [provinceRows, categoryRows, levelRows, cityRows, [totalRow]] = await Promise.all([
      query('SELECT province name, COUNT(*) n FROM attractions GROUP BY province ORDER BY n DESC'),
      query('SELECT category AS category_key, COUNT(*) n FROM attractions GROUP BY category ORDER BY n DESC'),
      query("SELECT level AS level_key, COUNT(*) n FROM attractions WHERE level <> '' GROUP BY level ORDER BY n DESC"),
      query('SELECT province, city, COUNT(*) n FROM attractions GROUP BY province, city ORDER BY n DESC'),
      query('SELECT COUNT(*) n FROM attractions'),
    ]);
    // 城市按地级市归并（省直辖县级单位合并为「省直辖县级行政区划」）
    const prefAgg = new Map();
    for (const r of cityRows) {
      const province = r.province || '其他';
      const name = prefectureOf(province, r.city);
      const key = `${province}\u0000${name}`;
      const hit = prefAgg.get(key);
      if (hit) hit.count += Number(r.n) || 0;
      else prefAgg.set(key, { province, name, count: Number(r.n) || 0 });
    }
    const prefectures = [...prefAgg.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
    res.json({
      total: Number(totalRow?.n || 0),
      categories: categoryRows.map((r) => ({ key: r.category_key, label: CATEGORY_LABELS[r.category_key] || '其他景点', count: Number(r.n) })),
      provinces: provinceRows.map((r) => ({ name: r.name, count: Number(r.n) })),
      levels: levelRows.map((r) => ({ key: r.level_key, count: Number(r.n) })),
      cities: cityRows.map((r) => ({ province: r.province, name: r.city, prefecture: prefectureOf(r.province, r.city), count: Number(r.n) })),
      prefectures,
    });
  }),
);

/** 景点地区树：省 → 地级市 → 景点数量（按当前筛选统计）；总量 ≤ 300 且 include=items 时附带各分组景点 */
attractionsApi.get(
  '/attractions/regions',
  asyncRoute(async (req, res) => {
    const { clause, params } = buildWhere(req.query);
    const rows = await query(
      `SELECT a.province, a.city, COUNT(*) n FROM attractions a WHERE ${clause} GROUP BY a.province, a.city ORDER BY n DESC`,
      params,
    );

    let total = 0;
    const provMap = new Map();
    for (const r of rows) {
      const count = Number(r.n) || 0;
      total += count;
      const pName = r.province || '其他';
      if (!provMap.has(pName)) provMap.set(pName, { name: pName, count: 0, prefMap: new Map() });
      const prov = provMap.get(pName);
      prov.count += count;
      const prefName = prefectureOf(pName, r.city);
      if (!prov.prefMap.has(prefName)) prov.prefMap.set(prefName, { name: prefName, count: 0, cities: [] });
      const pref = prov.prefMap.get(prefName);
      pref.count += count;
      pref.cities.push({ name: r.city || pName, count });
    }

    const byCount = (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
    const provinces = [...provMap.values()]
      .map((prov) => ({
        name: prov.name,
        count: prov.count,
        prefectures: [...prov.prefMap.values()]
          .map((pref) => ({ ...pref, cities: pref.cities.sort(byCount) }))
          .sort((a, b) => {
            // 省直辖县级行政区划排在最后，其余按景点数倒序
            const ad = a.name === PROVINCE_DIRECT_LABEL ? 1 : 0;
            const bd = b.name === PROVINCE_DIRECT_LABEL ? 1 : 0;
            return ad - bd || byCount(a, b);
          }),
      }))
      .sort(byCount);

    const includeItems = String(req.query.include || '').includes('items');
    if (includeItems && total > 0 && total <= 300) {
      const sortMap = {
        heat: 'a.heat_score DESC, a.rating DESC, a.id ASC',
        rating: 'a.rating DESC, a.heat_score DESC, a.id ASC',
        name: 'a.name ASC',
      };
      const order = sortMap[String(req.query.sort || 'heat')] || sortMap.heat;
      const itemRows = await query(
        `SELECT ${SELECT_FIELDS} ${FROM_JOIN} WHERE ${clause} ORDER BY ${order} LIMIT 300`,
        params,
      );
      const prefByKey = new Map();
      for (const prov of provinces) {
        for (const pref of prov.prefectures) {
          pref.items = [];
          prefByKey.set(`${prov.name}\u0000${pref.name}`, pref);
        }
      }
      for (const row of itemRows) {
        const pName = row.province || '其他';
        const pref = prefByKey.get(`${pName}\u0000${prefectureOf(pName, row.city)}`);
        if (pref) pref.items.push(attractionFromRow(row));
      }
    }

    res.json({ total, provinces });
  }),
);

/** 浏览器定位坐标 -> 当前省 / 市（景点列表把用户所在省市排在最前） */
attractionsApi.get(
  '/attractions/locate',
  asyncRoute(async (req, res) => {
    const lng = Number(req.query.lng);
    const lat = Number(req.query.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
      return res.status(400).json({ error: '无效的坐标' });
    }
    const info = await reverseGeocode(lng, lat);
    const province = info?.province || '';
    let city = info?.city || '';
    // 省直辖县级单位高德会返回空 city，逆地理时回退成了省名，用 district 还原县级市 / 县 / 林区
    if (province && city === province && info?.district && directCitiesOf(province).includes(info.district)) {
      city = info.district;
    }
    res.json({ province, city });
  }),
);

/** 我的想去/去过标记 */
attractionsApi.get(
  '/attractions/marks/mine',
  requireAuth,
  asyncRoute(async (req, res) => {
    const rows = await query(
      `SELECT m.attraction_id, m.status, m.note, m.visited_at, m.updated_at
       FROM user_attraction_marks m WHERE m.user_id = ? ORDER BY m.updated_at DESC`,
      [req.user.id],
    );
    res.json({ marks: rows });
  }),
);

/** 在线补搜代理：库里没有的景点走高德，缓存 24h */
attractionsApi.get(
  '/attractions/search',
  asyncRoute(async (req, res) => {
    const kw = String(req.query.q || '').trim();
    if (!kw) return res.json({ items: [], online: true });
    if (!CONFIG.amap.key) return res.json({ items: [], online: true });

    const city = String(req.query.city || '').trim();
    const key = `search:${kw}:${city}`;
    const [cached] = await query('SELECT result, expires_at FROM poi_cache WHERE query_key = ?', [key]);
    if (cached && Number(cached.expires_at) > Date.now()) {
      return res.json({ items: jsonVal(cached.result, []), online: true });
    }

    const url = new URL('https://restapi.amap.com/v3/place/text');
    url.searchParams.set('key', CONFIG.amap.key);
    url.searchParams.set('keywords', kw);
    url.searchParams.set('types', '110000|140100');
    url.searchParams.set('offset', '20');
    url.searchParams.set('page', '1');
    url.searchParams.set('extensions', 'all');
    if (city) {
      url.searchParams.set('city', city);
      url.searchParams.set('citylimit', 'true');
    }
    let items = [];
    try {
      const data = await (await fetch(url, { signal: AbortSignal.timeout(8000) })).json();
      if (data.status === '1') {
        items = (data.pois || []).map((p) => {
          const [lng, lat] = String(p.location || '').split(',').map(Number);
          const type = String(p.type || '');
          const photos = Array.isArray(p.photos) ? p.photos.map((x) => String(x.url || '').replace(/^http:\/\//, 'https://')).filter(Boolean) : [];
          return {
            id: `a_${String(p.id || '').toLowerCase()}`,
            name: p.name,
            province: p.pname || '',
            city: p.cityname || '',
            district: p.adname || '',
            address: p.address || null,
            lng, lat,
            category: type.includes('博物馆') ? 'museum' : type.includes('公园') ? 'park' : 'scenic',
            level: String(p.keytag || '').match(/([5A4A3A])景区/)?.[1] || '',
            rating: Number(p.biz_ext?.rating) || null,
            tags: [p.keytag, type.split(';').pop()].filter(Boolean),
            cover: photos[0] || null,
            images: photos.slice(0, 3),
            online: true,
          };
        }).filter((x) => Number.isFinite(x.lng) && Number.isFinite(x.lat));
      }
    } catch (err) {
      console.warn('[attractions] 在线补搜失败:', err.message);
    }
    await query(
      'INSERT INTO poi_cache (query_key, result, expires_at, created_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE result=VALUES(result), expires_at=VALUES(expires_at)',
      [key, JSON.stringify(items), Date.now() + 86400000, new Date().toISOString()],
    );
    res.json({ items, online: true });
  }),
);

/** 景点详情 + 相关攻略 + 当前用户标记 */
attractionsApi.get(
  '/attractions/:id',
  asyncRoute(async (req, res) => {
    const rows = await query(`SELECT ${SELECT_FIELDS} ${FROM_JOIN} WHERE a.id = ? LIMIT 1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: '景点不存在' });
    const attraction = attractionFromRow(rows[0]);

    const [guideRows, markRows] = await Promise.all([
      query(
        `SELECT g.id, g.title, g.excerpt, g.cover, g.city, g.scene, g.tags, g.stats, g.created_at
         FROM attraction_guides ag JOIN guides g ON g.id = ag.guide_id
         WHERE ag.attraction_id = ? AND g.status = 'published'
         ORDER BY ag.weight DESC, g.created_at DESC LIMIT 12`,
        [req.params.id],
      ),
      req.user
        ? query('SELECT status, note, visited_at, updated_at FROM user_attraction_marks WHERE user_id = ? AND attraction_id = ?', [req.user.id, req.params.id])
        : Promise.resolve([]),
    ]);

    res.json({
      attraction,
      guides: guideRows.map((r) => ({
        id: r.id,
        title: r.title,
        excerpt: r.excerpt,
        cover: r.cover,
        city: r.city,
        scene: r.scene,
        tags: jsonVal(r.tags, []),
        stats: jsonVal(r.stats, {}),
        createdAt: r.created_at,
      })),
      mark: markRows[0] ? {
        status: markRows[0].status,
        note: markRows[0].note,
        visitedAt: markRows[0].visited_at,
      } : null,
    });
  }),
);

/** 标记想去 / 去过 / 取消 */
attractionsApi.post(
  '/attractions/:id/mark',
  requireAuth,
  asyncRoute(async (req, res) => {
    const status = String(req.body?.status || '');
    if (!['want', 'visited', 'clear'].includes(status)) {
      return res.status(400).json({ error: '无效的标记状态' });
    }
    const [exists] = await query('SELECT id FROM attractions WHERE id = ?', [req.params.id]);
    if (!exists) return res.status(404).json({ error: '景点不存在' });

    const now = new Date().toISOString();
    if (status === 'clear') {
      await query('DELETE FROM user_attraction_marks WHERE user_id = ? AND attraction_id = ?', [req.user.id, req.params.id]);
      return res.json({ mark: null });
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : null;
    const visitedAt = status === 'visited' ? (typeof req.body?.visitedAt === 'string' ? req.body.visitedAt.slice(0, 40) : now) : null;
    await query(
      `INSERT INTO user_attraction_marks (user_id, attraction_id, status, note, images, visited_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, '[]', ?, ?, ?)
       ON DUPLICATE KEY UPDATE status=VALUES(status), note=VALUES(note), visited_at=VALUES(visited_at), updated_at=VALUES(updated_at)`,
      [req.user.id, req.params.id, status, note, visitedAt, now, now],
    );
    res.json({ mark: { status, note, visitedAt } });
  }),
);

export { CATEGORY_LABELS };
