<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { GuideSummary, UserCard, UserProfile } from '@/types';
import { compactNumber, relativeTime } from '@/lib/mode';
import { requireLogin } from '@/stores/auth';
import UserAvatar from '@/components/UserAvatar.vue';
import CoverArt from '@/components/CoverArt.vue';
import AppIcon from '@/components/AppIcon.vue';

const route = useRoute();
const router = useRouter();

const profile = ref<UserProfile | null>(null);
const guides = ref<GuideSummary[]>([]);
const users = ref<UserCard[]>([]);
const tab = ref<'guides' | 'followers' | 'following'>('guides');
const loading = ref(true);
const error = ref('');
const followBusy = ref(false);
const dmBusy = ref(false);
const toast = ref('');

const isMe = computed(() => Boolean(profile.value?.isMe));

function showToast(msg: string) {
  toast.value = msg;
  window.setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 1600);
}

async function load() {
  const id = String(route.params.id);
  loading.value = true;
  error.value = '';
  tab.value = 'guides';
  users.value = [];
  try {
    const { user } = await api.userProfile(id);
    profile.value = user;
    document.title = `${user.name} · 培歌行`;
    const res = await api.guides({ author: id, sort: 'new' });
    guides.value = res.items;

    const wanted = String(route.query.tab || '');
    if (wanted === 'followers' || wanted === 'following') await openTab(wanted);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
}

async function openTab(next: 'guides' | 'followers' | 'following') {
  tab.value = next;
  if (next === 'guides') return;
  try {
    const res =
      next === 'followers'
        ? await api.followers(String(route.params.id))
        : await api.following(String(route.params.id));
    users.value = res.items;
  } catch {
    users.value = [];
  }
}

async function toggleFollow() {
  if (!profile.value) return;
  if (!requireLogin(router, route.fullPath)) return;
  if (followBusy.value) return;

  followBusy.value = true;
  try {
    const res = await api.followUser(profile.value.id, !profile.value.isFollowing);
    profile.value.isFollowing = res.isFollowing;
    profile.value.stats.followers = res.followers;
    showToast(res.isFollowing ? '已关注' : '已取消关注');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    followBusy.value = false;
  }
}

async function openDm() {
  if (!profile.value) return;
  if (!requireLogin(router, route.fullPath)) return;
  if (dmBusy.value) return;

  dmBusy.value = true;
  try {
    const res = await api.startConversation(profile.value.id);
    router.push(`/messages/${res.id}`);
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    dmBusy.value = false;
  }
}

async function toggleInList(u: UserCard) {  if (!requireLogin(router, route.fullPath)) return;
  try {
    const res = await api.followUser(u.id, !u.isFollowing);
    u.isFollowing = res.isFollowing;
    if (profile.value && u.id === profile.value.id) {
      profile.value.isFollowing = res.isFollowing;
      profile.value.stats.followers = res.followers;
    }
  } catch (err) {
    showToast((err as Error).message);
  }
}

onMounted(load);
watch(
  () => route.params.id,
  (id) => {
    if (id) load();
  },
);
</script>

<template>
  <div class="page user-page">
    <div class="container narrow">
      <button class="back" type="button" @click="router.back()">
        <AppIcon name="back" :size="16" />
        返回
      </button>

      <div v-if="loading" class="skeleton" style="height: 180px; border-radius: 16px" />

      <div v-else-if="error || !profile" class="state">
        <h3>{{ error || '用户不存在' }}</h3>
        <RouterLink to="/" class="btn btn-primary btn-sm">回到首页</RouterLink>
      </div>

      <template v-else>
        <header class="profile-head">
          <div class="head-top">
            <UserAvatar
              :name="profile.name"
              :color="profile.avatarColor"
              :src="profile.avatar"
              :size="76"
            />
            <div class="who">
              <h1>{{ profile.name }}</h1>
              <p>{{ profile.bio || '这个人很神秘，什么都没写' }}</p>
              <p v-if="profile.email" class="email">{{ profile.email }}</p>
            </div>
          </div>
          <div v-if="!isMe" class="head-btns">
            <button class="dm-btn" type="button" :disabled="dmBusy" @click="openDm">
              <AppIcon name="chat" :size="15" />
              私信
            </button>
            <button
              class="follow"
              :class="{ on: profile.isFollowing }"
              type="button"
              :disabled="followBusy"
              @click="toggleFollow"
            >
              <AppIcon :name="profile.isFollowing ? 'check' : 'plus'" :size="15" />
              {{ profile.isFollowing ? '已关注' : '关注' }}
            </button>
          </div>
          <RouterLink v-else to="/me" class="edit-btn">编辑资料</RouterLink>
        </header>

        <div class="stats">
          <button class="stat" type="button" @click="openTab('guides')">
            <b>{{ profile.stats.guides }}</b>
            <span>攻略</span>
          </button>
          <div class="stat">
            <b>{{ compactNumber(profile.stats.likes) }}</b>
            <span>获赞</span>
          </div>
          <button class="stat" type="button" @click="openTab('followers')">
            <b>{{ compactNumber(profile.stats.followers) }}</b>
            <span>粉丝</span>
          </button>
          <button class="stat" type="button" @click="openTab('following')">
            <b>{{ compactNumber(profile.stats.following) }}</b>
            <span>关注</span>
          </button>
        </div>

        <div class="tabs">
          <button class="tab" :class="{ on: tab === 'guides' }" type="button" @click="openTab('guides')">
            攻略
          </button>
          <button
            class="tab"
            :class="{ on: tab === 'followers' }"
            type="button"
            @click="openTab('followers')"
          >
            粉丝
          </button>
          <button
            class="tab"
            :class="{ on: tab === 'following' }"
            type="button"
            @click="openTab('following')"
          >
            关注
          </button>
        </div>

        <!-- 攻略列表 -->
        <div v-if="tab === 'guides'">
          <div v-if="!guides.length" class="empty">
            <p class="emoji">🗺️</p>
            <h3>还没有发布攻略</h3>
          </div>
          <div v-else class="rows">
            <RouterLink v-for="g in guides" :key="g.id" :to="`/guide/${g.id}`" class="row">
              <span class="thumb">
                <img v-if="g.cover" :src="g.cover" :alt="g.title" loading="lazy" />
                <CoverArt v-else :seed="g.id" :scene="g.scene" :ratio="1" />
              </span>
              <span class="row-body">
                <span class="row-title">{{ g.title }}</span>
                <span class="row-meta">
                  {{ g.city }} · {{ relativeTime(g.createdAt) }} · {{ compactNumber(g.stats.likes) }} 赞
                </span>
              </span>
            </RouterLink>
          </div>
        </div>

        <!-- 粉丝 / 关注 -->
        <div v-else>
          <div v-if="!users.length" class="empty">
            <p class="emoji">{{ tab === 'followers' ? '👀' : '🧭' }}</p>
            <h3>{{ tab === 'followers' ? '还没有粉丝' : '还没有关注任何人' }}</h3>
          </div>
          <div v-else class="rows">
            <div v-for="u in users" :key="u.id" class="row user-row">
              <RouterLink :to="`/user/${u.id}`" class="user-link">
                <UserAvatar :name="u.name" :color="u.avatarColor" :src="u.avatar" :size="44" />
                <span class="row-body">
                  <span class="row-title">{{ u.name }}</span>
                  <span class="row-meta">{{ u.bio || '旅行记录者' }}</span>
                </span>
              </RouterLink>
              <button
                v-if="!u.isMe"
                class="mini-follow"
                :class="{ on: u.isFollowing }"
                type="button"
                @click="toggleInList(u)"
              >
                {{ u.isFollowing ? '已关注' : '关注' }}
              </button>
            </div>
          </div>
        </div>
      </template>

      <Transition name="toast">
        <div v-if="toast" class="toast">{{ toast }}</div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.narrow {
  max-width: 720px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 16px 0 10px;
  font-size: 13.5px;
  color: var(--ink-3);
}

.back:hover {
  color: var(--ink);
}

.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 70px 0;
}

