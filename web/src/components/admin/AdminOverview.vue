<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type AdminOverview } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();
const data = ref<AdminOverview | null>(null);
const error = ref('');

const series = [
  { key: 'guides', label: '新攻略', color: '#ff2b4e' },
  { key: 'users', label: '新用户', color: '#ffb02e' },
  { key: 'comments', label: '新评论', color: '#2f6bff' },
  { key: 'messages', label: '新私信', color: '#16a34a' },
] as const;

function fmt(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function height(n: number, max: number) {
  if (!max) return 2;
  return Math.max(2, Math.round((n / max) * 100));
}

onMounted(async () => {
  try {
    data.value = await adminApi.overview();
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status === 401) emit('unauthorized');
    else error.value = e.message;
  }
});
</script>

<template>
  <div v-if="error" class="ad-card ad-error">{{ error }}</div>
  <div v-else-if="!data" class="ad-loading">正在加载全站数据…</div>

  <template v-else>
    <section class="ad-section">
      <div class="ad-kpis">
        <div class="ad-kpi">
          <div class="ad-kpi-label">攻略总数</div>
          <div class="ad-kpi-value">{{ data.counts.guides || 0 }}</div>
          <div class="ad-kpi-foot">今日新增 {{ data.trends[data.trends.length - 1]?.guides || 0 }}</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">注册用户</div>
          <div class="ad-kpi-value">{{ data.counts.users || 0 }}</div>
          <div class="ad-kpi-foot">今日新增 {{ data.trends[data.trends.length - 1]?.users || 0 }}</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">评论</div>
          <div class="ad-kpi-value">{{ data.counts.comments || 0 }}</div>
          <div class="ad-kpi-foot">今日新增 {{ data.trends[data.trends.length - 1]?.comments || 0 }}</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">私信条数</div>
          <div class="ad-kpi-value">{{ data.counts.messages || 0 }}</div>
          <div class="ad-kpi-foot">{{ data.counts.conversations || 0 }} 个会话</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">AI 对话</div>
          <div class="ad-kpi-value">{{ data.counts.ai_chats || 0 }}</div>
          <div class="ad-kpi-foot">智能助手使用记录</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">有效登录</div>
          <div class="ad-kpi-value">{{ data.counts.activeSessions || 0 }}</div>
          <div class="ad-kpi-foot">未过期会话</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">累计浏览</div>
          <div class="ad-kpi-value">{{ data.stats.views || 0 }}</div>
          <div class="ad-kpi-foot">攻略统计求和</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">点赞 / 收藏</div>
          <div class="ad-kpi-value">{{ data.stats.likes || 0 }}<span class="ad-small"> / {{ data.stats.collects || 0 }}</span></div>
          <div class="ad-kpi-foot">全站互动</div>
        </div>
      </div>
    </section>

    <section class="ad-section ad-card">
      <div class="ad-card-head">
        <span>近 7 天活跃趋势</span>
        <span class="ad-section-note">按自然日统计（UTC）</span>
      </div>
      <div class="ad-chart">
        <div v-for="point in data.trends" :key="point.day" class="ad-chart-col">
          <div class="ad-chart-bars">
            <div
              v-for="s in series"
              :key="s.key"
              class="ad-chart-bar"
              :style="{
                height: `${height(point[s.key], Math.max(...data.trends.flatMap((p) => series.map((x) => p[x.key]))))}%`,
                background: s.color,
              }"
              :title="`${point.day} ${s.label} ${point[s.key]}`"
            />
          </div>
          <div class="ad-chart-label">{{ point.label }}</div>
        </div>
      </div>
      <div class="ad-legend">
        <span v-for="s in series" :key="s.key"><i :style="{ background: s.color }" />{{ s.label }}</span>
      </div>
    </section>

    <div class="ad-grid-2">
      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>热门攻略</span><span class="ad-section-note">按点赞排序</span></div>
        <div v-if="!data.hotGuides.length" class="ad-empty">暂无攻略数据</div>
        <div v-for="(g, i) in data.hotGuides" :key="g.id" class="ad-feed-item">
          <div class="ad-flex">
            <span class="ad-pill" :class="{ hot: i < 3 }">{{ i + 1 }}</span>
            <RouterLink :to="`/guide/${g.id}`" class="ad-main-title">{{ g.title }}</RouterLink>
          </div>
          <div class="ad-small ad-muted">
            {{ g.city }} · {{ g.likes }} 赞 · {{ g.collects }} 收藏 · {{ g.views }} 浏览
          </div>
        </div>
      </section>

      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>内容分布</span><span class="ad-section-note">城市 / 标签</span></div>
        <div class="ad-section-title" style="font-size: 12px; margin-bottom: 8px">城市 TOP</div>
        <div v-for="c in data.cities" :key="c.name" class="ad-bar-row">
          <span class="ad-bar-name">{{ c.name }}</span>
          <span class="ad-bar-track">
            <span class="ad-bar-fill" :style="{ width: `${(c.n / Math.max(1, data.cities[0]?.n || 1)) * 100}%` }" />
          </span>
          <span class="ad-muted">{{ c.n }}</span>
        </div>
        <div class="ad-section-title" style="font-size: 12px; margin: 16px 0 8px">标签 TOP</div>
        <div v-for="t in data.tags" :key="t.name" class="ad-bar-row">
          <span class="ad-bar-name">{{ t.name }}</span>
          <span class="ad-bar-track">
            <span class="ad-bar-fill" :style="{ width: `${(t.n / Math.max(1, data.tags[0]?.n || 1)) * 100}%` }" />
          </span>
          <span class="ad-muted">{{ t.n }}</span>
        </div>
      </section>
    </div>

    <div class="ad-grid-3">
      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>最新攻略</span></div>
        <div v-if="!data.recent.guides.length" class="ad-empty">暂无数据</div>
        <div v-for="g in data.recent.guides" :key="g.id" class="ad-feed-item">
          <div class="ad-main-title">{{ g.title }}</div>
          <div class="ad-small ad-muted">{{ g.city }} · {{ fmt(g.created_at) }}</div>
        </div>
      </section>
      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>最新用户</span></div>
        <div v-if="!data.recent.users.length" class="ad-empty">暂无数据</div>
        <div v-for="u in data.recent.users" :key="u.id" class="ad-feed-item">
          <div class="ad-main-title">{{ u.name }}</div>
          <div class="ad-small ad-muted">{{ u.email || '无邮箱' }} · {{ fmt(u.created_at) }}</div>
        </div>
      </section>
      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>最新评论</span></div>
        <div v-if="!data.recent.comments.length" class="ad-empty">暂无数据</div>
        <div v-for="c in data.recent.comments" :key="c.id" class="ad-feed-item">
          <div class="ad-detail-text">{{ c.text }}</div>
          <div class="ad-small ad-muted">{{ c.user_name || '未知用户' }} · {{ c.guide_title || '已删除攻略' }} · {{ fmt(c.created_at) }}</div>
        </div>
      </section>
    </div>
  </template>
</template>
