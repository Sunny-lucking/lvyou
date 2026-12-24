<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import { auth } from '@/stores/auth';
import type { Attraction, AttractionMark, GuideSummary } from '@/types';
import AppIcon from '@/components/AppIcon.vue';
import CoverArt from '@/components/CoverArt.vue';
import AttractionMap from '@/components/AttractionMap.vue';
import GuideComments from '@/components/GuideComments.vue';

const route = useRoute();
const router = useRouter();

const attraction = ref<Attraction | null>(null);
const guides = ref<GuideSummary[]>([]);
const mark = ref<AttractionMark | null>(null);
const loading = ref(true);
const error = ref('');
const photoIndex = ref(0);
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const photos = computed(() => attraction.value?.images?.length ? attraction.value.images : attraction.value?.cover ? [attraction.value.cover] : []);

function showToast(msg: string) {
  toast.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.value = ''; }, 2200);
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await api.attractionDetail(String(route.params.id));
    attraction.value = res.attraction;
    guides.value = res.guides;
    mark.value = res.mark;
    photoIndex.value = 0;
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
}

async function setMark(status: 'want' | 'visited') {
  if (!auth.user) {
    router.push({ path: '/login', query: { redirect: route.fullPath } });
    return;
  }
  if (!attraction.value) return;
  const next = mark.value?.status === status ? 'clear' : status;
  try {
    const res = await api.markAttraction(attraction.value.id, next);
    mark.value = res.mark;
    showToast(next === 'visited' ? '已加入我的足迹' : next === 'want' ? '已加入想去清单' : '已取消标记');
  } catch (err) {
    showToast((err as Error).message);
  }
}

function movePhoto(delta: number) {
  const n = photos.value.length;
  if (!n) return;
  photoIndex.value = (photoIndex.value + delta + n) % n;
}

onMounted(load);
watch(() => route.params.id, load);
</script>

