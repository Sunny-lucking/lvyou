<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { Guide, GuideSummary, RouteResult, TravelMode } from '@/types';
import { MODE_META, compactNumber, formatDistance, formatDuration, relativeTime } from '@/lib/mode';
import { renderMarkdown } from '@/lib/markdown';
import { isFavorited, requireLogin, setFavorites, auth } from '@/stores/auth';
import RouteMap from '@/components/RouteMap.vue';
import LegTimeline from '@/components/LegTimeline.vue';
import ImageGallery from '@/components/ImageGallery.vue';
import CoverArt from '@/components/CoverArt.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import AppIcon from '@/components/AppIcon.vue';

const pageRoute = useRoute();
const router = useRouter();

const guide = ref<Guide | null>(null);
const related = ref<GuideSummary[]>([]);
const route = ref<RouteResult | null>(null);
const loading = ref(true);
const routeLoading = ref(false);
const error = ref('');
const liked = ref(false);
const collected = ref(false);
const toast = ref('');
const followBusy = ref(false);

const followingAuthor = computed(() => {
  const authorId = guide.value?.author?.id;
  if (!authorId || !auth.user) return false;
  return (auth.user.following || []).includes(authorId);
});

const canFollowAuthor = computed(() => {
  const authorId = guide.value?.author?.id;
  if (!authorId) return false;
  return authorId !== auth.user?.id;
});

async function toggleFollowAuthor() {
  const authorId = guide.value?.author?.id;
  if (!authorId) return;
  if (!requireLogin(router, pageRoute.fullPath)) return;
  if (followBusy.value) return;

  followBusy.value = true;
  try {
    const next = !followingAuthor.value;
    const res = await api.followUser(authorId, next);
    if (auth.user) {
      const list = new Set(auth.user.following || []);
      if (res.isFollowing) list.add(authorId);
      else list.delete(authorId);
      auth.user.following = [...list];
    }
    showToast(res.isFollowing ? '已关注' : '已取消关注');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    followBusy.value = false;
  }
}

const stops = computed(() => guide.value?.route?.stops || []);

/** 每一段的交通方式；老数据只有统一 mode 时，展开成每段都一样 */
const guideModes = computed<TravelMode[]>(() => {
  const list = guide.value?.route?.stops || [];
  const count = Math.max(0, list.length - 1);
  const modes = guide.value?.route?.modes;
  const fallback = (guide.value?.route?.mode || 'walking') as TravelMode;
  return Array.from({ length: count }, (_, i) => {
    const m = modes?.[i] as TravelMode | undefined;
    return m && MODE_META[m] ? m : fallback;
  });
});

const isMock = computed(() => route.value?.source === 'mock');

/** 图集：优先多图，其次单封面，都没有就画一张插画 */
const galleryImages = computed(() => {
  const g = guide.value;
  if (!g) return [];
  if (g.images?.length) return g.images;
  return g.cover ? [g.cover] : [];
});

function showToast(msg: string) {
  toast.value = msg;
  window.setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 1800);
}

async function loadRoute() {
  if (!guide.value || stops.value.length < 2) return;
  routeLoading.value = true;
  try {
    route.value = await api.route({
      modes: guideModes.value,
      stops: stops.value,
      city: guide.value.city,
    });
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    routeLoading.value = false;
  }
}

async function loadRelated(g: Guide) {
  try {
    const res = await api.guides({ tag: g.tags?.[0] });
    let list = res.items.filter((x) => x.id !== g.id);
    if (list.length < 3) {
      const byCity = await api.guides({ city: g.city });
      const seen = new Set(list.map((x) => x.id));
      list = list.concat(byCity.items.filter((x) => x.id !== g.id && !seen.has(x.id)));
    }
    related.value = list.slice(0, 3);
  } catch {
    related.value = [];
  }
}

