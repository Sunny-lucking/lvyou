import { createApp } from 'vue';
import { configureAuthKit, configureMessages } from '@peigexing/auth-kit/vue';
import App from './App.vue';
import router from './router/index';
import { loadConfig } from './api/config';
import { initAuth } from './stores/auth';
import { pinia } from './stores/pinia';
import './styles/global.css';
import '@peigexing/auth-kit/vue/style.css';

const app = createApp(App);
app.use(pinia);
// 共享头部 / 登录弹窗：同源调用 /api/auth/*，登录态由共享 Cookie 维护
configureAuthKit({ baseUrl: '' });
// 公共消息组件调用主站自己的 /api/conversations 等接口
configureMessages({ baseUrl: '/api' });

// 先拿到站点配置和登录态，再挂载，避免地图/登录状态闪一下
Promise.all([loadConfig(), initAuth()]).finally(() => {
  app.use(router);
  app.mount('#app');
});
