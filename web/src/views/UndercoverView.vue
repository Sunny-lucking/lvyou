<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue';
// 旧占位路由：游戏已部署为独立应用 /wodi/，进入即跳转过去
if (typeof window !== 'undefined') window.location.replace('/wodi/');
</script>

<template>
  <main class="container holder">
    <p class="lead">正在前往「谁是卧底」…</p>
    <a href="/wodi/" class="back">点此进入 <AppIcon name="arrow" :size="14" /></a>
  </main>
</template>

<style scoped>
.holder {
  min-height: 62vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding-top: 40px;
}
.lead {
  font-size: 14px;
  color: var(--ink-3);
}
.back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--brand);
  margin-top: 12px;
}
</style>