async function load(id: string) {
  loading.value = true;
  error.value = '';
  route.value = null;
  try {
    const g = await api.guide(id);
    guide.value = g;
    collected.value = isFavorited(g.id);
    document.title = `${g.title} · 培歌行`;
    // 正文先渲染，路线在后台算（真实路线要多次请求，别让用户干等）
    loading.value = false;
    window.scrollTo({ top: 0 });
    await Promise.all([loadRoute(), loadRelated(g)]);
  } catch (err) {
    error.value = (err as Error).message;
    loading.value = false;
  }
}

async function toggleLike() {
  if (!guide.value) return;
  liked.value = !liked.value;
  try {
    const res = await api.like(guide.value.id, liked.value);
    guide.value.stats = { ...guide.value.stats, likes: res.stats.likes };
    showToast(liked.value ? '已点赞' : '已取消点赞');
  } catch {
    liked.value = !liked.value;
    showToast('操作失败，请稍后再试');
  }
}

async function toggleCollect() {
  if (!guide.value) return;
  // 未登录先跳登录页，登录后回到当前攻略
  if (!requireLogin(router, pageRoute.fullPath)) return;
  try {
    const res = await api.favorite(guide.value.id, !collected.value);
    setFavorites(res.favorites);
    collected.value = isFavorited(guide.value.id);
    showToast(collected.value ? '已收藏到「我的」' : '已取消收藏');
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function share() {
  const url = window.location.href;
  try {
    if (navigator.share) await navigator.share({ title: guide.value?.title, url });
    else {
      await navigator.clipboard.writeText(url);
      showToast('链接已复制');
    }
  } catch {
    showToast('复制失败');
  }
}

function scrollToRoute() {
  document.getElementById('route-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

onMounted(() => load(String(pageRoute.params.id)));
watch(
  () => pageRoute.params.id,
  (id) => {
    if (id) load(String(id));
  },
);
</script>

<template>
  <div class="page detail">
    <div class="container narrow">
      <button class="back" type="button" @click="router.back()">
        <AppIcon name="back" :size="16" />
        返回
      </button>

      <div v-if="loading" class="loading">
        <div class="skeleton" style="height: 22px; width: 42%; border-radius: 8px" />
        <div class="skeleton" style="height: 34px; width: 82%; margin-top: 14px; border-radius: 8px" />
        <div class="skeleton" style="height: 300px; margin-top: 22px" />
      </div>

      <div v-else-if="error" class="state">
        <h3>{{ error }}</h3>
        <RouterLink to="/" class="btn btn-primary btn-sm">回到首页</RouterLink>
      </div>

      <article v-else-if="guide" class="article">
        <header class="head">
          <div class="meta-line">
            <span class="city">{{ guide.city }}</span>
            <span class="dot">·</span>
            <span>{{ relativeTime(guide.createdAt) }}</span>
            <span class="dot">·</span>
            <span>{{ compactNumber(guide.stats.views) }} 次浏览</span>
          </div>
          <h1>{{ guide.title }}</h1>
          <p v-if="guide.excerpt" class="excerpt">{{ guide.excerpt }}</p>

          <div class="author-row">
            <RouterLink
              v-if="guide.author?.id"
              :to="`/user/${guide.author.id}`"
              class="author-link"
            >
              <UserAvatar
                :name="guide.author?.name"
                :color="guide.author?.avatarColor || '#ff2b4e'"
                :src="guide.author?.avatar"
                :size="38"
              />
              <div class="author-info">
                <strong>{{ guide.author?.name }}</strong>
                <small>{{ guide.author?.bio || '旅行记录者' }}</small>
              </div>
            </RouterLink>
            <span class="spacer" />
            <button
              v-if="canFollowAuthor"
              class="btn btn-sm follow"
              :class="{ 'btn-outline': !followingAuthor }"
              type="button"
              :disabled="followBusy"
              @click="toggleFollowAuthor"
            >
              {{ followingAuthor ? '已关注' : '关注' }}
            </button>
          </div>
        </header>

        <div class="hero-cover">
          <ImageGallery v-if="galleryImages.length" :images="galleryImages" :alt="guide.title" />
          <CoverArt v-else :seed="guide.id" :scene="guide.scene" :ratio="0.62" :label="guide.city" />
        </div>

        <div class="tags-row">
          <span v-for="t in guide.tags" :key="t" class="chip mini">#{{ t }}</span>
        </div>

        <!-- ============ 路线卡片 ============ -->
        <section v-if="guide.route && stops.length >= 2" id="route-card" class="route-card">
          <div class="rc-head">
            <h2>
              <span class="rc-ico"><AppIcon name="route" :size="16" /></span>
              路线与通行时间
            </h2>
            <span class="badge" :class="isMock ? 'badge-demo' : 'badge-ok'">
              {{ isMock ? '演示路线' : '高德实时路线' }}
            </span>
          </div>

          <div class="map-shell">
            <RouteMap
              :route="route"
              :stops="stops"
              :mode="route?.mode || 'walking'"
              :height="400"
              :loading="routeLoading && !route"
            />
          </div>

          <div class="summary">
            <div class="s-item">
              <span class="s-k">总距离</span>
              <span class="s-v">{{ formatDistance(route?.distance) }}</span>
            </div>
            <div class="s-item">
              <span class="s-k">预计用时</span>
              <span class="s-v brand">{{ formatDuration(route?.duration) }}</span>
            </div>
            <div class="s-item">
              <span class="s-k">途经点</span>
              <span class="s-v">{{ stops.length }} 个</span>
            </div>
            <div class="s-item">
              <span class="s-k">交通方式</span>
              <span class="s-v">{{ route?.modeLabel || '计算中' }}</span>
            </div>
          </div>

          <div class="stops">
            <div v-for="(s, i) in stops" :key="i" class="stop">
              <span class="idx" :class="{ first: i === 0, last: i === stops.length - 1 }">
                {{ i === 0 ? '起' : i === stops.length - 1 ? '终' : i }}
              </span>
              <div class="stop-body">
                <strong>{{ s.name }}</strong>
                <small v-if="s.note">{{ s.note }}</small>
              </div>
            </div>
          </div>

          <div class="legs-wrap">
            <div class="legs-head">
              <h3>怎么走 · 共 {{ route?.legs?.length || 0 }} 段</h3>
              <span class="legs-hint">
                <AppIcon name="route" :size="12" />
                每段的交通工具已标在地图上
              </span>
            </div>
            <LegTimeline v-if="route" :legs="route.legs" />
            <p v-else class="muted tiny">正在规划每一段的路线…</p>
          </div>
        </section>

        <!-- ============ 正文 ============ -->
        <div class="content md" v-html="renderMarkdown(guide.content)" />

        <div class="actions">
          <button class="act" :class="{ on: liked }" type="button" @click="toggleLike">
            <AppIcon name="heart" :size="18" />
            {{ liked ? '已赞' : '点赞' }} {{ compactNumber(guide.stats.likes) }}
          </button>
          <button class="act" :class="{ on: collected }" type="button" @click="toggleCollect">
            <AppIcon name="bookmark" :size="18" />
            {{ collected ? '已收藏' : '收藏' }} {{ compactNumber(guide.stats.collects) }}
          </button>
          <button class="act" type="button" @click="share">
            <AppIcon name="share" :size="18" />
            分享
          </button>
        </div>

        <div v-if="related.length" class="related">
          <h3>相关攻略</h3>
          <div class="related-grid">
            <RouterLink v-for="r in related" :key="r.id" :to="`/guide/${r.id}`" class="mini-card">
              <div class="mini-cover">
                <img v-if="r.cover" :src="r.cover" :alt="r.title" />
                <CoverArt v-else :seed="r.id" :scene="r.scene" :ratio="0.7" />
              </div>
              <p>{{ r.title }}</p>
              <small>{{ r.city }} · {{ compactNumber(r.stats.likes) }} 赞</small>
            </RouterLink>
          </div>
        </div>
      </article>

      <Transition name="toast">
        <div v-if="toast" class="toast">{{ toast }}</div>
      </Transition>

      <!-- 手机端底部操作条 -->
      <div v-if="guide" class="mobile-actions">
        <button class="ma-btn" :class="{ on: liked }" type="button" @click="toggleLike">
          <AppIcon name="heart" :size="20" />
          <span>{{ liked ? '已赞' : '点赞' }}</span>
        </button>
        <button class="ma-btn" :class="{ on: collected }" type="button" @click="toggleCollect">
          <AppIcon name="bookmark" :size="20" />
          <span>{{ collected ? '已收藏' : '收藏' }}</span>
        </button>
        <button v-if="guide.route && stops.length >= 2" class="ma-btn" type="button" @click="scrollToRoute">
          <AppIcon name="route" :size="20" />
          <span>看路线</span>
        </button>
        <button class="ma-primary" type="button" @click="share">分享</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.narrow {
  max-width: 860px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 18px 0 10px;
  font-size: 13.5px;
  color: var(--ink-3);
  transition: color 0.15s ease;
}

.back:hover {
  color: var(--ink);
}

.loading {
  padding: 6px 0 60px;
}

.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 90px 0;
}

.head {
  padding: 6px 0 0;
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--muted);
}

.city {
  color: var(--brand);
  font-weight: 600;
}

.dot {
  opacity: 0.5;
}

h1 {
  margin: 12px 0 0;
  font-size: 30px;
  line-height: 1.32;
  font-weight: 800;
  letter-spacing: -0.025em;
}

.excerpt {
  margin-top: 12px;
  font-size: 14.5px;
  color: var(--ink-3);
  line-height: 1.7;
}

.author-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 18px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line);
}

