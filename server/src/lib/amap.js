import { CONFIG } from '../config.js';
import { MODE_META, normalizeModes } from './geo.js';

const BASE = 'https://restapi.amap.com';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 请求节流 ----------------
 * 个人认证 Key 的并发（QPS）很低，一次算 4 种交通方式很容易触发
 * CUQPS_HAS_EXCEEDED_THE_LIMIT(10021)。这里用全局队列串行化，
 * 保证任意时刻只有一个请求在飞，并留出最小间隔。
 */
const MIN_GAP_MS = 140;
let chain = Promise.resolve();
let lastCalledAt = 0;

function enqueue(fn) {
  const run = chain.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCalledAt);
    if (wait > 0) await sleep(wait);
    lastCalledAt = Date.now();
    return fn();
  });
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// 这些错误码基本都是限流/临时性错误，重试有意义
const RETRIABLE = /10021|10022|10023|10029|CUQPS|unknown|TIMEOUT|ENGINE_RESPONSE/i;

async function getJson(url, { retries = 3, timeoutMs = 8000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const data = await enqueue(async () => {
        const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok) throw new Error(`高德接口 HTTP ${res.status}`);
        return res.json();
      });
      // v3 接口用 status=1 表示成功，v4（骑行）用 errcode=0
      const ok = String(data.status) === '1' || Number(data.errcode) === 0;
      if (!ok) {
        const info = data.info || data.errmsg || 'unknown';
        const code = data.infocode || data.errcode || '';
        throw new Error(`高德接口返回错误：${info}（${code}）`);
      }
      return data;
    } catch (err) {
      lastError = err;
      const retriable = RETRIABLE.test(err.message || '');
      if (attempt === retries || !retriable) throw err;
      await sleep(450 * (attempt + 1) + Math.random() * 250);
    }
  }
  throw lastError;
}

/** 高德 polyline 字符串 -> 点数组 */
function parsePolyline(str) {
  if (!str || typeof str !== 'string') return [];
  return str
    .split(';')
    .map((pair) => {
      const [lng, lat] = pair.split(',').map(Number);
      return { lng, lat };
    })
    .filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat));
}

function pushUnique(target, points) {
  for (const p of points) {
    const last = target[target.length - 1];
    if (!last || last.lng !== p.lng || last.lat !== p.lat) target.push(p);
  }
}

const pt = (s) => `${s.lng},${s.lat}`;

/**
 * 单段路线：驾车 / 步行 / 骑行
 */
async function legSimple(mode, from, to) {
  const key = CONFIG.amap.key;
  let url;
  let payload;

  if (mode === 'driving') {
    const qs = new URLSearchParams({
      key,
      origin: pt(from),
      destination: pt(to),
      strategy: '0',
      extensions: 'all',
      ferry: '1',
    });
    payload = await getJson(`${BASE}/v3/direction/driving?${qs}`);
    const path = payload.route?.paths?.[0];
    if (!path) throw new Error('未找到驾车路线');
    return normalizeSimplePath(path, mode);
  }

  if (mode === 'walking') {
    const qs = new URLSearchParams({ key, origin: pt(from), destination: pt(to) });
    payload = await getJson(`${BASE}/v3/direction/walking?${qs}`);
    const path = payload.route?.paths?.[0];
    if (!path) throw new Error('未找到步行路线');
    return normalizeSimplePath(path, mode);
  }

  // 骑行：v4 接口
  const qs = new URLSearchParams({ key, origin: pt(from), destination: pt(to) });
  payload = await getJson(`${BASE}/v4/direction/bicycling?${qs}`);
  const path = payload.data?.paths?.[0];
  if (!path) throw new Error('未找到骑行路线');
  return normalizeSimplePath(path, mode);
}

function normalizeSimplePath(path, mode) {
  const steps = [];
  const polyline = [];
  for (const s of path.steps || []) {
    const distance = Number(s.distance) || 0;
    const duration = Number(s.duration) || Math.round((distance / 1000 / (MODE_META[mode]?.speed || 5)) * 3600);
    steps.push({
      index: steps.length + 1,
      kind: mode === 'driving' ? 'drive' : mode === 'bicycling' ? 'ride' : 'walk',
      instruction: s.instruction || s.road || '继续前行',
      distance,
      duration,
    });
    pushUnique(polyline, parsePolyline(s.polyline));
  }
  if (!polyline.length && path.steps?.[0]?.polyline) pushUnique(polyline, parsePolyline(path.steps[0].polyline));
  return {
    distance: Number(path.distance) || 0,
    duration: Number(path.duration) || 0,
    steps,
    polyline,
  };
}

