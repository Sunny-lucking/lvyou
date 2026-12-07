import { ref } from 'vue';
import { api } from '@/api/client';
import { auth } from '@/stores/auth';

export const unread = ref(0);

let timer: number | undefined;

export async function refreshUnread() {
  if (!auth.user) {
    unread.value = 0;
    return;
  }
  try {
    const res = await api.unreadMessages();
    unread.value = res.count;
  } catch {
    /* 未登录或网络错误时忽略 */
  }
}

/** 底部 Tab 用：登录后每 20 秒刷一次未读数 */
export function startUnreadPolling() {
  stopUnreadPolling();
  refreshUnread();
  timer = window.setInterval(refreshUnread, 20000);
}

export function stopUnreadPolling() {
  if (timer) window.clearInterval(timer);
  timer = undefined;
}
