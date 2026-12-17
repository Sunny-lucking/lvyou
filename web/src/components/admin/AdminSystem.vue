<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { adminApi, type AdminSystem } from '@/api/admin';

const emit = defineEmits<{ unauthorized: [] }>();
const data = ref<AdminSystem | null>(null);
const error = ref('');

function uptime(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h} 小时 ${m} 分` : `${m} 分钟`;
}

onMounted(async () => {
  try {
    data.value = await adminApi.system();
  } catch (err) {
    const e = err as Error & { status?: number };
    if (e.status === 401) emit('unauthorized');
    else error.value = e.message;
  }
});
</script>

<template>
  <div v-if="error" class="ad-card ad-error">{{ error }}</div>
  <div v-else-if="!data" class="ad-loading">正在加载系统状态…</div>
  <template v-else>
    <section class="ad-section">
      <div class="ad-kpis">
        <div class="ad-kpi">
          <div class="ad-kpi-label">服务状态</div>
          <div class="ad-kpi-value" style="color: #16813c">正常</div>
          <div class="ad-kpi-foot">Node {{ data.node }}</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">运行时长</div>
          <div class="ad-kpi-value" style="font-size: 20px">{{ uptime(data.uptimeSeconds) }}</div>
          <div class="ad-kpi-foot">本次进程启动至今</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">数据库</div>
          <div class="ad-kpi-value" style="font-size: 18px">{{ data.mysql.database }}</div>
          <div class="ad-kpi-foot">{{ data.mysql.host }}:{{ data.mysql.port }}</div>
        </div>
        <div class="ad-kpi">
          <div class="ad-kpi-label">数据表</div>
          <div class="ad-kpi-value">{{ data.tables.length }}</div>
          <div class="ad-kpi-foot">MySQL InnoDB</div>
        </div>
      </div>
    </section>

    <div class="ad-grid-2">
      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>能力配置</span></div>
        <div class="ad-feed-item">
          <div class="ad-main-title">高德地图 / 路线</div>
          <div class="ad-small"><span class="ad-pill" :class="{ ok: data.services.amap }">{{ data.services.amap ? '已配置' : '演示模式' }}</span></div>
        </div>
        <div class="ad-feed-item">
          <div class="ad-main-title">AI 旅行助手</div>
          <div class="ad-small"><span class="ad-pill" :class="{ ok: data.services.ai }">{{ data.services.aiModel }}</span></div>
        </div>
        <div class="ad-feed-item">
          <div class="ad-main-title">邮件验证码</div>
          <div class="ad-small"><span class="ad-pill" :class="{ ok: data.services.mail }">{{ data.services.mail ? '已配置 SMTP' : '演示模式' }}</span></div>
        </div>
        <div class="ad-feed-item">
          <div class="ad-main-title">语音 / 视频通话信令</div>
          <div class="ad-small"><span class="ad-pill ok">/signal 已启用</span></div>
        </div>
      </section>

      <section class="ad-section ad-card">
        <div class="ad-card-head"><span>数据表概况</span><span class="ad-section-note">行数为 MySQL 估算值</span></div>
        <div class="ad-table" style="border: none">
          <div class="ad-row ad-row-head" style="--cols: 1.4fr 0.8fr 0.8fr">
            <div class="ad-cell">表名</div>
            <div class="ad-cell">约行数</div>
            <div class="ad-cell">大小</div>
          </div>
          <div v-for="t in data.tables" :key="t.name" class="ad-row" style="--cols: 1.4fr 0.8fr 0.8fr">
            <div class="ad-cell ad-mono" data-label="表名">{{ t.name }}</div>
            <div class="ad-cell" data-label="行数">{{ t.rows }}</div>
            <div class="ad-cell" data-label="大小">{{ t.dataMb }} MB</div>
          </div>
        </div>
      </section>
    </div>

    <section class="ad-section ad-card">
      <div class="ad-card-head"><span>后台说明</span></div>
      <div class="ad-hint">
        该页面只读取数据，不会修改攻略、用户或消息。管理员密码由服务端的
        <code>ADMIN_PASSWORD</code> 环境变量控制；登录令牌有效期由
        <code>ADMIN_SESSION_HOURS</code> 控制（默认 12 小时）。<br />
        数据采集时间：{{ new Date(data.now).toLocaleString('zh-CN', { hour12: false }) }}
      </div>
    </section>
  </template>
</template>
