import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index';
import { loadConfig } from './api/config';
import { initAuth } from './stores/auth';
import './styles/global.css';

// 先拿到站点配置和登录态，再挂载，避免地图/登录状态闪一下
Promise.all([loadConfig(), initAuth()]).finally(() => {
  createApp(App).use(router).mount('#app');
});
