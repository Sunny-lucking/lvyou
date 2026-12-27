<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import type { GuideSummary, UserProfile, ViewedGuide } from '@/types';
import { compactNumber, relativeTime } from '@/lib/mode';
import { makeAvatar } from '@/lib/image';
import { auth, logout } from '@/stores/auth';
import CoverArt from '@/components/CoverArt.vue';
import AppIcon from '@/components/AppIcon.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import FootprintCard from '@/components/FootprintCard.vue';
import UserAvatar from '@/components/UserAvatar.vue';

const router = useRouter();

const loading = ref(true);
const allGuides = ref<GuideSummary[]>([]);
const tab = ref<'mine' | 'fav' | 'history'>('mine');
const toast = ref('');
const confirmLogout = ref(false);
const confirmDelete = ref<GuideSummary | null>(null);
const busy = ref(false);
const myProfile = ref<UserProfile | null>(null);
const viewed = ref<ViewedGuide[]>([]);
const historyLoading = ref(false);
const confirmClearHistory = ref(false);

/* 编辑资料 */
const editing = ref(false);
const draftName = ref('');
const draftBio = ref('');
const draftAvatar = ref<string | null>(null);
const savingProfile = ref(false);
const uploadingAvatar = ref(false);
const profileError = ref('');
const avatarInput = ref<HTMLInputElement | null>(null);

/* 绑定 / 更换邮箱（手机号注册的账号可在这里绑定邮箱） */
const bindOpen = ref(false);
const bindEmail = ref('');
const bindCode = ref('');
const bindSending = ref(false);
const bindSubmitting = ref(false);
const bindError = ref('');
const bindDevCode = ref('');
const bindSentTo = ref('');
const bindCountdown = ref(0);
let bindTimer: number | undefined;

const bindEmailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(bindEmail.value.trim()));

function openBindEmail() {
  bindEmail.value = '';
  bindCode.value = '';
  bindError.value = '';
  bindDevCode.value = '';
  bindSentTo.value = '';
  bindCountdown.value = 0;
  window.clearInterval(bindTimer);
  bindOpen.value = true;
}

function onBindCodeInput() {
  const cleaned = bindCode.value.replace(/\D/g, '').slice(0, 6);
  if (cleaned !== bindCode.value) bindCode.value = cleaned;
}

async function sendBindCode() {
  if (!bindEmailValid.value || bindSending.value || bindCountdown.value > 0) return;
  bindError.value = '';
  bindSending.value = true;
  try {
    const res = await api.authBindEmailCode(bindEmail.value.trim());
    bindDevCode.value = res.devCode || '';
    bindSentTo.value = res.sent ? bindEmail.value.trim() : '';
    bindCode.value = '';
    bindCountdown.value = 60;
    bindTimer = window.setInterval(() => {
      bindCountdown.value -= 1;
      if (bindCountdown.value <= 0) window.clearInterval(bindTimer);
    }, 1000);
  } catch (err) {
    bindError.value = (err as Error).message;
  } finally {
    bindSending.value = false;
  }
}

async function submitBindEmail() {
  if (!bindEmailValid.value || bindCode.value.trim().length < 4 || bindSubmitting.value) return;
  bindError.value = '';
  bindSubmitting.value = true;
  try {
    const res = await api.authBindEmail(bindEmail.value.trim(), bindCode.value.trim());
    auth.user = res.user;
    bindOpen.value = false;
    window.clearInterval(bindTimer);
    if (res.merged) {
      showToast('已绑定邮箱并同步原账号数据');
      // 账号 id 已切换为原邮箱账号，整页刷新让各页面/会话状态一次同步干净
      window.setTimeout(() => window.location.reload(), 700);
      return;
    }
    showToast('邮箱已绑定');
    load();
  } catch (err) {
    bindError.value = (err as Error).message;
  } finally {
    bindSubmitting.value = false;
  }
}

