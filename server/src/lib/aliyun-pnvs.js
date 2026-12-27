import DypnsapiPkg, {
  GetAuthTokenRequest,
  GetPhoneWithTokenRequest,
  SendSmsVerifyCodeRequest,
  CheckSmsVerifyCodeRequest,
} from '@alicloud/dypnsapi20170525';
import { $OpenApiUtil } from '@alicloud/openapi-core';
import { CONFIG } from '../config.js';

// 该 SDK 是 CJS 包，Node ESM 下默认导出会多包一层 default
const DypnsapiClient = DypnsapiPkg.default || DypnsapiPkg;

/**
 * 阿里云号码认证服务（PNVS / dypnsapi 2017-05-25）封装：
 * - H5 一键登录：GetAuthToken（下发鉴权 token）+ GetPhoneWithToken（spToken 换手机号）
 * - 短信认证：SendSmsVerifyCode + CheckSmsVerifyCode
 */
let client = null;

function getClient() {
  if (!client) {
    client = new DypnsapiClient(
      new $OpenApiUtil.Config({
        accessKeyId: CONFIG.pnvs.accessKeyId,
        accessKeySecret: CONFIG.pnvs.accessKeySecret,
        endpoint: CONFIG.pnvs.endpoint,
        regionId: 'cn-hangzhou',
      }),
    );
  }
  return client;
}

export class PnvsError extends Error {
  constructor(message, code = '', status = 502) {
    super(message);
    this.name = 'PnvsError';
    this.code = code;
    this.status = status;
  }
}

const ERROR_HINTS = [
  [/FUNCTION_NOT_OPENED/i, '号码认证服务未开通，或当前套餐包无法抵扣该能力'],
  [/BUSINESS_LIMIT_CONTROL/i, '今日短信发送次数已达上限，请明天再试'],
  [/FREQUENCY_FAIL/i, '验证码发送太频繁，请稍后再试'],
  [/MOBILE_NUMBER_ILLEGAL/i, '手机号格式不正确'],
  [/PRODUCT_UNSUBSCRIBE|PRODUCT_UN_SUBSCRIPT/i, '号码认证服务尚未开通，请先在阿里云控制台开通并购买对应套餐包'],
  [/InvalidAccessKeyId|SignatureDoesNotMatch|InvalidAccessKey/i, '阿里云 AccessKey 配置不正确，请检查 ALIYUN_ACCESS_KEY_ID / SECRET'],
  [/Forbidden.RAM|Forbidden/i, 'RAM 用户没有号码认证权限，请检查授权策略'],
  [/InvalidParameter|MissingParameter|isv\.INVALID_PARAM/i, '阿里云接口参数不正确，请检查号码认证方案配置'],
];

function toPnvsError(err, fallback = '阿里云号码认证服务调用失败') {
  if (err instanceof PnvsError) return err;
  const data = err?.data || {};
  const code = String(err?.code || data.Code || data.code || '');
  const rawMessage = String(err?.message || data.Message || data.message || fallback);
  const hint = ERROR_HINTS.find(([re]) => re.test(code) || re.test(rawMessage));
  const message = hint ? hint[1] : `${fallback}（${code || rawMessage}）`;
  return new PnvsError(message, code, 502);
}

function assertBodyOk(body, fallback) {
  const code = body?.code;
  if (code && String(code).toUpperCase() !== 'OK') {
    throw new PnvsError(`${fallback}：${body?.message || code}`, String(code));
  }
}

/* ---------------- H5 一键登录 ---------------- */

// GetAuthToken 的 accessToken 有效期 10 分钟，这里缓存 8 分钟，避免每次点击都调阿里云
let authTokenCache = { value: null, expiresAt: 0 };

