<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import { loginWithCode, loginWithOneClick, loginWithPhone } from '@/stores/auth';
import { appConfig } from '@/api/config';
import { requestOneClickToken } from '@/lib/numberAuth';
import AppIcon from '@/components/AppIcon.vue';

const route = useRoute();
const router = useRouter();

const redirect = computed(() =>
  typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect
    : '/',
);

type LoginMode = 'phone' | 'email';
const mode = ref<LoginMode>(appConfig.phoneLoginEnabled ? 'phone' : 'email');
const error = ref('');

function switchMode(next: LoginMode) {
  mode.value = next;
  error.value = '';
}

/* ---------------- 邮箱验证码登录（保留原有账号体系） ---------------- */
const email = ref('');
const code = ref('');
const sending = ref(false);
const submitting = ref(false);
const devCode = ref('');
const sentTo = ref('');
const countdown = ref(0);
const codeFocused = ref(false);
const codeRef = ref<HTMLInputElement | null>(null);
let emailTimer: number | undefined;

function onCodeInput() {
  const cleaned = code.value.replace(/\D/g, '').slice(0, 6);
  if (cleaned !== code.value) code.value = cleaned;
}

const emailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()));
const canSend = computed(() => emailValid.value && !sending.value && countdown.value === 0);
const canSubmit = computed(
  () => emailValid.value && code.value.trim().length >= 4 && !submitting.value,
);

async function sendCode() {
  if (!canSend.value) return;
  error.value = '';
  sending.value = true;
  try {
    const res = await api.authCode(email.value.trim());
    devCode.value = res.devCode || '';
    sentTo.value = res.sent ? email.value.trim() : '';
    code.value = '';
    countdown.value = 60;
    emailTimer = window.setInterval(() => {
      countdown.value -= 1;
      if (countdown.value <= 0) window.clearInterval(emailTimer);
    }, 1000);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    sending.value = false;
  }
}

async function submit() {
  if (!canSubmit.value) return;
  error.value = '';
  submitting.value = true;
  try {
    await loginWithCode(email.value.trim(), code.value.trim());
    router.replace(redirect.value);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    submitting.value = false;
  }
}

/* ---------------- 手机号登录：阿里云 H5 一键登录 + 短信验证码 ---------------- */
const phone = ref('');
const phoneCode = ref('');
const phoneSending = ref(false);
const phoneSubmitting = ref(false);
const phoneDevCode = ref('');
const phoneSentTo = ref('');
const phoneCountdown = ref(0);
const phoneCodeFocused = ref(false);
const phoneCodeRef = ref<HTMLInputElement | null>(null);
const oneClickBusy = ref(false);
let smsTimer: number | undefined;

function onPhoneInput() {
  const cleaned = phone.value.replace(/\D/g, '').slice(0, 11);
  if (cleaned !== phone.value) phone.value = cleaned;
}

function onPhoneCodeInput() {
  const cleaned = phoneCode.value.replace(/\D/g, '').slice(0, 4);
  if (cleaned !== phoneCode.value) phoneCode.value = cleaned;
}

const phoneValid = computed(() => /^1[3-9]\d{9}$/.test(phone.value.trim()));
const canSendSms = computed(
  () => phoneValid.value && !phoneSending.value && phoneCountdown.value === 0 && Boolean(appConfig.phoneLoginEnabled),
);
const canSubmitPhone = computed(
  () => phoneValid.value && phoneCode.value.trim().length === 4 && !phoneSubmitting.value,
);

async function sendSmsCode() {
  if (!canSendSms.value) return;
  error.value = '';
  phoneSending.value = true;
  try {
    const res = await api.authPhoneCode(phone.value.trim());
    phoneDevCode.value = res.devCode || '';
    phoneSentTo.value = res.sent ? phone.value.trim() : '';
    phoneCode.value = '';
    phoneCountdown.value = 60;
    smsTimer = window.setInterval(() => {
      phoneCountdown.value -= 1;
      if (phoneCountdown.value <= 0) window.clearInterval(smsTimer);
    }, 1000);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    phoneSending.value = false;
  }
}