/** 公交：v3 综合换乘 */
async function legTransit(from, to, city) {
  const key = CONFIG.amap.key;
  const qs = new URLSearchParams({
    key,
    origin: pt(from),
    destination: pt(to),
    city: city || '',
    cityd: city || '',
    strategy: '0',
    extensions: 'all',
  });
  const payload = await getJson(`${BASE}/v3/direction/transit/integrated?${qs}`);
  const transit = payload.route?.transits?.[0];
  if (!transit) throw new Error('未找到公交方案');

  const steps = [];
  const polyline = [];

  for (const seg of transit.segments || []) {
    if (seg.walking) {
      const distance = Number(seg.walking.distance) || 0;
      const duration = Number(seg.walking.duration) || Math.round(distance / 1.2);
      const first = seg.walking.steps?.[0];
      const rawInstruction = first?.instruction || `步行 ${distance} 米`;
      steps.push({
        index: steps.length + 1,
        kind: 'walk',
        instruction: /^步行/.test(rawInstruction) ? rawInstruction : `步行：${rawInstruction}`,
        distance,
        duration,
      });
      for (const ws of seg.walking.steps || []) pushUnique(polyline, parsePolyline(ws.polyline));
    }
    const bus = seg.bus?.buslines?.[0];
    if (bus) {
      const distance = Number(bus.distance) || 0;
      const duration = Number(bus.duration) || 0;
      const dep = bus.departure_stop?.name || '起点站';
      const arr = bus.arrival_stop?.name || '终点站';
      steps.push({
        index: steps.length + 1,
        kind: 'transit',
        instruction: `乘坐 ${bus.name}，从「${dep}」到「${arr}」`,
        lineName: bus.name,
        stopCount: bus.via_num ? Number(bus.via_num) + 1 : undefined,
        distance,
        duration,
      });
      pushUnique(polyline, parsePolyline(bus.polyline));
    }
  }

  return {
    distance: Number(transit.distance) || 0,
    duration: Number(transit.duration) || 0,
    steps,
    polyline,
  };
}

/**
 * 公交：某些城市/路段高德没有公交方案（返回 "未找到公交方案"），
 * 这时用打车路线兜底，避免整条路线退回模拟数据。
 */
async function transitLegWithFallback(from, to, city) {
  try {
    return await legTransit(from, to, city);
  } catch (err) {
    try {
      const drive = await legSimple('driving', from, to);
      return {
        distance: drive.distance,
        duration: drive.duration,
        polyline: drive.polyline,
        fallback: true,
        steps: [
          {
            index: 1,
            kind: 'drive',
            instruction: `「${from.name}」→「${to.name}」这一段暂无公交方案，建议打车前往`,
            distance: drive.distance,
            duration: drive.duration,
          },
        ],
      };
    } catch {
      throw err;
    }
  }
}

/**
 * 完整路线：逐段请求再合并。
 * supports 每段不同的交通方式：modes 长度 = 地点数 - 1，缺省统一用 mode。
 */
