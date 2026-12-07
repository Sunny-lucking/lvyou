import { reactive } from 'vue';
import type { Router } from 'vue-router';
import { api, getStoredToken, setStoredToken } from '@/api/client';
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

/** 启动时用本地 token 换回用户信息 */
export async function initAuth() {
  const token = getStoredToken();
  if (!token) {
    auth.ready = true;
    return;
  }
  try {
    const { user } = await api.authMe();
    if (user) auth.user = user;
    else setStoredToken('');
  } catch {
    /* 网络异常时先当未登录，不阻塞页面 */
  }
  auth.ready = true;
}

export async function loginWithCode(email: string, code: string) {
  const res = await api.authLogin(email, code);
  setStoredToken(res.token);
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
