import type { TravelMode } from '@/types';

export const MODE_META: Record<TravelMode, { label: string; short: string; color: string; icon: string }> = {
  driving: { label: '驾车', short: '开车', color: '#2f6bff', icon: 'car' },
  transit: { label: '公共交通', short: '公交', color: '#0f9d58', icon: 'bus' },
  walking: { label: '步行', short: '走路', color: '#ff7a1a', icon: 'walk' },
  bicycling: { label: '骑行', short: '骑车', color: '#7c3aed', icon: 'bike' },
};

export const MODE_ORDER: TravelMode[] = ['driving', 'transit', 'walking', 'bicycling'];

export function formatDistance(meters?: number) {
  if (!Number.isFinite(meters) || !meters) return '—';
  if (meters < 1000) return `${Math.round(meters)} 米`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} 公里`;
}

export function formatDuration(seconds?: number) {
  if (!Number.isFinite(seconds) || !seconds) return '—';
  const total = Math.round(seconds / 60);
  if (total < 1) return '不到 1 分钟';
  if (total < 60) return `${total} 分钟`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function relativeTime(iso?: string) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const day = Math.floor(diff / 86400000);
  if (day < 1) return '今天';
  if (day === 1) return '昨天';
  if (day < 30) return `${day} 天前`;
  if (day < 365) return `${Math.floor(day / 30)} 个月前`;
  return `${Math.floor(day / 365)} 年前`;
}

export function compactNumber(n?: number) {
  if (!Number.isFinite(n) || !n) return '0';
  if (n < 10000) return String(n);
  return `${(n / 10000).toFixed(1)}w`;
}

/** 稳定哈希，用来给封面挑配色 */
export function hashCode(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