<template>
  <main class="container detail-page">
    <div v-if="loading" class="state">正在加载景点…</div>
    <div v-else-if="error || !attraction" class="state">
      <p>{{ error || '景点不存在' }}</p>
      <RouterLink to="/attractions" class="btn btn-outline btn-sm">返回景点列表</RouterLink>
    </div>

    <template v-else>
      <!-- 图集 -->
      <section class="gallery">
        <img v-if="photos.length" :src="photos[photoIndex]" :alt="attraction.name" />
        <CoverArt v-else :seed="attraction.id" :scene="attraction.category" :ratio="16 / 9" />
        <template v-if="photos.length > 1">
          <button class="gal-btn prev" type="button" aria-label="上一张" @click="movePhoto(-1)">
            <AppIcon name="back" :size="18" />
          </button>
          <button class="gal-btn next" type="button" aria-label="下一张" @click="movePhoto(1)">
            <AppIcon name="arrow" :size="18" />
          </button>
          <span class="gal-dots">{{ photoIndex + 1 }} / {{ photos.length }}</span>
        </template>
      </section>

      <div class="detail-grid">
        <div class="main-col">
          <p class="crumb">
            <RouterLink to="/attractions">景点</RouterLink>
            <span>/</span>
            <span>{{ attraction.province }}</span>
            <span>/</span>
            <span>{{ attraction.city }}</span>
          </p>
          <h1 class="title">
            {{ attraction.name }}
            <i v-if="attraction.level" class="level">{{ attraction.level }}</i>
          </h1>
          <p class="sub">
            {{ [attraction.province, attraction.city === attraction.province ? '' : attraction.city, attraction.district, attraction.categoryLabel].filter(Boolean).join(' · ') }}
            <template v-if="attraction.rating"> · <b>{{ attraction.rating }}</b> 分</template>
          </p>

          <div class="tags">
            <span v-for="t in attraction.tags" :key="t" class="tag">{{ t }}</span>
          </div>

          <div class="info-card">
            <div v-if="attraction.openHours" class="info-row">
              <AppIcon name="sparkles" :size="16" />
              <span><strong>开放时间</strong>{{ attraction.openHours }}</span>
            </div>
            <div v-if="attraction.ticket" class="info-row">
              <AppIcon name="edit" :size="16" />
              <span><strong>门票</strong>{{ attraction.ticket }}</span>
            </div>
            <div v-if="attraction.address" class="info-row">
              <AppIcon name="pin" :size="16" />
              <span><strong>地址</strong>{{ attraction.address }}</span>
            </div>
            <div v-if="attraction.bestSeason" class="info-row">
              <AppIcon name="compass" :size="16" />
              <span><strong>最佳季节</strong>{{ attraction.bestSeason }}</span>
            </div>
            <div v-if="attraction.duration" class="info-row">
              <AppIcon name="route" :size="16" />
              <span><strong>建议时长</strong>{{ attraction.duration }}</span>
            </div>
            <p v-if="attraction.intro" class="intro">{{ attraction.intro }}</p>
          </div>

          <!-- 相关攻略 -->
          <section class="section">
            <h2>相关攻略 <span v-if="guides.length">{{ guides.length }}</span></h2>
            <div v-if="!guides.length" class="empty-guides">
              还没有攻略提到这里，<RouterLink to="/publish">去写一篇吧</RouterLink>
            </div>
            <div v-else class="guide-list">
              <RouterLink v-for="g in guides" :key="g.id" :to="`/guide/${g.id}`" class="guide-row">
                <span class="gr-cover">
                  <img v-if="g.cover" :src="g.cover" :alt="g.title" loading="lazy" />
                  <CoverArt v-else :seed="g.id" :scene="g.scene" :ratio="1" />
                </span>
                <span class="gr-body">
                  <strong>{{ g.title }}</strong>
                  <small>{{ g.city }} · {{ g.excerpt || '点击查看完整攻略' }}</small>
                </span>
                <AppIcon name="arrow" :size="15" />
              </RouterLink>
            </div>
          </section>

          <!-- 评论：与攻略详情同一套组件，支持文字/图片、回复与删除 -->
          <GuideComments :key="attraction.id" :attraction-id="attraction.id" />
        </div>

        <aside class="side-col">
          <div class="action-card">
            <p class="action-hint">记录与这个景点的关系</p>
            <button
              class="act-btn"
              :class="{ on: mark?.status === 'want' }"
              type="button"
              @click="setMark('want')"
            >
              <AppIcon name="heart" :size="17" />
              {{ mark?.status === 'want' ? '已加入想去' : '想去' }}
            </button>
            <button
              class="act-btn primary"
              :class="{ on: mark?.status === 'visited' }"
              type="button"
              @click="setMark('visited')"
            >
              <AppIcon name="pin" :size="17" />
              {{ mark?.status === 'visited' ? '已去过 · 已在足迹' : '我去过' }}
            </button>
          </div>

          <div v-if="attraction.lng !== null && attraction.lat !== null" class="mini-map">
            <AttractionMap :items="[attraction]" :active-id="attraction.id" />
            <p class="map-caption">{{ attraction.address || `${attraction.province} ${attraction.city}` }}</p>
          </div>
        </aside>
      </div>
    </template>

    <Transition name="toast">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </Transition>
  </main>
</template>

<style scoped>
/* 只补上下留白，左右内边距沿用 .container（手机 12px） */
.detail-page { padding-top: 20px; padding-bottom: 60px; }
.state { padding: 80px 20px; text-align: center; color: var(--ink-3); font-size: 14px; }

.gallery {
  position: relative;
  width: 100%;
  height: min(46vh, 420px);
  border-radius: 18px;
  overflow: hidden;
  background: var(--bg-3);
}
.gallery img { width: 100%; height: 100%; object-fit: cover; }
.gal-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 0;
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.gal-btn.prev { left: 12px; }
.gal-btn.next { right: 12px; }
.gal-dots {
  position: absolute;
  right: 14px;
  bottom: 12px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  font-size: 11px;
}