.author-link {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.author-link:hover strong {
  color: var(--brand);
}

.avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  flex: none;
}

.author-info {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
  min-width: 0;
}

.author-info strong {
  font-size: 14px;
}

.author-info small {
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spacer {
  flex: 1;
}

.hero-cover {
  margin-top: 18px;
  border-radius: 18px;
  overflow: hidden;
  box-shadow: var(--shadow-2);
}

.hero-cover img {
  width: 100%;
  max-height: 520px;
  object-fit: cover;
}

.tags-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 16px;
}

.chip.mini {
  height: 27px;
  padding: 0 11px;
  font-size: 12.5px;
  color: var(--ink-3);
  background: var(--bg-3);
}

.chip.mini:hover {
  color: var(--brand);
  background: var(--brand-soft);
}

/* ---------------- 路线卡片 ---------------- */
.route-card {
  margin-top: 22px;
  border-radius: 18px;
  border: 1px solid var(--line);
  background: #fff;
  box-shadow: var(--shadow-1);
  overflow: hidden;
}

.rc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 14px;
}

.rc-head h2 {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 16.5px;
  font-weight: 700;
}

.rc-ico {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
}

.badge {
  font-size: 11.5px;
  padding: 3px 9px;
  border-radius: 999px;
  font-weight: 600;
}

