<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

/**
 * 把 MediaStream 绑定到 <video> 的小封装。
 * 避免在模板挂载时序变化时漏绑 srcObject（例如远端视频在通话接通后才出现）。
 */
const props = withDefaults(defineProps<{ stream: MediaStream | null; muted?: boolean }>(), {
  muted: false,
});

const el = ref<HTMLVideoElement | null>(null);

function attach() {
  const video = el.value;
  if (!video) return;
  if (video.srcObject !== props.stream) {
    video.srcObject = props.stream;
  }
  if (props.stream) {
    void video.play().catch(() => {
      /* 个别浏览器需要用户再点一下，通话按钮/接听本身已带用户手势，通常能自动播放 */
    });
  }
}

onMounted(attach);
watch(() => props.stream, attach, { flush: 'post' });

onBeforeUnmount(() => {
  if (el.value) el.value.srcObject = null;
});
</script>

<template>
  <video ref="el" autoplay playsinline :muted="muted" />
</template>
