/** 阿里云号码认证 H5 SDK（numberAuth-web-sdk 2.1.15）：按需懒加载 + 一键登录取 spToken */

export interface PnvsCallbackResult {
  code?: string | number;
  msg?: string;
  spToken?: string;
  requestId?: string;
  content?: unknown;
}

interface PhoneNumberServerLike {
  checkLoginAvailable(opts: {
    accessToken: string;
    jwtToken: string;
    timeout?: number;
    success: (res: PnvsCallbackResult) => void;
    error: (res: PnvsCallbackResult) => void;
  }): void;
  getLoginToken(opts: {
    authPageOption: Record<string, unknown>;
    timeout?: number;
    success: (res: PnvsCallbackResult) => void;
    error: (res: PnvsCallbackResult) => void;
    watch?: (status: number, data?: Record<string, unknown>) => void;
  }): void;
  closeLoginPage?: () => void;
  getConnection?: () => string;
  setLoggerEnable?: (enable: boolean) => void;
}

declare global {
  interface Window {
    PhoneNumberServer?: new () => PhoneNumberServerLike;
  }
}

const SDK_SRC = '/vendor/numberAuth-web-sdk.js';
let loadPromise: Promise<void> | null = null;

/** 动态加载本地托管的官方网页 SDK（挂在 public/vendor 下，只在登录页需要时加载） */
export function loadNumberAuthSdk(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('当前环境不支持一键登录'));
  if (window.PhoneNumberServer) return Promise.resolve();
  if (!loadPromise) {
    loadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(`script[data-pnvs-sdk]`);
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('一键登录 SDK 加载失败')));
        return;
      }
      const script = document.createElement('script');
      script.src = SDK_SRC;
      script.async = true;
      script.dataset.pnvsSdk = '1';
      script.onload = () => {
        if (window.PhoneNumberServer) resolve();
        else reject(new Error('一键登录 SDK 加载失败'));
      };
      script.onerror = () => {
        loadPromise = null;
        script.remove();
        reject(new Error('一键登录 SDK 加载失败，请改用短信验证码登录'));
      };
      document.head.appendChild(script);
    });
  }
  return loadPromise;
}

function describeSdkError(res: PnvsCallbackResult | undefined, fallback: string) {
  const code = res?.code != null ? String(res.code) : '';
  const msg = String(res?.msg || '').trim();
  if (msg) return `${fallback}：${msg}`;
  if (code) return `${fallback}（${code}）`;
  return fallback;
}

/**
 * 唤起运营商授权页，用户输入手机号中间 4 位并同意协议后返回 spToken。
 * 失败/取消就 reject，让登录页提示并引导改用短信验证码登录。
 */
export async function requestOneClickToken(opts: {
  accessToken: string;
  jwtToken: string;
  navText?: string;
  subtitle?: string;
  btnText?: string;
}): Promise<string> {
  await loadNumberAuthSdk();
  const PhoneNumberServer = window.PhoneNumberServer;
  if (!PhoneNumberServer) throw new Error('一键登录组件不可用，请改用短信验证码登录');
  const server = new PhoneNumberServer();
  server.setLoggerEnable?.(false);

  await new Promise<void>((resolve, reject) => {
    server.checkLoginAvailable({
      accessToken: opts.accessToken,
      jwtToken: opts.jwtToken,
      timeout: 10,
      success: (res) => {
        if (String(res?.code) === '600000') resolve();
        else reject(new Error(describeSdkError(res, '当前环境不支持一键登录，请关闭 Wi-Fi 使用移动数据，或改用短信验证码登录')));
      },
      error: (res) => {
        reject(new Error(describeSdkError(res, '一键登录环境检测未通过，请关闭 Wi-Fi 使用移动数据，或改用短信验证码登录')));
      },
    });
  });

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    server.getLoginToken({
      authPageOption: {
        navText: opts.navText || '本机号码一键登录',
        subtitle: opts.subtitle || '',
        btnText: opts.btnText || '登录',
        privacyBefore: '我已阅读并同意',
        isDialog: true,
        manualClose: true,
      },
      timeout: 5,
      success: (res) => {
        if (String(res?.code) === '600000' && res.spToken) {
          server.closeLoginPage?.();
          finish(() => resolve(res.spToken as string));
        } else {
          finish(() => reject(new Error(describeSdkError(res, '一键登录失败，请改用短信验证码登录'))));
        }
      },
      error: (res) => {
        server.closeLoginPage?.();
        finish(() => reject(new Error(describeSdkError(res, '一键登录失败，请改用短信验证码登录'))));
      },
      watch: (status) => {
        // status = 2：用户主动点击返回/关闭授权页
        if (status === 2) finish(() => reject(new Error('已取消一键登录，可以使用下方短信验证码登录')));
      },
    });
  });
}
