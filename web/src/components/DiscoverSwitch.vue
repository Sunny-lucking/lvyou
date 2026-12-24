<script setup lang="ts">
/** 「发现」页内的攻略 / 景点切换，直接复用筛选胶囊行，不增加垂直高度 */
defineProps<{ active: 'guides' | 'attractions' }>();
</script>

<template>
  <div class="discover-switch" role="tablist" aria-label="发现内容切换">
    <RouterLink
      to="/"
      class="chip ds-item"
      :class="{ active: active === 'guides', 'chip-brand': active === 'guides' }"
      role="tab"
      :aria-selected="active === 'guides'"
    >
      攻略
    </RouterLink>
    <RouterLink
      to="/attractions"
      class="chip ds-item"
      :class="{ active: active === 'attractions', 'chip-brand': active === 'attractions' }"
      role="tab"
      :aria-selected="active === 'attractions'"
    >
      景点
    </RouterLink>
    <span class="ds-sep" aria-hidden="true" />
  </div>
</template>

<style scoped>
.discover-switch {
  position: sticky;
  left: 0;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  padding-right: 6px;
  background: #fff;
}

.ds-item {
  text-decoration: none;
  font-weight: 600;
}

.ds-sep {
  width: 1px;
  height: 15px;
  background: var(--line-2);
  flex: none;
  margin-left: 2px;
}
</style>