.detail-grid { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 28px; margin-top: 24px; }
.main-col, .side-col { min-width: 0; }
.crumb { display: flex; gap: 6px; font-size: 12px; color: var(--ink-3); }
.crumb a { color: var(--brand); text-decoration: none; }
.title { margin: 8px 0 4px; font-size: 28px; font-weight: 800; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.level { font-style: normal; font-size: 12px; padding: 2px 8px; border-radius: 6px; background: var(--brand-soft); color: var(--brand); font-weight: 700; }
.sub { margin: 0 0 12px; font-size: 13px; color: var(--ink-2); }
.sub b { color: #e8912b; }
.tags { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 18px; }

.info-card { border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; background: #fff; }
.info-row { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; font-size: 13px; color: var(--ink-2); border-bottom: 1px solid var(--line-2); }
.info-row:last-of-type { border-bottom: 0; }
.info-row svg { flex: none; margin-top: 2px; color: var(--brand); }
.info-row span { min-width: 0; overflow-wrap: anywhere; }
.info-row strong { flex: none; display: inline-block; min-width: 66px; color: var(--ink-3); font-weight: 600; margin-right: 6px; }
.intro { margin: 10px 0 0; font-size: 13px; line-height: 1.7; color: var(--ink-2); }

.section { margin-top: 28px; }
.section h2 { font-size: 18px; font-weight: 700; margin: 0 0 12px; }
.section h2 span { font-size: 13px; color: var(--ink-3); font-weight: 500; margin-left: 4px; }
.empty-guides { padding: 24px; border: 1px dashed var(--line-2); border-radius: 12px; font-size: 13px; color: var(--ink-3); }
.empty-guides a { color: var(--brand); }
.guide-list { display: flex; flex-direction: column; gap: 10px; }
.guide-row { display: flex; align-items: center; gap: 12px; padding: 9px; border: 1px solid var(--line); border-radius: 12px; text-decoration: none; color: inherit; background: #fff; }
.gr-cover { width: 56px; height: 56px; border-radius: 8px; overflow: hidden; flex: none; }
.gr-cover img { width: 100%; height: 100%; object-fit: cover; }
.gr-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.gr-body strong { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gr-body small { font-size: 11.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.side-col { display: flex; flex-direction: column; gap: 14px; }
.action-card { border: 1px solid var(--line); border-radius: 14px; padding: 14px; background: #fff; }
.action-hint { margin: 0 0 10px; font-size: 12px; color: var(--ink-3); }
.act-btn { width: 100%; display: flex; align-items: center; justify-content: center; gap: 7px; height: 40px; border-radius: 10px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--ink-2); font-size: 13.5px; font-weight: 600; cursor: pointer; margin-bottom: 8px; }
.act-btn:last-child { margin-bottom: 0; }
.act-btn.on { background: var(--brand-soft); border-color: var(--brand); color: var(--brand); }
.act-btn.primary { background: var(--brand); border-color: var(--brand); color: #fff; }
.act-btn.primary.on { background: #e8f7ef; border-color: #16a34a; color: #16a34a; }
.mini-map { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background: #fff; height: 220px; }
.mini-map :deep(.atmap) { height: 180px; }
.map-caption { margin: 0; padding: 8px 10px; font-size: 11.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.toast { position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%); padding: 10px 18px; border-radius: 999px; background: rgba(20, 20, 24, 0.9); color: #fff; font-size: 13px; z-index: 100; }
.toast-enter-active, .toast-leave-active { transition: opacity 0.2s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; }

@media (max-width: 860px) {
  .detail-page { padding-bottom: 92px; }
  .detail-grid { grid-template-columns: minmax(0, 1fr); }
  .action-card {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
    border: 0;
    border-top: 1px solid var(--line);
    border-radius: 0;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(10px);
  }
  .action-hint { display: none; }
  .act-btn { margin: 0; flex: 1; }
  .title { font-size: 23px; }
  .gallery { height: 260px; }
}

/* 本页容器已有 12px 内边距，去掉评论组件为攻略页预留的额外左右外边距，保持对齐 */
@media (max-width: 640px) {
  .main-col :deep(.comments) {
    margin-left: 0;
    margin-right: 0;
  }
}
</style>