async function submitPhone() {
  if (!canSubmitPhone.value) return;
  error.value = '';
  phoneSubmitting.value = true;
  try {
    await loginWithPhone(phone.value.trim(), phoneCode.value.trim());
    router.replace(redirect.value);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    phoneSubmitting.value = false;
  }
}

async function submitOneClick() {
  if (oneClickBusy.value || !appConfig.phoneOneClickEnabled) return;
  error.value = '';
  oneClickBusy.value = true;
  try {
    const { accessToken, jwtToken } = await api.authOneClickToken();
    const spToken = await requestOneClickToken({
      accessToken,
      jwtToken,
      navText: '本机号码一键登录',
      subtitle: '培歌行 · 行天下',
      btnText: '登录',
    });
    await loginWithOneClick(spToken);
    router.replace(redirect.value);
  } catch (err) {
    error.value = (err as Error).message || '一键登录失败，请改用短信验证码登录';
  } finally {
    oneClickBusy.value = false;
  }
}

onBeforeUnmount(() => {
  window.clearInterval(emailTimer);
  window.clearInterval(smsTimer);
});
</script>

<template>
  <div class="page login">
    <div class="container box">
      <div class="brand">
        <span class="mark">行</span>
        <span class="name">培歌行</span>
        <span class="slogan">行天下</span>
      </div>

      <h1>登录</h1>
      <p class="sub">
        {{ mode === 'phone' ? '使用手机号一键登录或验证码登录，首次登录自动注册账号。' : '用邮箱验证码登录，不用记密码；第一次登录会自动创建账号。' }}
      </p>

      <div class="tabs" role="tablist" aria-label="登录方式">
        <button
          class="tab"
          :class="{ active: mode === 'phone' }"
          type="button"
          role="tab"
          :aria-selected="mode === 'phone'"
          @click="switchMode('phone')"
        >
          <AppIcon name="phone" :size="14" /> 手机号登录
        </button>
        <button
          class="tab"
          :class="{ active: mode === 'email' }"
          type="button"
          role="tab"
          :aria-selected="mode === 'email'"
          @click="switchMode('email')"
        >
          <AppIcon name="edit" :size="14" /> 邮箱登录
        </button>
      </div>

      <!-- 手机号登录 -->
      <div v-if="mode === 'phone'" class="form">
        <div v-if="appConfig.phoneOneClickEnabled" class="oneclick">
          <button
            class="btn btn-primary btn-lg oneclick-btn"
            type="button"
            :disabled="oneClickBusy"
            @click="submitOneClick"
          >
            <AppIcon name="phone" :size="17" />
            {{ oneClickBusy ? '正在唤起一键登录…' : '本机号码一键登录' }}
          </button>
          <p class="oneclick-hint">免输手机号，使用本机移动数据自动识别（需关闭 Wi-Fi）</p>
          <div class="divider"><span>或使用短信验证码登录</span></div>
        </div>

        <div v-if="!appConfig.phoneLoginEnabled && !appConfig.phoneOneClickEnabled" class="notice">
          <AppIcon name="clock" :size="14" />
          <span>手机号登录服务尚未配置，请先使用邮箱验证码登录。</span>
        </div>

        <template v-if="appConfig.phoneLoginEnabled">
          <label class="field">
            <span>手机号</span>
            <div class="input-row">
              <input
                v-model="phone"
                type="tel"
                inputmode="numeric"
                autocomplete="tel"
                maxlength="11"
                placeholder="请输入 11 位手机号"
                @input="onPhoneInput"
                @keydown.enter.prevent="sendSmsCode"
              />
              <button class="send" type="button" :disabled="!canSendSms" @click="sendSmsCode">
                {{ phoneCountdown > 0 ? `${phoneCountdown}s 后重发` : phoneSending ? '发送中…' : '获取验证码' }}
              </button>
            </div>
          </label>

          <label class="field">
            <span>验证码</span>
            <div class="code-wrap" :class="{ focused: phoneCodeFocused }">
              <input
                ref="phoneCodeRef"
                v-model="phoneCode"
                class="code-real"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="4"
                aria-label="4 位短信验证码"
                @input="onPhoneCodeInput"
                @focus="phoneCodeFocused = true"
                @blur="phoneCodeFocused = false"
                @keydown.enter.prevent="submitPhone"
              />
              <div class="code-cells code-cells-4" aria-hidden="true">
                <span
                  v-for="i in 4"
                  :key="i"
                  class="cell"
                  :class="{
                    filled: phoneCode.length >= i,
                    active: phoneCodeFocused && phoneCode.length === i - 1,
                  }"
                >
                  {{ phoneCode[i - 1] || '' }}
                </span>
              </div>
            </div>
          </label>

          <p v-if="phoneDevCode" class="dev-code">
            测试模式：短信验证码为 <b>{{ phoneDevCode }}</b>
          </p>
          <p v-else-if="phoneSentTo" class="sent">
            <AppIcon name="check" :size="14" />
            <span>
              验证码已发送到 <b>{{ phoneSentTo }}</b>，短信签名显示<b>【恒创联众】</b>就是我们发送的验证码，请注意查收
            </span>
          </p>
        </template>

        <p v-if="error" class="error">{{ error }}</p>

        <button
          v-if="appConfig.phoneLoginEnabled"
          class="btn btn-primary btn-lg submit"
          type="button"
          :disabled="!canSubmitPhone"
          @click="submitPhone"
        >
          {{ phoneSubmitting ? '登录中…' : '登录 / 注册' }}
        </button>
      </div>

      <!-- 邮箱登录（保留原账号体系） -->
      <div v-else class="form">
        <label class="field">
          <span>邮箱</span>
          <div class="input-row">
            <input
              v-model="email"
              type="email"
              inputmode="email"
              autocomplete="email"
              placeholder="you@example.com"
              @keydown.enter.prevent="sendCode"
            />
            <button class="send" type="button" :disabled="!canSend" @click="sendCode">
              {{ countdown > 0 ? `${countdown}s 后重发` : sending ? '发送中…' : '获取验证码' }}
            </button>
          </div>
        </label>

        <label class="field">
          <span>验证码</span>
          <div class="code-wrap" :class="{ focused: codeFocused }">
            <input
              ref="codeRef"
              v-model="code"
              class="code-real"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              aria-label="6 位验证码"
              @input="onCodeInput"
              @focus="codeFocused = true"
              @blur="codeFocused = false"
              @keydown.enter.prevent="submit"
            />
            <div class="code-cells" aria-hidden="true">
              <span
                v-for="i in 6"
                :key="i"
                class="cell"
                :class="{
                  filled: code.length >= i,
                  active: codeFocused && code.length === i - 1,
                }"
              >
                {{ code[i - 1] || '' }}
              </span>
            </div>
          </div>
        </label>

        <p v-if="devCode" class="dev-code">
          演示模式：没有接邮件服务，验证码是 <b>{{ devCode }}</b>
        </p>
        <p v-else-if="sentTo" class="sent">
          <AppIcon name="check" :size="14" />
          <span>验证码已发送到 <b>{{ sentTo }}</b>，请到邮箱查收（也看看垃圾箱）</span>
        </p>

        <p v-if="error" class="error">{{ error }}</p>

        <button class="btn btn-primary btn-lg submit" type="button" :disabled="!canSubmit" @click="submit">
          {{ submitting ? '登录中…' : '登录' }}
        </button>
      </div>

      <div class="tips">
        <template v-if="mode === 'phone'">
          <p><AppIcon name="clock" :size="13" /> 短信验证码 5 分钟内有效，每分钟可重发一次</p>
          <p v-if="appConfig.phoneOneClickEnabled">
            <AppIcon name="compass" :size="13" /> 一键登录需关闭 Wi-Fi，使用 4G/5G 移动数据网络
          </p>
          <p><AppIcon name="user" :size="13" /> 手机号首次登录自动注册，可在「我的」里绑定邮箱</p>
        </template>
        <template v-else>
          <p><AppIcon name="clock" :size="13" /> 验证码 10 分钟内有效，每分钟可重发一次</p>
          <p v-if="appConfig.mailEnabled">
            <AppIcon name="check" :size="13" /> 验证码会发到你的邮箱，没收到记得看看垃圾箱
          </p>
          <p v-else>
            <AppIcon name="compass" :size="13" /> 当前没配 SMTP，验证码直接显示在页面上（配置后自动发邮件）
          </p>
        </template>
      </div>

      <RouterLink to="/" class="back">先随便逛逛</RouterLink>
    </div>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  background: linear-gradient(180deg, #fff6f8 0%, #ffffff 380px);
  min-height: 100vh;
  padding: 24px 0 60px;
}