function openEdit() {
  draftName.value = user.value?.name || '';
  draftBio.value = user.value?.bio || '';
  draftAvatar.value = user.value?.avatar || null;
  profileError.value = '';
  bindOpen.value = false;
  bindError.value = '';
  editing.value = true;
}

function closeEdit() {
  if (savingProfile.value) return;
  editing.value = false;
}

async function onAvatarPick(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  profileError.value = '';
  uploadingAvatar.value = true;
  try {
    const small = await makeAvatar(file);
    const res = await api.upload(small);
    draftAvatar.value = res.url;
  } catch (err) {
    profileError.value = (err as Error).message;
  } finally {
    uploadingAvatar.value = false;
  }
}

async function saveProfile() {
  const name = draftName.value.trim();
  if (!name) {
    profileError.value = '昵称不能为空';
    return;
  }
  profileError.value = '';
  savingProfile.value = true;
  try {
    const res = await api.updateProfile({
      name,
      bio: draftBio.value.trim(),
      avatar: draftAvatar.value,
    });
    if (auth.user) Object.assign(auth.user, res.user);
    editing.value = false;
    showToast('资料已更新');
    load();
  } catch (err) {
    profileError.value = (err as Error).message;
  } finally {
    savingProfile.value = false;
  }
}

const user = computed(() => auth.user);
const myGuides = computed(() =>
  allGuides.value.filter((g) => g.author?.id === user.value?.id),
);

const favorites = computed(() => {
  const ids = user.value?.favorites || [];
  return ids
    .map((id) => allGuides.value.find((g) => g.id === id))
    .filter((g): g is GuideSummary => Boolean(g));
});

const totalLikes = computed(() =>
  myGuides.value.reduce((sum, g) => sum + (g.stats?.likes || 0), 0),
);

const list = computed(() =>
  tab.value === 'mine' ? myGuides.value : tab.value === 'fav' ? favorites.value : viewed.value,
);

function showToast(msg: string) {
  toast.value = msg;
  window.setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 1600);
}

async function load() {
  loading.value = true;
  try {
    const res = await api.guides({ sort: 'new' });
    allGuides.value = res.items;
    if (user.value) {
      myProfile.value = (await api.userProfile(user.value.id)).user;
    }
  } catch {
    allGuides.value = [];
  }
  loading.value = false;
}

async function loadHistory() {
  historyLoading.value = true;
  try {
    viewed.value = (await api.viewHistory()).items;
  } catch {
    viewed.value = [];
  } finally {
    historyLoading.value = false;
  }
}

async function clearHistory() {
  busy.value = true;
  try {
    await api.clearViewHistory();
    viewed.value = [];
    showToast('浏览记录已清空');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
    confirmClearHistory.value = false;
  }
}

function switchTab(t: 'mine' | 'fav' | 'history') {
  tab.value = t;
  if (t === 'history') loadHistory();
}

async function removeMine(g: GuideSummary) {
  confirmDelete.value = g;
}

async function doRemove() {
  const g = confirmDelete.value;
  if (!g) return;
  busy.value = true;
  try {
    await api.removeGuide(g.id);
    allGuides.value = allGuides.value.filter((x) => x.id !== g.id);
    showToast('已删除');
  } catch (err) {
    showToast((err as Error).message);
  } finally {
    busy.value = false;
    confirmDelete.value = null;
  }
}

async function unfavorite(g: GuideSummary) {
  try {
    const res = await api.favorite(g.id, false);
    if (auth.user) auth.user.favorites = res.favorites;
    showToast('已取消收藏');
  } catch (err) {
    showToast((err as Error).message);
  }
}

async function doLogout() {
  busy.value = true;
  await logout();
  busy.value = false;
  confirmLogout.value = false;
  router.replace('/');
}

onMounted(() => {
  load();
  if (user.value) loadHistory();
});

onBeforeUnmount(() => {
  window.clearInterval(bindTimer);
});
</script>

