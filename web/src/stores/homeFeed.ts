import type { GuideSummary } from '@/types';

export interface HomeFeedSnapshot {
  /** 当时的筛选条件签名，条件不一致时不恢复 */
  key: string;
  items: GuideSummary[];
  total: number;
  hasMore: boolean;
  tags: { name: string; count: number }[];
  scrollY: number;
}

/** 离开首页时保存的列表快照：重建首页时先还原内容高度，才能滚回原来的位置 */
export const homeFeed: { snapshot: HomeFeedSnapshot | null } = { snapshot: null };

export function feedKey(q: unknown, tag: unknown, sort: unknown) {
  return JSON.stringify([
    String(q || ''),
    String(tag || ''),
    sort === 'new' ? 'new' : sort === 'hot' ? 'hot' : 'recommend',
  ]);
}

// 只有浏览器后退 / 页面返回按钮（popstate）才恢复快照；
// 点 logo 等主动进入首页应该正常回到顶部。
let lastPopAt = 0;

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    lastPopAt = Date.now();
  });
}

export function consumeBrowserBack() {
  const recent = Date.now() - lastPopAt < 2000;
  lastPopAt = 0;
  return recent;
}
