<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue';
</script>

<template>
  <div class="page nf">
    <div class="container">
      <div class="box">
        <div class="emoji">🗺️</div>
        <h1>这条路还没人走过</h1>
        <p>页面不存在，或者攻略已经被作者删掉了。</p>
        <RouterLink to="/" class="btn btn-primary">
          <AppIcon name="back" :size="15" />
          回到发现页
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nf {
  display: grid;
  place-items: center;
  min-height: calc(100vh - var(--header-h) - 120px);
}

.box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.emoji {
  font-size: 52px;
}

h1 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

p {
  font-size: 13.5px;
  color: var(--ink-3);
  margin-bottom: 6px;
}
</style>
