import { reactive } from 'vue';
import type { AppConfig } from '@/types';

export const appConfig = reactive<AppConfig>({
  amapEnabled: false,
  amapServerEnabled: false,
  aiMock: true,
  mailEnabled: false,
  phoneLoginEnabled: false,
  phoneOneClickEnabled: false,
  modes: [],
});

let loaded = false;

export async function loadConfig() {
  if (loaded) return appConfig;
  try {
    const res = await fetch(`${import.meta.env.VITE_API_BASE || ''}/api/config`);
    const data = (await res.json()) as AppConfig;
    Object.assign(appConfig, data);
    loaded = true;
  } catch (err) {
    console.warn('读取站点配置失败，按演示模式运行', err);
  }
  return appConfig;
}
