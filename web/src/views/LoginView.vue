<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import { loginWithCode } from '@/stores/auth';
import { appConfig } from '@/api/config';
import AppIcon from '@/components/AppIcon.vue';

const route = useRoute();
const router = useRouter();

const email = ref('');
const code = ref('');
const sending = ref(false);
const submitting = ref(false);
const error = ref('');
const devCode = ref('');
const sentTo = ref('');
const countdown = ref(0);
const codeFocused = ref(false);
const codeRef = ref<HTMLInputElement | null>(null);
let timer: number | undefined;

function onCodeInput() {
  const cleaned = code.value.replace(/\D/g, '').slice(0, 6);
  if (cleaned !== code.value) code.value = cleaned;
}

const emailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()));
const canSend = computed(() => emailValid.value && !sending.value && countdown.value === 0);
const canSubmit = computed(
  () => emailValid.value && code.value.trim().length >= 4 && !submitting.value,
);

const redirect = computed(() =>
  typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect
    : '/',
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
    timer = window.setInterval(() => {
      countdown.value -= 1;
      if (countdown.value <= 0) window.clearInterval(timer);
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

onBeforeUnmount(() => window.clearInterval(timer));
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
      <p class="sub">用邮箱验证码登录，不用记密码；第一次登录会自动创建账号。</p>

      <p v-if="!appConfig.mailEnabled" class="mode-note">
        当前是演示模式：没有配置邮件服务，验证码会直接显示在下面，不会发邮件。
      </p>

      <div class="form">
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
          演示模式：没有接邮件服务，验证码是
          <b>{{ devCode }}</b>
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
        <p><AppIcon name="clock" :size="13" /> 验证码 10 分钟内有效，每分钟可重发一次</p>
        <p v-if="appConfig.mailEnabled">
          <AppIcon name="check" :size="13" /> 验证码会发到你的邮箱，没收到记得看看垃圾箱
        </p>
        <p v-else>
          <AppIcon name="compass" :size="13" /> 当前没配 SMTP，验证码直接显示在页面上（配置后自动发邮件）
        </p>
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

.mode-note {
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  background: #fff8ec;
  border: 1px solid #ffe6c2;
  font-size: 12px;
  line-height: 1.6;
  color: #8a5a12;
}

.form {
  margin-top: 26px;
  display: flex;
  flex-direction: column;
  gap: 16px;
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

/* 验证码：6 个格子，真实输入框透明覆盖在上面 */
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