<template>
  <div class="page me">
    <div class="container narrow">
      <header class="me-head">
        <RouterLink :to="user ? `/user/${user.id}` : '/login'" class="avatar-link">
          <UserAvatar
            :name="user?.name"
            :color="user?.avatarColor || '#ff2b4e'"
            :src="user?.avatar"
            :size="62"
          />
        </RouterLink>
        <div class="me-info">
          <h1>{{ user?.name || '未登录' }}</h1>
          <p>{{ user?.bio || user?.email || '请先登录' }}</p>
          <p v-if="user?.bio" class="email">{{ user?.email || user?.phone }}</p>
        </div>
        <div class="head-actions">
          <button class="ghost-btn" type="button" @click="openEdit">
            <AppIcon name="user" :size="14" />
            编辑
          </button>
          <button class="ghost-btn" type="button" @click="confirmLogout = true">
            <AppIcon name="back" :size="14" />
            退出
          </button>
        </div>
      </header>

      <div class="stats">
        <div class="stat">
          <b>{{ myGuides.length }}</b>
          <span>发布</span>
        </div>
        <div class="stat">
          <b>{{ compactNumber(totalLikes) }}</b>
          <span>获赞</span>
        </div>
        <RouterLink :to="user ? `/user/${user.id}?tab=followers` : '/login'" class="stat link">
          <b>{{ compactNumber(myProfile?.stats.followers ?? 0) }}</b>
          <span>粉丝</span>
        </RouterLink>
        <RouterLink :to="user ? `/user/${user.id}?tab=following` : '/login'" class="stat link">
          <b>{{ compactNumber(myProfile?.stats.following ?? 0) }}</b>
          <span>关注</span>
        </RouterLink>
      </div>

      <div class="tabs">
        <button class="tab" :class="{ on: tab === 'mine' }" type="button" @click="switchTab('mine')">
          我的攻略
        </button>
        <button class="tab" :class="{ on: tab === 'fav' }" type="button" @click="switchTab('fav')">
          收藏<span v-if="favorites.length" class="count">{{ favorites.length }}</span>
        </button>
        <button class="tab" :class="{ on: tab === 'history' }" type="button" @click="switchTab('history')">
          浏览记录<span v-if="viewed.length" class="count">{{ viewed.length }}</span>
        </button>
      </div>

      <div class="me-body">
        <FootprintCard />

        <div v-if="loading || (tab === 'history' && historyLoading)" class="skeletons">
          <div v-for="i in 3" :key="i" class="skeleton row-skeleton" />
        </div>

        <div v-else-if="!list.length" class="empty">
          <p class="emoji">{{ tab === 'mine' ? '📝' : tab === 'fav' ? '🔖' : '👀' }}</p>
          <h3>
            {{ tab === 'mine' ? '还没有发布过攻略' : tab === 'fav' ? '还没有收藏' : '还没有浏览记录' }}
          </h3>
          <p class="muted tiny">
            {{
              tab === 'mine'
                ? '把你走过的路写下来，别人照着就能走。'
                : tab === 'fav'
                  ? '在攻略详情页点「收藏」，就会出现在这里。'
                  : '看过的攻略会出现在这里，方便回头再找。'
            }}
          </p>
          <RouterLink v-if="tab === 'mine'" to="/publish" class="btn btn-primary btn-sm">
            <AppIcon name="plus" :size="14" /> 发布第一篇
          </RouterLink>
          <RouterLink v-else to="/" class="btn btn-primary btn-sm">去逛逛</RouterLink>
        </div>

        <div v-else>
          <div v-if="tab === 'history'" class="history-bar">
            <span>最近浏览 {{ viewed.length }} 篇攻略</span>
            <button class="clear-btn" type="button" @click="confirmClearHistory = true">
              <AppIcon name="trash" :size="13" /> 清空
            </button>
          </div>
          <div class="rows">
            <RouterLink v-for="g in list" :key="g.id" :to="`/guide/${g.id}`" class="row">
              <span class="thumb">
                <img v-if="g.cover" :src="g.cover" :alt="g.title" loading="lazy" />
                <CoverArt v-else :seed="g.id" :scene="g.scene" :ratio="1" />
              </span>

              <span class="row-body">
                <span class="row-title">{{ g.title }}</span>
                <span class="row-meta">
                  <template v-if="tab === 'history' && 'viewedAt' in g">
                    {{ g.city }} · {{ relativeTime(g.viewedAt) }}浏览 ·
                    {{ compactNumber(g.stats.likes) }} 赞
                  </template>
                  <template v-else>
                    {{ g.city }} · {{ relativeTime(g.createdAt) }} ·
                    {{ compactNumber(g.stats.likes) }} 赞
                  </template>
                </span>
              </span>

              <button
                v-if="tab === 'mine'"
                class="row-action"
                type="button"
                aria-label="删除"
                @click.prevent="removeMine(g)"
              >
                <AppIcon name="trash" :size="16" />
              </button>
              <button
                v-else-if="tab === 'fav'"
                class="row-action"
                type="button"
                aria-label="取消收藏"
                @click.prevent="unfavorite(g)"
              >
                <AppIcon name="bookmark" :size="16" />
              </button>
              <AppIcon v-else class="row-arrow" name="arrow" :size="15" />
            </RouterLink>
          </div>
        </div>

        <footer class="copyright">© 2026 培歌行 · 行天下. All rights reserved.</footer>
      </div>

      <Transition name="toast">
        <div v-if="toast" class="toast">{{ toast }}</div>
      </Transition>

      <!-- 编辑资料 -->
      <Transition name="sheet">
        <div v-if="editing" class="mask" @click.self="closeEdit">
          <div class="edit-sheet">
            <p class="sheet-title">编辑资料</p>

            <div class="avatar-row">
              <button
                class="avatar-pick"
                type="button"
                :disabled="uploadingAvatar"
                @click="avatarInput?.click()"
              >
                <UserAvatar
                  :name="draftName"
                  :color="user?.avatarColor || '#ff2b4e'"
                  :src="draftAvatar"
                  :size="76"
                />
                <span class="avatar-badge">
                  <AppIcon name="camera" :size="13" />
                </span>
              </button>
              <div class="avatar-hint">
                <strong>{{ uploadingAvatar ? '上传中…' : '头像' }}</strong>
                <span>点左侧换一张，会自动裁成正方形</span>
                <button v-if="draftAvatar" class="link" type="button" @click="draftAvatar = null">
                  恢复默认
                </button>
              </div>
              <input ref="avatarInput" type="file" accept="image/*" hidden @change="onAvatarPick" />
            </div>

            <label class="field">
              <span>昵称</span>
              <input v-model="draftName" type="text" maxlength="16" placeholder="1-16 个字" />
            </label>

            <label class="field">
              <span>简介</span>
              <input v-model="draftBio" type="text" maxlength="60" placeholder="一句话介绍自己（可选）" />
            </label>

            <div class="account-box">
              <div class="account-row">
                <span class="account-label">手机号</span>
                <span class="account-value">
                  {{ user?.phone ? user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : '未绑定' }}
                </span>
              </div>
              <div class="account-row">
                <span class="account-label">登录邮箱</span>
                <span class="account-value">{{ user?.email || '未绑定' }}</span>
                <button class="link" type="button" @click="bindOpen ? (bindOpen = false) : openBindEmail()">
                  {{ user?.email ? '更换' : '绑定邮箱' }}
                </button>
              </div>
              <div v-if="bindOpen" class="bind-box">
                <p class="bind-hint">
                  收到邮箱验证码即证明是你的邮箱：如果该邮箱之前注册过账号，验证后会自动绑定本手机号并同步原账号的攻略、收藏、关注等数据。
                </p>
                <div class="bind-row">
                  <input
                    v-model="bindEmail"
                    type="email"
                    inputmode="email"
                    autocomplete="email"
                    placeholder="输入要绑定的邮箱"
                  />
                  <button
                    class="bind-btn"
                    type="button"
                    :disabled="!bindEmailValid || bindSending || bindCountdown > 0"
                    @click="sendBindCode"
                  >
                    {{ bindCountdown > 0 ? `${bindCountdown}s` : bindSending ? '发送中…' : '获取验证码' }}
                  </button>
                </div>
                <div class="bind-row">
                  <input
                    v-model="bindCode"
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    placeholder="输入邮箱验证码"
                    @input="onBindCodeInput"
                  />
                  <button
                    class="bind-btn primary"
                    type="button"
                    :disabled="!bindEmailValid || bindCode.trim().length < 4 || bindSubmitting"
                    @click="submitBindEmail"
                  >
                    {{ bindSubmitting ? '绑定中…' : '确认绑定' }}
                  </button>
                </div>
                <p v-if="bindDevCode" class="bind-hint">演示模式：验证码是 <b>{{ bindDevCode }}</b></p>
                <p v-else-if="bindSentTo" class="bind-hint ok">验证码已发送到 {{ bindSentTo }}，请查收邮箱</p>
                <p v-if="bindError" class="bind-hint err">{{ bindError }}</p>
              </div>
            </div>
            <p v-if="profileError" class="err">{{ profileError }}</p>

            <div class="sheet-actions">
              <button class="btn-cancel" type="button" @click="closeEdit">取消</button>
              <button
                class="btn-save"
                type="button"
                :disabled="savingProfile || !draftName.trim()"
                @click="saveProfile"
              >
                {{ savingProfile ? '保存中…' : '保存' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <ConfirmDialog
        :open="confirmLogout"
        title="退出登录"
        message="退出后需要重新登录，收藏和发布的内容不会丢失。"
        confirm-text="退出登录"
        @cancel="confirmLogout = false"
        @confirm="doLogout"
      />

      <ConfirmDialog
        :open="Boolean(confirmDelete)"
        title="删除这篇攻略"
        :message="confirmDelete ? `《${confirmDelete.title}》删除后无法恢复，图片也会一起删掉。` : ''"
        confirm-text="删除"
        danger
        @cancel="confirmDelete = null"
        @confirm="doRemove"
      />

      <ConfirmDialog
        :open="confirmClearHistory"
        title="清空浏览记录"
        message="清空后不再显示这些浏览足迹，攻略本身不受影响。"
        confirm-text="清空"
        danger
        @cancel="confirmClearHistory = false"
        @confirm="clearHistory"
      />
    </div>
  </div>
</template>

<style scoped>
/* 个人页固定在头部与底栏之间，只有列表区域滚动，头和 Tab 保持不动 */
.page.me {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: calc(100dvh - var(--header-h));
  padding-bottom: 0;
  overflow: hidden;
}

.narrow {
  width: 100%;
  max-width: 720px;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.me-head,
.stats,
.tabs {
  flex: none;
}

.me-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.me-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 22px 0 16px;
}

.me-info {
  flex: 1;
  min-width: 0;
}

.me-info h1 {
  font-size: 21px;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.me-info p {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.me-info .email {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-3);
  opacity: 0.8;
}

.head-actions {
  display: flex;
  gap: 8px;
  flex: none;
}

.ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--ink-3);
  font-size: 12.5px;
  white-space: nowrap;
}

.ghost-btn:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 12px 8px;
  border-radius: 14px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 2px 0;
  border-radius: 10px;
  line-height: 1.4;
}