export async function getH5AuthToken() {
  if (authTokenCache.value && Date.now() < authTokenCache.expiresAt) return authTokenCache.value;
  try {
    const res = await getClient().getAuthToken(
      new GetAuthTokenRequest({
        bizType: 1, // 1 = 一键登录
        sceneCode: CONFIG.pnvs.sceneCode,
        origin: CONFIG.pnvs.origin,
        url: CONFIG.pnvs.pageUrl,
      }),
    );
    const body = res?.body || {};
    assertBodyOk(body, '获取一键登录鉴权失败');
    const accessToken = body.tokenInfo?.accessToken || body.accessToken || '';
    const jwtToken = body.tokenInfo?.jwtToken || body.jwtToken || '';
    if (!accessToken || !jwtToken) throw new PnvsError('阿里云未返回鉴权 Token', body?.code || '');
    const value = { accessToken, jwtToken };
    authTokenCache = { value, expiresAt: Date.now() + 8 * 60 * 1000 };
    return value;
  } catch (err) {
    throw toPnvsError(err, '获取一键登录鉴权失败');
  }
}

/** 用 H5 SDK 返回的 spToken 换取完整手机号 */
export async function getPhoneBySpToken(spToken) {
  try {
    const res = await getClient().getPhoneWithToken(new GetPhoneWithTokenRequest({ spToken }));
    const body = res?.body || {};
    assertBodyOk(body, '一键登录取号失败');
    const mobile = body.data?.mobile || body.mobile || '';
    if (!mobile) throw new PnvsError('未能获取到本机号码，请改用短信验证码登录', body?.code || '');
    return String(mobile).replace(/\D/g, '');
  } catch (err) {
    throw toPnvsError(err, '一键登录取号失败');
  }
}

/* ---------------- 短信认证 ---------------- */

/**
 * 发送短信验证码
 * 注意：只传阿里云文档示例里的最小参数集（手机号 / 签名 / 模板 / 模板参数）。
 * 实测额外传 codeLength / interval / returnVerifyCode 等参数会触发阿里云 "InternalError: System Internal Error"，
 * 默认按模板生成 4 位数字验证码、5 分钟有效、60 秒频控。
 */
export async function sendSmsVerifyCode(phone) {
  try {
    const res = await getClient().sendSmsVerifyCode(
      new SendSmsVerifyCodeRequest({
        phoneNumber: phone,
        signName: CONFIG.pnvs.smsSignName,
        templateCode: CONFIG.pnvs.smsTemplateCode,
        templateParam: CONFIG.pnvs.smsTemplateParam,
      }),
    );
    const body = res?.body || {};
    if (body.success === false || (body.code && String(body.code).toUpperCase() !== 'OK')) {
      const hint = /FREQUENCY/i.test(String(body.code || ''))
        ? '验证码发送太频繁，请 60 秒后再试'
        : `短信验证码发送失败：${body.message || body.code || '未知错误'}`;
      throw new PnvsError(hint, String(body.code || ''));
    }
    return {
      requestId: body.model?.requestId || body.requestId || '',
      devCode: '',
    };
  } catch (err) {
    throw toPnvsError(err, '短信验证码发送失败');
  }
}

/** 校验短信验证码，返回是否通过（验证码错误/过期返回 false，只有服务异常才抛错） */
export async function checkSmsVerifyCode(phone, code) {
  try {
    const res = await getClient().checkSmsVerifyCode(
      new CheckSmsVerifyCodeRequest({
        phoneNumber: phone,
        countryCode: '86',
        verifyCode: String(code || '').trim(),
      }),
    );
    const body = res?.body || {};
    if (body.success === false || (body.code && String(body.code).toUpperCase() !== 'OK')) {
      const codeStr = String(body.code || '');
      if (/ValidateFail/i.test(codeStr)) return false;
      throw new PnvsError(`短信验证码校验失败：${body.message || body.code || '未知错误'}`, codeStr);
    }
    return body.model?.verifyResult === 'PASS';
  } catch (err) {
    if (err instanceof PnvsError) throw err;
    const code = String(err?.code || err?.data?.Code || '');
    // 阿里云校验不通过时 SDK 会抛 isv.ValidateFail（验证码错误 / 已过期 / 尝试次数过多）
    if (/ValidateFail/i.test(code)) return false;
    throw toPnvsError(err, '短信验证码校验失败');
  }
}
