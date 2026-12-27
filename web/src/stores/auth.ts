import { reactive } from 'vue';
import type { Router } from 'vue-router';
import { useAuthStore as useSharedAuthStore } from '@peigexing/auth-kit/vue';
import { api, setStoredToken } from '@/api/client';
import type { AuthUser } from '@/types';
import { pinia } from './pinia';

/**
 * 登录态统一由 @peigexing/auth-kit 的共享 store 维护（HttpOnly Cookie p_session）。
 * 这里保留原来的 `auth` 响应式对象接口，让项目内既有调用无需改动。
 */
const shared = () => useSharedAuthStore(pinia);

export const auth = reactive({
  get user(): AuthUser | null {
    return shared().user as unknown as AuthUser | null;
  },
  set user(v: AuthUser | null) {
    (shared() as unknown as { user: AuthUser | null }).user = v;
  },
  get ready(): boolean {
    return shared().ready;
  },
  set ready(v: boolean) {
    shared().ready = v;
  },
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

/** 用三站共享 Cookie 恢复登录态（GET /api/auth/me），并清掉旧版本遗留的本地 token */
export function initAuth(): Promise<void> {
  if (!inFlight) {
    inFlight = (async () => {
      try {
        await shared().refresh();
      } catch {
        /* 网络异常时先当未登录，不阻塞页面 */
      }
      setStoredToken('');
      shared().ready = true;
    })().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

export async function loginWithCode(email: string, code: string) {
  const res = await shared().loginWithCode(email, code);
  setStoredToken('');
  shared().ready = true;
  return res.user as unknown as AuthUser;
}

function setSharedUser(user: AuthUser | null) {
  (shared() as unknown as { user: AuthUser | null }).user = user;
}

/** 手机号验证码登录（阿里云短信认证）；首次登录由服务端自动注册手机号账号 */
export async function loginWithPhone(phone: string, code: string) {
  const res = await api.authPhoneLogin(phone, code);
  setStoredToken('');
  setSharedUser(res.user);
  shared().ready = true;
  return res.user;
}

/** H5 一键登录：用 SDK 返回的 spToken 换手机号并登录 */
export async function loginWithOneClick(spToken: string) {
  const res = await api.authOneClickLogin(spToken);
  setStoredToken('');
  setSharedUser(res.user);
  shared().ready = true;
  return res.user;
}

export async function logout() {
  try {
    await shared().logout();
  } catch {
    /* ignore */
  }
  setStoredToken('');
  setSharedUser(null);
  shared().ready = true;
}

/** 需要登录的操作：未登录就跳登录页，登录后回到当前页 */
export function requireLogin(router: Router, redirect: string) {
  if (isLoggedIn()) return true;
  router.push({ path: '/login', query: { redirect } });
  return false;
}
