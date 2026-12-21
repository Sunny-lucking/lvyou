<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue';
</script>

<template>
  <main class="container holder">
    <div class="big-ico"><AppIcon name="edit" :size="32" /></div>
    <p class="eyebrow">旅行资讯</p>
    <h1>路上的新鲜事</h1>
    <p class="lead">资讯功能即将开放。届时可在此浏览、检索旅行动态，并由后台统一维护内容。</p>
    <RouterLink to="/explore" class="back">返回探索 <AppIcon name="arrow" :size="14" /></RouterLink>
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
  padding-bottom: 60px;
}

.big-ico {
  width: 76px;
  height: 76px;
  border-radius: 21px;
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand);
  margin-bottom: 18px;
}

.eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--brand);
  margin: 0 0 8px;
}

h1 {
  font-size: 26px;
  font-weight: 750;
  margin: 0 0 10px;
}

.lead {
  font-size: 14px;
  color: var(--ink-3);
  max-width: 420px;
  line-height: 1.7;
  margin: 0 0 22px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--brand);
}
</style>
