/**
 * 「我的足迹」点亮区域：把足迹里的城市/目的地解析成行政区轮廓，
 * 数据来自高德官方 DistrictSearch（与底图同源），并缓存简化后的轮廓，
 * 避免卡片小图与弹层大图重复请求。
 */

export interface FootprintArea {
  level: string;
  name: string;
  /** 简化后的多边形轮廓（每个元素是一条闭合环，坐标 [lng, lat]） */
  paths: [number, number][][];
}

export interface FootprintAreaTarget {
  name: string;
  lng: number;
  lat: number;
}

const cache = new Map<string, Promise<FootprintArea | null>>();

const ADMIN_LEVELS = new Set(['province', 'city', 'district']);
const SUFFIXES = ['', '市', '县', '区', '自治州'];
const ADMIN_SUFFIX_RE =
  /(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|自治县|自治旗|地区|盟|省|市|县|区|旗)$/;

function coreName(name: string) {
  let s = String(name || '').trim();
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(ADMIN_SUFFIX_RE, '');
    if (!next || next === s) break;
    s = next;
  }
  return s;
}

function distanceKm(aLng: number, aLat: number, bLng: number, bLat: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function simplifyPath(raw: any[], maxPoints = 700): [number, number][] {
  const pts: [number, number][] = [];
  for (const p of raw) {
    const lng = Number(p?.lng ?? p?.[0]);
    const lat = Number(p?.lat ?? p?.[1]);
    if (Number.isFinite(lng) && Number.isFinite(lat)) pts.push([lng, lat]);
  }
  if (pts.length <= maxPoints) return pts;
  const step = Math.ceil(pts.length / maxPoints);
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i += step) out.push(pts[i]);
  const last = pts[pts.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

/** 高德 JS API 行政区搜索有并发/QPS 限制，这里串行排队并留出间隔 */
const SEARCH_GAP_MS = 200;
let searchChain: Promise<unknown> = Promise.resolve();
function queuedSearch<T>(task: () => Promise<T>): Promise<T> {
  const run = searchChain.then(task, task);
  searchChain = run.then(
    () => wait(SEARCH_GAP_MS),
    () => wait(SEARCH_GAP_MS),
  );
  return run;
}

function rawSearch(AMap: any, keyword: string) {
  return new Promise<{ ok: boolean; list: any[] }>((resolve) => {
    try {
      const search = new AMap.DistrictSearch({ subdistrict: 0, extensions: 'all' });
      search.search(keyword, (status: string, result: any) => {
        if (status === 'complete') resolve({ ok: true, list: result?.districtList || [] });
        else if (status === 'no_data') resolve({ ok: true, list: [] });
        else resolve({ ok: false, list: [] });
      });
    } catch {
      resolve({ ok: false, list: [] });
    }
  });
}

async function searchDistrict(AMap: any, keyword: string): Promise<any[]> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await queuedSearch(() => rawSearch(AMap, keyword));
    if (res.ok) return res.list;
    await wait(450 + attempt * 350);
  }
  return [];
}

/** 从搜索结果里挑出与目的地名称相符、且位置对得上的行政区 */
function pickDistrict(list: any[], name: string, lng: number, lat: number) {
  const kw = coreName(name);
  if (!kw) return null;

  let best: { item: any; score: number } | null = null;
  for (const item of list) {
    if (!item || !ADMIN_LEVELS.has(item.level)) continue;
    if (!Array.isArray(item.boundaries)) continue;
    const paths = item.boundaries.filter((p: any) => Array.isArray(p) && p.length > 2);
    if (!paths.length) continue;

    const core = coreName(item.name || '');
    if (!core || !(core === kw || core.includes(kw) || kw.includes(core))) continue;

    const [cLng, cLat] = String(item.center || '')
      .split(',')
      .map(Number);
    const dist =
      Number.isFinite(cLng) && Number.isFinite(cLat) ? distanceKm(lng, lat, cLng, cLat) : Infinity;
    const isProvince = item.level === 'province';
    // 省界跨度大：只要求名字对得上；市/区要求中心点离目的地不远（防止同名区县误配）
    if (!isProvince && dist > 150) continue;

    const score = (isProvince ? dist * 0.25 + 40 : dist) + (core === kw ? 0 : 120);
    if (!best || score < best.score) best = { item, score };
  }
  return best?.item || null;
}

/** 加载并处缓存：同城市只请求一次高德行政区边界 */
export function loadFootprintArea(AMap: any, city: FootprintAreaTarget): Promise<FootprintArea | null> {
  const key = `${city.name}|${city.lng.toFixed(2)},${city.lat.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const task = (async (): Promise<FootprintArea | null> => {
    const tried = new Set<string>();
    for (const suffix of SUFFIXES) {
      const keyword = suffix && !city.name.endsWith(suffix) ? city.name + suffix : city.name;
      if (tried.has(keyword)) continue;
      tried.add(keyword);

      const list = await searchDistrict(AMap, keyword);
      const item = pickDistrict(list, city.name, city.lng, city.lat);
      if (!item) continue;

      const paths = item.boundaries
        .filter((p: any) => Array.isArray(p) && p.length > 2)
        .map((p: any) => simplifyPath(p))
        .filter((p: [number, number][]) => p.length > 2);
      if (paths.length) {
        return { level: String(item.level), name: String(item.name), paths };
      }
    }
    return null;
  })().catch(() => null);

  cache.set(key, task);
  return task;
}

const provinceCache = new Map<string, Promise<FootprintArea | null>>();
const PROVINCE_SUFFIXES = ['', '省', '市', '自治区', '壮族自治区', '回族自治区', '维吾尔自治区', '特别行政区'];

/** 省份轮廓（用于国家视角下的大面积淡色「点亮」底纹） */
export function loadProvinceArea(AMap: any, name: string): Promise<FootprintArea | null> {
  const key = String(name || '').trim();
  if (!key) return Promise.resolve(null);
  const hit = provinceCache.get(key);
  if (hit) return hit;

  const kw = coreName(key) || key;
  const task = (async (): Promise<FootprintArea | null> => {
    const tried = new Set<string>();
    for (const suffix of PROVINCE_SUFFIXES) {
      const keyword = suffix && !key.endsWith(suffix) ? key + suffix : key;
      if (tried.has(keyword)) continue;
      tried.add(keyword);

      const list = await searchDistrict(AMap, keyword);
      for (const item of list) {
        if (!item || item.level !== 'province') continue;
        if (!Array.isArray(item.boundaries) || !item.boundaries.length) continue;
        const core = coreName(item.name || '');
        if (!core || !(core === kw || core.includes(kw) || kw.includes(core))) continue;

        const paths = item.boundaries
          .filter((p: any) => Array.isArray(p) && p.length > 2)
          .map((p: any) => simplifyPath(p))
          .filter((p: [number, number][]) => p.length > 2);
        if (paths.length) return { level: 'province', name: String(item.name), paths };
      }
    }
    return null;
  })().catch(() => null);

  provinceCache.set(key, task);
  return task;
}
