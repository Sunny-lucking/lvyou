import { reactive } from 'vue';
import type { Router } from 'vue-router';
import { api, setStoredToken } from '@/api/client';
import type { AuthUser } from '@/types';

export const auth = reactive({
  user: null as AuthUser | null,
  ready: false,
});

export function isLoggedIn() {
  return Boolean(auth.user);
}

export function isFavorited(id: string) {
  return Boolean(auth.user?.favorites?.includes(id));
}

export function setFavorites(list: string[]) {
  if (auth.user) auth.user.favorites = list;
}

let inFlight: Promise<void> | null = null;

/**
 * 用三站共享 Cookie 恢复登录态。
 * 不再依赖 localStorage token：在 /gold/、/wodi/ 登录后回到主站也能识别。
 */
export function initAuth(): Promise<void> {
  if (!inFlight) {
    inFlight = (async () => {
      try {
        const { user } = await api.authMe();
        auth.user = user || null;
      } catch {
        /* 网络异常时先当未登录，不阻塞页面 */
      }
      // 清掉旧版本遗留的本地 token，避免任何残留凭证干扰 Cookie 会话
      setStoredToken('');
      auth.ready = true;
    })().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

export async function loginWithCode(email: string, code: string) {
  const res = await api.authLogin(email, code);
  setStoredToken('');
  auth.user = res.user;
  auth.ready = true;
  return res.user;
}

export async function logout() {
  try {
    await api.authLogout();
  } catch {
    /* ignore */
  }
  setStoredToken('');
  auth.user = null;
}

/** 需要登录的操作：未登录就跳登录页，登录后回到当前页 */
export function requireLogin(router: Router, redirect: string) {
  if (isLoggedIn()) return true;
  router.push({ path: '/login', query: { redirect } });
  return false;
}
