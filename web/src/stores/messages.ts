import { computed } from 'vue';
import { useMessagesStore } from '@peigexing/auth-kit/vue';
import { pinia } from './pinia';

const store = () => useMessagesStore(pinia);

/** 兼容旧调用：未读数桥接到公共消息 store */
export const unread = computed({
  get: () => store().unread,
  set: (value: number) => {
    store().unread = value;
  },
});

export function refreshUnread() {
  return store().refreshUnread();
}

/** 底部 Tab 用：登录后定时刷未读数 */
export function startUnreadPolling() {
  store().startPolling();
}

export function stopUnreadPolling() {
  store().stopPolling();
}
