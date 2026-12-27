import { createPinia } from 'pinia';

/** 全局 Pinia 实例：共享头部 / 登录弹窗（@peigexing/auth-kit）依赖它 */
export const pinia = createPinia();
