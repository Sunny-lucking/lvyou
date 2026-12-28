<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '@/components/AppIcon.vue';

const DOWNLOAD_URL = '/download/peigexing-shell.apk';
const isAndroid = computed(
  () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || ''),
);

function copyLink(): void {
  const url = `${location.origin}${DOWNLOAD_URL}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).catch(() => {});
  }
}
</script>

<template>
  <main class="container app-page">
    <section class="card hero">
      <img class="app-icon" src="/download/app-icon.png" alt="培歌行 App 图标" width="88" height="88" />
      <div class="hero-main">
        <p class="eyebrow"><AppIcon name="phone" :size="13" /> 培歌行 APP · 安卓版</p>
        <h1>下载培歌行 App</h1>
        <p class="lead">
          把旅行攻略、小账本、健身打卡、听文和更多小应用装进一个 App；打开就是培歌行，还会记住你上次用的小应用。
        </p>
        <div class="meta">
          <span>版本 v1.4</span><i>·</i><span>安卓 7.0 及以上</span><i>·</i><span>安装包约 25 KB</span>
        </div>
        <div class="actions">
          <a class="btn btn-primary dl-btn" :href="DOWNLOAD_URL" download="peigexing-shell.apk">
            <AppIcon name="down" :size="16" /> 下载安卓安装包（APK）
          </a>
          <button v-if="!isAndroid" type="button" class="btn btn-ghost copy-btn" @click="copyLink">
            复制下载链接
          </button>
        </div>
        <p class="hint">
          {{
            isAndroid
              ? '已识别为安卓设备：点击上方按钮即可下载安装；如果提示“未知来源”，允许浏览器安装应用即可。'
              : '当前不是安卓设备，请复制下载链接，在安卓手机浏览器里打开下载。'
          }}
        </p>
      </div>
    </section>

    <section class="steps">
      <h2>安装步骤</h2>
      <ol class="step-list">
        <li class="card step">
          <span class="step-no">1</span>
          <div>
            <b>点击下载</b>
            <p>用安卓手机浏览器打开本页，点击「下载安卓安装包（APK）」。</p>
          </div>
        </li>
        <li class="card step">
          <span class="step-no">2</span>
          <div>
            <b>允许安装</b>
            <p>下载完成后点开安装包；如果系统提示“未知来源应用”，在弹窗里允许当前浏览器安装即可。</p>
          </div>
        </li>
        <li class="card step">
          <span class="step-no">3</span>
          <div>
            <b>打开使用</b>
            <p>安装后打开「培歌行」，登录一次即可使用全部应用；在任意门里选过的小应用（比如小账本）下次打开会直接进入。</p>
          </div>
        </li>
      </ol>
    </section>

    <section class="card tips">
      <h2>小提示</h2>
      <ul>
        <li>目前只提供安卓安装包，苹果手机请继续使用网页版。</li>
        <li>不安装也可以：在网页版头部的「任意门」里可以进入同样的全部应用。</li>
        <li>安装新版本可以直接覆盖安装，已登录的账号和本地设置不会丢失。</li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.app-page {
  max-width: 760px;
  padding-top: 28px;
  padding-bottom: 56px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.hero {
  display: flex;
  gap: 20px;
  padding: 24px;
  align-items: flex-start;
}

.app-icon {
  flex: none;
  width: 88px;
  height: 88px;
  border-radius: 22px;
  box-shadow: 0 8px 22px rgba(255, 43, 78, 0.22);
  background: var(--brand-soft);
}

.hero-main {
  min-width: 0;
  flex: 1;
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 6px;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--brand);
}

h1 {
  margin: 0 0 8px;
  font-size: 25px;
  font-weight: 780;
  letter-spacing: -0.02em;
}

.lead {
  margin: 0;
  font-size: 14px;
  line-height: 1.75;
  color: var(--ink-2);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  font-size: 12.5px;
  color: var(--ink-3);
}

.meta i {
  font-style: normal;
  color: var(--line-strong, #cfcfd6);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
}

.dl-btn {
  height: 44px;
  padding: 0 18px;
  border-radius: 12px;
  font-size: 14.5px;
  gap: 6px;
}

.copy-btn {
  height: 44px;
  padding: 0 16px;
  border-radius: 12px;
  font-size: 13.5px;
}

.hint {
  margin: 10px 0 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-3);
}

.steps h2,
.tips h2 {
  margin: 0 0 12px;
  font-size: 17px;
  font-weight: 700;
}

.step-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.step {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
}

.step-no {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 13px;
  font-weight: 700;
}

.step b {
  display: block;
  font-size: 14px;
  margin-bottom: 3px;
}

.step p {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-2);
}

.tips {
  padding: 18px 20px;
}

.tips ul {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-2);
}

@media (max-width: 640px) {
  .app-page {
    padding-top: 18px;
    /* 给底部固定 Tab 栏和安全区留出空间，避免「小提示」被遮住 */
    padding-bottom: calc(var(--tab-h, 54px) + env(safe-area-inset-bottom, 0px) + 28px);
    gap: 16px;
  }

  .hero {
    flex-direction: column;
    gap: 14px;
    padding: 18px;
  }

  .app-icon {
    width: 72px;
    height: 72px;
    border-radius: 18px;
  }

  h1 {
    font-size: 22px;
  }

  .actions {
    flex-direction: column;
  }

  .dl-btn,
  .copy-btn {
    width: 100%;
    justify-content: center;
  }
}
</style>