.stat.link:active {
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

.count {
  margin-left: 3px;
  font-size: 12px;
  color: var(--muted);
  font-weight: 500;
}

.avatar-link {
  display: inline-flex;
  flex: none;
}

.tabs {
  display: flex;
  gap: 20px;
  margin: 22px 0 6px;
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

.history-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 2px 4px;
  font-size: 12px;
  color: var(--muted);
}

.clear-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  color: var(--ink-3);
  font-size: 12px;
}

.clear-btn:hover {
  background: var(--brand-soft);
  color: var(--brand);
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
}

.row-action {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.row-action:hover {
  background: var(--brand-soft);
  color: var(--brand);
}

.row-arrow {
  flex: none;
  color: var(--ink-3);
  opacity: 0.7;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 50px 0 40px;
  text-align: center;
}

.emoji {
  font-size: 34px;
}

.empty h3 {
  font-size: 15px;
  font-weight: 600;
}

.skeletons {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 0;
}

.row-skeleton {
  height: 68px;
  border-radius: 10px;
}

.copyright {
  margin-top: 28px;
  padding-bottom: 8px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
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

@media (max-width: 640px) {
  .page.me {
    height: calc(100dvh - var(--header-h) - var(--tab-h) - env(safe-area-inset-bottom));
  }
}

@media (min-width: 641px) {
  .toast {
    bottom: 40px;
  }
}

/* ---------- 编辑资料弹层 ---------- */
.mask {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(15, 15, 20, 0.42);
  backdrop-filter: blur(2px);
}

.edit-sheet {
  width: 100%;
  max-width: 460px;
  padding: 20px 18px calc(16px + env(safe-area-inset-bottom));
  border-radius: 18px 18px 0 0;
  background: #fff;
  box-shadow: 0 -8px 32px rgba(20, 20, 30, 0.18);
}

.sheet-title {
  margin-bottom: 18px;
  font-size: 16px;
  font-weight: 700;
  text-align: center;
}

.avatar-row {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 18px;
}

.avatar-pick {
  position: relative;
  padding: 0;
  border-radius: 50%;
  line-height: 0;
}

.avatar-pick:disabled {
  opacity: 0.7;
}

.avatar-badge {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--brand);
  color: #fff;
  display: grid;
  place-items: center;
  border: 2px solid #fff;
}

.avatar-hint {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}

.avatar-hint strong {
  font-size: 13px;
  color: var(--ink);
}

.link {
  align-self: flex-start;
  padding: 0;
  font-size: 12px;
  color: var(--brand);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-bottom: 14px;
}

.field > span {
  font-size: 12.5px;
  color: var(--ink-3);
}

.field input {
  width: 100%;
  height: 46px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: #fff;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.field input:focus {
  border-color: #ffb7c4;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

.account {
  margin-bottom: 6px;
  font-size: 11.5px;
  color: var(--muted);
}

.account-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  margin-bottom: 6px;
  border-radius: 12px;
  background: var(--bg-2);
  border: 1px solid var(--line);
}

.account-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}

