let promise: Promise<any> | null = null;

export function amapKey() {
  return (import.meta.env.VITE_AMAP_KEY || '').trim();
}

export function hasAmapKey() {
  return amapKey().length > 0;
}

/**
 * 按需加载高德 JS API（只加载一次）。
 * 未配置 Key 时 reject，调用方回退到 SVG 示意图。
 */
export function loadAmap(): Promise<any> {
  const key = amapKey();
  if (!key) return Promise.reject(new Error('未配置 VITE_AMAP_KEY'));

  const w = window as any;
  if (w.AMap) return Promise.resolve(w.AMap);
  if (promise) return promise;

  const securityCode = (import.meta.env.VITE_AMAP_SECURITY_CODE || '').trim();
  if (securityCode) w._AMapSecurityConfig = { securityJsCode: securityCode };

  promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=AMap.DistrictSearch`;
    script.async = true;
    script.onload = () => {
      if (w.AMap) resolve(w.AMap);
      else reject(new Error('高德 JS API 加载完成但没有 AMap 对象'));
    };
    script.onerror = () => {
      promise = null;
      reject(new Error('高德 JS API 加载失败，请检查 Key 与网络'));
    };
    document.head.appendChild(script);
  });

  return promise;
}