export async function amapRoute({ mode = 'walking', modes, stops = [], city = '' }) {
  const points = stops.filter((s) => Number.isFinite(s.lng) && Number.isFinite(s.lat));
  if (points.length < 2) throw new Error('至少需要两个地点');

  const legModes = normalizeModes(modes, points.length - 1, mode);

  const legs = [];
  const polyline = [];
  const steps = [];
  let totalDistance = 0;
  let totalDuration = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const m = legModes[i];
    const meta = MODE_META[m] || MODE_META.walking;

    const leg =
      m === 'transit'
        ? await transitLegWithFallback(points[i], points[i + 1], city)
        : await legSimple(m, points[i], points[i + 1]);

    const legSteps = (leg.steps || []).map((s, k) => ({
      ...s,
      index: k + 1,
      mode: m,
      legIndex: i + 1,
    }));

    legs.push({
      index: i + 1,
      mode: m,
      modeLabel: meta.label,
      color: meta.color,
      from: points[i],
      to: points[i + 1],
      distance: Math.round(leg.distance || 0),
      duration: Math.round(leg.duration || 0),
      fallback: Boolean(leg.fallback),
      polyline: leg.polyline || [],
      steps: legSteps,
    });

    totalDistance += leg.distance || 0;
    totalDuration += leg.duration || 0;

    pushUnique(polyline, leg.polyline || []);
    for (const s of legSteps) steps.push({ ...s, index: steps.length + 1 });
  }

  const mixed = new Set(legModes).size > 1;
  const firstMeta = MODE_META[legModes[0]] || MODE_META.walking;

  return {
    source: 'amap',
    mode: mixed ? 'mixed' : legModes[0],
    mixed,
    modeLabel: mixed ? '混合交通' : firstMeta.label,
    color: mixed ? '#4b4b53' : firstMeta.color,
    distance: Math.round(totalDistance),
    duration: Math.round(totalDuration),
    polyline,
    legs,
    steps,
    origin: points[0],
    destination: points[points.length - 1],
  };
}

/** 地点联想搜索 */
export async function amapPlaceSearch(keyword, city) {
  const key = CONFIG.amap.key;
  const qs = new URLSearchParams({
    key,
    keywords: keyword,
    city: city || '',
    offset: '10',
    page: '1',
    extensions: 'base',
  });
  const payload = await getJson(`${BASE}/v3/place/text?${qs}`);
  return (payload.pois || []).map((p) => {
    const [lng, lat] = String(p.location || '').split(',').map(Number);
    return {
      name: p.name,
      city: Array.isArray(p.cityname) ? '' : p.cityname,
      district: p.adname || '',
      address: p.address || '',
      type: p.type?.split(';')[0] || '地点',
      lng,
      lat,
    };
  }).filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat));
}

/** 逆地理编码缓存：同坐标只查一次，避免个人 Key QPS 被打满 */
const regeoCache = new Map();

/**
 * 坐标 -> 省 / 市（用于「我的足迹」补齐目的地省份）。
 * 只取坐标点所在的行政区名称，不返回任何边界数据。
 */
export async function reverseGeocode(lng, lat) {
  if (!CONFIG.amap.key) return null;
  const x = Number(lng);
  const y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const cacheKey = `${x.toFixed(2)},${y.toFixed(2)}`;
  if (regeoCache.has(cacheKey)) return regeoCache.get(cacheKey);

  try {
    const qs = new URLSearchParams({
      key: CONFIG.amap.key,
      location: `${x.toFixed(6)},${y.toFixed(6)}`,
      extensions: 'base',
    });
    const payload = await getJson(`${BASE}/v3/geocode/regeo?${qs}`, {
      retries: 1,
      timeoutMs: 6000,
    });
    const ac = payload.regeocode?.addressComponent || {};
    const province = typeof ac.province === 'string' ? ac.province : '';
    const city =
      typeof ac.city === 'string' && ac.city ? ac.city : province;
    const district = typeof ac.district === 'string' ? ac.district : '';
    const info = province ? { province, city, district } : null;
    regeoCache.set(cacheKey, info);
    return info;
  } catch (err) {
    console.warn('[amap] 逆地理编码失败:', err.message);
    return null;
  }
}

/**
 * 判断一个 Key 是否属于「Web端(JS API)」类型。
 * 做法：拿它调一次 Web 服务接口——如果被服务端接受，说明这其实是「Web服务」Key，
 * 浏览器里画地图会白屏，前端就不该去加载高德 JS API。
 */
export async function isJsApiKey(key) {
  if (!key) return false;
  try {
    const qs = new URLSearchParams({ key });
    const res = await fetch(`${BASE}/v3/ip?${qs}`, { signal: AbortSignal.timeout(6000) });
    const data = await res.json();
    // status=1 表示 REST 能用 -> 是 Web服务 Key
    return String(data.status) !== '1';
  } catch {
    // 网络异常时不拦着，交给浏览器端超时兜底
    return true;
  }
}