.box {
  max-width: 420px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 26px;
}

.mark {
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: var(--brand);
  color: #fff;
  font-size: 19px;
  font-weight: 700;
  display: grid;
  place-items: center;
  box-shadow: 0 6px 16px rgba(255, 43, 78, 0.3);
}

.name {
  font-size: 17px;
  font-weight: 700;
}

.slogan {
  font-size: 12px;
  font-weight: 500;
  color: var(--brand);
  background: var(--brand-soft);
  padding: 2px 8px;
  border-radius: 999px;
  margin-left: 2px;
}

h1 {
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -0.03em;
}

.sub {
  margin-top: 8px;
  font-size: 13.5px;
  color: var(--ink-3);
  line-height: 1.7;
}

.tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 22px;
  padding: 4px;
  border-radius: 14px;
  background: var(--bg-3);
}

.tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 40px;
  border: none;
  border-radius: 11px;
  background: transparent;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-3);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.tab.active {
  background: #fff;
  color: var(--brand);
  box-shadow: var(--shadow-1);
}

.form {
  margin-top: 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.oneclick {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.oneclick-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.oneclick-btn:disabled {
  opacity: 0.72;
}

.oneclick-hint {
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
}

.divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 6px 0 2px;
  font-size: 12px;
  color: var(--muted);
}

.divider::before,
.divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff8ec;
  border: 1px solid #ffe6c2;
  font-size: 12.5px;
  line-height: 1.6;
  color: #96601a;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.field > span {
  font-size: 12.5px;
  color: var(--ink-3);
}