.account-label {
  flex: none;
  color: var(--ink-3);
}

.account-value {
  flex: 1;
  min-width: 0;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bind-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--line-2);
}

.bind-row {
  display: flex;
  gap: 8px;
}

.bind-row input {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: #fff;
  font-size: 13px;
  outline: none;
}

.bind-row input:focus {
  border-color: #ffb7c4;
  box-shadow: 0 0 0 3px rgba(255, 43, 78, 0.08);
}

.bind-btn {
  flex: none;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: #fff;
  color: var(--brand);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}

.bind-btn.primary {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}

.bind-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.bind-hint {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--ink-3);
}

.bind-hint.ok {
  color: #14713d;
}

.bind-hint.err {
  color: var(--brand);
}

.err {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--brand);
}

.sheet-actions {
  display: flex;
  gap: 10px;
  margin-top: 16px;
}

.btn-cancel,
.btn-save {
  flex: 1;
  height: 46px;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 600;
}

.btn-cancel {
  background: var(--bg-3);
  color: var(--ink-2);
}

.btn-save {
  background: var(--brand);
  color: #fff;
}

.btn-save:disabled {
  opacity: 0.55;
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.18s ease;
}

.sheet-enter-active .edit-sheet,
.sheet-leave-active .edit-sheet {
  transition: transform 0.22s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}

.sheet-enter-from .edit-sheet,
.sheet-leave-to .edit-sheet {
  transform: translateY(100%);
}

@media (min-width: 641px) {
  .mask {
    align-items: center;
    padding: 24px;
  }

  .edit-sheet {
    border-radius: 18px;
    padding-bottom: 20px;
  }

  .sheet-enter-from .edit-sheet,
  .sheet-leave-to .edit-sheet {
    transform: scale(0.96);
  }
}
</style>