.profile-head {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 6px 0 18px;
}

.head-top {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}

.who {
  flex: 1;
  min-width: 0;
}

.who h1 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.who p {
  margin-top: 5px;
  font-size: 12.5px;
  color: var(--muted);
  line-height: 1.5;
}

.who .email {
  margin-top: 2px;
  font-size: 11.5px;
  opacity: 0.8;
  overflow-wrap: anywhere;
}

.head-btns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  width: 100%;
}

.dm-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 40px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-2);
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}

.dm-btn:active {
  background: var(--bg-2);
}

.follow {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 40px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--brand);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(255, 43, 78, 0.24);
  white-space: nowrap;
}

.follow.on {
  background: var(--bg-3);
  color: var(--ink-2);
  box-shadow: none;
}

.edit-btn {
  width: 100%;
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  display: grid;
  place-items: center;
  font-size: 14px;
  color: var(--ink-2);
}

.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 12px 6px;
  border-radius: 14px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 0;
  border-radius: 10px;
  line-height: 1.4;
}

.stat:active {
  background: #fff;
}

.stat b {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.stat span {
  font-size: 11.5px;
  color: var(--muted);
}

.tabs {
  display: flex;
  gap: 20px;
  margin: 20px 0 6px;
  border-bottom: 1px solid var(--line);
}

.tab {
  position: relative;
  padding: 0 2px 10px;
  font-size: 14.5px;
  color: var(--ink-3);
  font-weight: 500;
}

.tab.on {
  color: var(--ink);
  font-weight: 700;
}

.tab.on::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -1px;
  transform: translateX(-50%);
  width: 22px;
  height: 3px;
  border-radius: 2px;
  background: var(--brand);
}

.rows {
  display: flex;
  flex-direction: column;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 2px;
  border-bottom: 1px solid var(--line);
}

.row:active {
  background: var(--bg-2);
}

.user-row {
  gap: 8px;
}

.user-link {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.thumb {
  width: 68px;
  height: 68px;
  border-radius: 10px;
  overflow: hidden;
  flex: none;
  background: var(--bg-3);
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.row-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.row-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.row-meta {
  font-size: 11.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-follow {
  flex: none;
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--brand);
  color: var(--brand);
  font-size: 12.5px;
  font-weight: 600;
}

.mini-follow.on {
  border-color: var(--line-2);
  color: var(--ink-3);
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 50px 0 40px;
}

.emoji {
  font-size: 32px;
}

.empty h3 {
  font-size: 15px;
  font-weight: 600;
}

.toast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--tab-h) + 24px);
  transform: translateX(-50%);
  padding: 9px 16px;
  border-radius: 999px;
  background: rgba(24, 24, 28, 0.9);
  color: #fff;
  font-size: 12.5px;
  z-index: 90;
}

@media (min-width: 641px) {
  .toast {
    bottom: 40px;
  }
}
</style>