.input-row {
  display: flex;
  gap: 8px;
}

input {
  flex: 1;
  min-width: 0;
  height: 46px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: #fff;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

input:focus {
  border-color: #ffb7c4;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

/* 验证码：6 个格子，真实输入框透明覆盖在上方 */
.code-wrap {
  position: relative;
}

.code-real {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  opacity: 0;
  font-size: 16px;
  caret-color: transparent;
}

.code-cells {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}

.code-cells-4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  max-width: 288px;
}

.cell {
  height: 54px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: #fff;
  display: grid;
  place-items: center;
  font-size: 21px;
  font-weight: 700;
  color: var(--ink);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.cell.filled {
  border-color: #ffc9d4;
  background: #fff7f9;
}

.cell.active {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.1);
}

.cell.active::after {
  content: '';
  width: 2px;
  height: 22px;
  border-radius: 1px;
  background: var(--brand);
  animation: caret-blink 1s steps(1) infinite;
}

@keyframes caret-blink {
  50% {
    opacity: 0;
  }
}

.send {
  flex: none;
  height: 46px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--brand);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.send:disabled {
  color: var(--muted);
  background: var(--bg-2);
  cursor: not-allowed;
}

.dev-code {
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff8ec;
  border: 1px solid #ffe6c2;
  font-size: 12.5px;
  color: #96601a;
}

.dev-code b {
  letter-spacing: 1px;
  color: #7a4b0f;
}

.sent {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f0faf3;
  border: 1px solid #cfeeda;
  font-size: 12.5px;
  line-height: 1.6;
  color: #14713d;
}

.sent :deep(svg) {
  flex: none;
  margin-top: 2px;
}

.sent b {
  font-weight: 600;
  word-break: break-all;
}

.error {
  font-size: 12.5px;
  color: var(--brand);
}

.submit {
  width: 100%;
  margin-top: 4px;
}

.tips {
  margin-top: 22px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tips p {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--muted);
}

.back {
  display: inline-block;
  margin-top: 24px;
  font-size: 13px;
  color: var(--ink-3);
}

.back:hover {
  color: var(--brand);
}

@media (max-width: 640px) {
  .login {
    min-height: 100dvh;
    padding: 18px 0 40px;
  }

  h1 {
    font-size: 24px;
  }

  input {
    height: 48px;
    font-size: 16px;
  }

  .code-cells {
    gap: 6px;
  }

  .cell {
    height: 50px;
    font-size: 19px;
  }

  .send {
    height: 48px;
  }
}
</style>