.badge-ok {
  color: #0f7a45;
  background: #eafaf1;
}

.badge-demo {
  color: #97610a;
  background: #fff6e5;
}

.map-shell {
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  padding: 14px 16px 4px;
}

.s-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border-radius: 11px;
  background: var(--bg-2);
}

.s-k {
  font-size: 11.5px;
  color: var(--muted);
}

.s-v {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.s-v.brand {
  color: var(--brand);
}

.stops {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 12px 16px 0;
}

.stop {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  padding: 8px 12px 8px 8px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: #fff;
}

.idx {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bg-3);
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex: none;
}

.idx.first {
  background: #16a34a;
  color: #fff;
}

.idx.last {
  background: var(--brand);
  color: #fff;
}

.stop-body {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.stop-body strong {
  font-size: 12.5px;
}

.stop-body small {
  font-size: 11px;
  color: var(--muted);
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.legs-wrap {
  padding: 18px 18px 20px;
  border-top: 1px dashed var(--line-2);
  margin-top: 14px;
}

.legs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 16px;
}

.legs-head h3 {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink-2);
}

.legs-hint {
  display: none;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--muted);
}

@media (min-width: 560px) {
  .legs-hint {
    display: inline-flex;
  }
}

/* ---------------- 正文 ---------------- */
.content {
  margin-top: 26px;
}

