/** 地理与格式工具 */

export const R = 6371008.8; // 地球平均半径（米）

const toRad = (d) => (d * Math.PI) / 180;

/** 两点球面距离（米） */
export function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 稳定伪随机：同样的输入永远得到同样的 0~1 */
export function seededRandom(...nums) {
  let seed = 0;
  for (const n of nums) seed = (seed * 31 + Math.round(n * 1000)) % 2147483647;
  const x = Math.sin(seed + 1) * 43758.5453123;
  return x - Math.floor(x);
}

export const MODE_META = {
  driving: { label: '驾车', color: '#2f6bff', speed: 34, detour: 1.26, icon: 'car' },
  transit: { label: '公共交通', color: '#0f9d58', speed: 17, detour: 1.34, icon: 'bus' },
  walking: { label: '步行', color: '#ff7a1a', speed: 4.6, detour: 1.14, icon: 'walk' },
  bicycling: { label: '骑行', color: '#7c3aed', speed: 13, detour: 1.18, icon: 'bike' },
};

export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} 米`;
  const km = meters / 1000;
  return `${km >= 100 ? km.toFixed(0) : km.toFixed(km >= 10 ? 1 : 1)} 公里`;
}

/**
 * 把「整条路线一个交通方式」或「每段一个交通方式」统一成每段一个。
 * @param {string[]|undefined} modes 每段的交通方式
 * @param {number} count 段数 = 地点数 - 1
 * @param {string} fallback 缺省方式
 */
export function normalizeModes(modes, count, fallback = 'walking') {
  const list = Array.isArray(modes) ? modes : [];
  return Array.from({ length: Math.max(0, count) }, (_, i) =>
    MODE_META[list[i]] ? list[i] : fallback,
  );
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '';
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 1) return '不到 1 分钟';
  if (totalMin < 60) return `${totalMin} 分钟`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分钟`;
}
