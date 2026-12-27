<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { LoginPanel } from '@peigexing/auth-kit/vue';

const route = useRoute();
const router = useRouter();

const redirect = computed(() =>
  typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect
    : '/',
);

function onSuccess() {
  router.replace(redirect.value);
}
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

      <!-- 登录表单与子站弹窗共用公共组件（手机号一键登录 / 短信验证码 / 邮箱验证码） -->
      <LoginPanel variant="page" @success="onSuccess" />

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
}
</style>