.actions {
  display: flex;
  gap: 10px;
  margin-top: 30px;
  padding-top: 20px;
  border-top: 1px solid var(--line);
}

.act {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 44px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  font-size: 13.5px;
  color: var(--ink-2);
  transition: all 0.15s ease;
}

.act:hover {
  background: var(--bg-3);
}

.act.on {
  background: var(--brand-soft);
  border-color: #ffd0d9;
  color: var(--brand);
  font-weight: 600;
}

/* ---------------- 相关攻略 ---------------- */
.related {
  margin-top: 40px;
}

.related h3 {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 14px;
}

.related-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.mini-card {
  display: block;
  border-radius: 13px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: #fff;
  transition: transform 0.18s ease, box-shadow 0.18s ease;
}

.mini-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-2);
}

.mini-cover img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
}

.mini-card p {
  padding: 9px 11px 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.mini-card small {
  display: block;
  padding: 6px 11px 11px;
  font-size: 11.5px;
  color: var(--muted);
}

.toast {
  position: fixed;
  left: 50%;
  bottom: 42px;
  transform: translateX(-50%);
  padding: 10px 18px;
  border-radius: 999px;
  background: rgba(24, 24, 28, 0.9);
  color: #fff;
  font-size: 13px;
  box-shadow: var(--shadow-3);
  z-index: 90;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

/* 底部操作条只在手机出现 */
.mobile-actions {
  display: none;
}

@media (max-width: 640px) {
  .narrow {
    padding: 0;
  }

  .back {
    margin: 8px 0 4px;
    padding: 0 12px;
  }

  .head {
    padding: 4px 12px 0;
  }

  h1 {
    font-size: 21px;
    line-height: 1.38;
    margin-top: 8px;
  }

  .excerpt {
    font-size: 13.5px;
    margin-top: 8px;
  }

  .author-row {
    margin-top: 14px;
    padding-bottom: 14px;
  }

  .hero-cover {
    margin: 12px 0 0;
    border-radius: 0;
    box-shadow: none;
  }

  .tags-row {
    padding: 0 12px;
    margin-top: 12px;
  }

  .route-card {
    margin: 14px 0 0;
    border-radius: 0;
    border-left: none;
    border-right: none;
    box-shadow: none;
  }

  .rc-head {
    padding: 14px 12px 12px;
  }

  .summary {
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    padding: 12px 12px 2px;
  }

  .stops {
    padding: 10px 12px 0;
  }

  .legs-wrap {
    padding: 16px 12px 18px;
  }

  .content {
    padding: 0 12px;
    margin-top: 22px;
  }

  .actions {
    display: none;
  }

  .related {
    padding: 0 12px;
    margin-top: 28px;
  }

  .related-grid {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding-bottom: 4px;
    scrollbar-width: none;
  }

  .related-grid::-webkit-scrollbar {
    display: none;
  }

  .mini-card {
    flex: 0 0 138px;
  }

  .toast {
    bottom: 88px;
  }

  .page.detail {
    padding-bottom: 92px;
  }

  .mobile-actions {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 80;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
    background: rgba(255, 255, 255, 0.96);
    border-top: 1px solid var(--line);
    backdrop-filter: saturate(180%) blur(12px);
  }

  .ma-btn {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 4px 0;
    color: var(--ink-2);
    font-size: 11px;
  }

  .ma-btn.on {
    color: var(--brand);
  }

  .ma-primary {
    flex: none;
    height: 40px;
    padding: 0 22px;
    border-radius: 999px;
    background: var(--brand);
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    box-shadow: 0 4px 14px rgba(255, 43, 78, 0.24);
  }
}
</style>
