import { Router } from 'express';
import { hasAmap, hasPnvsOneClick, hasPnvsSms, CONFIG } from '../config.js';
import { amapRoute, amapPlaceSearch, isJsApiKey } from '../lib/amap.js';
import { buildMockRoute } from '../lib/mock-route.js';
import { MODE_META, normalizeModes } from '../lib/geo.js';
import { POIS } from '../seed-data.js';
import { isMailConfigured } from '../lib/mailer.js';

export const routeApi = Router();

/* 高德路线缓存：同一条路线反复打开详情页时不用重复调用（个人 Key 配额有限） */
const routeCache = new Map();
const CACHE_TTL = 10 * 60 * 1000;
const CACHE_MAX = 300;

function cacheKeyOf(mode, modes, points, city) {
  const legs = modes ? modes.join(',') : mode;
  return `${legs}|${city}|${points
    .map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`)
    .join(';')}`;
}

function cacheGet(key) {
  const item = routeCache.get(key);
  if (!item) return null;
  if (Date.now() > item.expires) {
    routeCache.delete(key);
    return null;
  }
  return item.data;
}

function cacheSet(key, data) {
  if (routeCache.size >= CACHE_MAX) routeCache.clear();
  routeCache.set(key, { data, expires: Date.now() + CACHE_TTL });
}

/** 前端用来判断是否加载高德 JS API */
let jsKeyProbe = null;

routeApi.get('/config', async (req, res) => {
  const jsKey = CONFIG.amap.jsKey;
  if (jsKey && !jsKeyProbe) jsKeyProbe = isJsApiKey(jsKey);
  const jsKeyOk = jsKey ? await jsKeyProbe : false;

  res.json({
    // 只有「Web端(JS API)」类型的 Key 才能在浏览器里画地图；
    // 填了「Web服务」Key 时会自动降级成 SVG 示意图，避免白屏。
    amapEnabled: jsKeyOk,
    amapServerEnabled: hasAmap(),
    jsKeyConfigured: Boolean(jsKey),
    jsKeyTypeOk: Boolean(jsKeyOk),
    aiMock: !process.env.AI_API_KEY,
    mailEnabled: isMailConfigured(),
    // 阿里云号码认证：手机号短信登录 / H5 一键登录是否已配置
    phoneLoginEnabled: hasPnvsSms(),
    phoneOneClickEnabled: hasPnvsOneClick(),
    modes: Object.entries(MODE_META).map(([key, v]) => ({
      key,
      label: v.label,
      color: v.color,
    })),
  });
});

/**
 * POST /api/route
 * body: { mode: 'driving'|'transit'|'walking'|'bicycling',
 *         stops: [{name, lng, lat}], city? }
 */
routeApi.post('/route', async (req, res) => {
  const { mode = 'walking', modes = null, stops = [], city = '' } = req.body || {};
  const points = Array.isArray(stops)
    ? stops.filter((s) => s && Number.isFinite(Number(s.lng)) && Number.isFinite(Number(s.lat)))
        .map((s) => ({ ...s, lng: Number(s.lng), lat: Number(s.lat) }))
    : [];

  if (points.length < 2) {
    return res.status(400).json({ error: '至少需要两个带坐标的地点' });
  }

  // 支持每段一个交通方式；不传就整条统一用 mode
  const legModes = Array.isArray(modes) && modes.length
    ? normalizeModes(modes, points.length - 1, mode)
    : null;

  if (hasAmap()) {
    const key = cacheKeyOf(mode, legModes, points, city);
    const hit = cacheGet(key);
    if (hit) return res.json(hit);

    try {
      const route = await amapRoute({ mode, modes: legModes, stops: points, city });
      if (route.polyline.length >= 2) {
        cacheSet(key, route);
        return res.json(route);
      }
      console.warn('[route] 高德返回的路线没有轨迹点，回退到模拟路线');
    } catch (err) {
      console.warn('[route] 高德路线请求失败，回退到模拟路线:', err.message);
    }
  }

  res.json(buildMockRoute({ mode, modes: legModes, stops: points }));
});

/** GET /api/places?keyword=&city= */
routeApi.get('/places', async (req, res) => {
  const keyword = String(req.query.keyword || '').trim();
  const city = String(req.query.city || '').trim();
  if (!keyword) return res.json({ items: [], source: 'empty' });

  if (hasAmap()) {
    try {
      const items = await amapPlaceSearch(keyword, city);
      if (items.length) return res.json({ items, source: 'amap' });
    } catch (err) {
      console.warn('[places] 高德搜索失败，使用本地 POI:', err.message);
    }
  }

  const kw = keyword.toLowerCase();
  const items = POIS.filter((p) => {
    const hit = p.name.toLowerCase().includes(kw) || p.city.includes(keyword);
    const cityHit = !city || p.city === city || p.city.includes(city);
    return hit && cityHit;
  }).slice(0, 8);

  res.json({ items, source: 'mock' });
});
