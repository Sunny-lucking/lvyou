<script setup lang="ts">
withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    message?: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
  }>(),
  {
    title: '确认',
    message: '',
    confirmText: '确定',
    cancelText: '取消',
    danger: false,
  },
);

const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <Transition name="dlg">
    <div v-if="open" class="mask" @click.self="emit('cancel')">
      <div class="panel" role="dialog" aria-modal="true">
        <p class="title">{{ title }}</p>
        <p v-if="message" class="message">{{ message }}</p>

        <div class="actions">
          <button class="btn-cancel" type="button" @click="emit('cancel')">
            {{ cancelText }}
          </button>
          <button
            class="btn-ok"
            :class="{ danger }"
            type="button"
            @click="emit('confirm')"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 140;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 15, 20, 0.42);
  backdrop-filter: blur(2px);
}

.panel {
  width: 100%;
  max-width: 320px;
  padding: 22px 20px 16px;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 18px 48px rgba(20, 20, 30, 0.24);
  text-align: center;
}

.title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.message {
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-3);
}

.actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}

.btn-cancel,
.btn-ok {
  flex: 1;
  height: 42px;
  border-radius: 12px;
  font-size: 14.5px;
  font-weight: 600;
}

.btn-cancel {
  background: var(--bg-3);
  color: var(--ink-2);
}

.btn-cancel:active {
  background: #e9e9ee;
}

.btn-ok {
  background: var(--brand);
  color: #fff;
}

.btn-ok.danger {
  background: var(--brand);
}

.dlg-enter-active,
.dlg-leave-active {
  transition: opacity 0.18s ease;
}

.dlg-enter-active .panel,
.dlg-leave-active .panel {
  transition: transform 0.2s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.dlg-enter-from,
.dlg-leave-to {
  opacity: 0;
}

.dlg-enter-from .panel,
.dlg-leave-to .panel {
  transform: scale(0.94) translateY(6px);
}

/* 手机上做成底部弹层，更符合手势习惯 */
@media (max-width: 640px) {
  .mask {
    align-items: flex-end;
    padding: 0;
  }

  .panel {
    max-width: none;
    border-radius: 18px 18px 0 0;
    padding: 22px 18px calc(16px + env(safe-area-inset-bottom));
    text-align: left;
  }

  .actions {
    margin-top: 22px;
  }

  .btn-cancel,
  .btn-ok {
    height: 46px;
    font-size: 15px;
  }
}
</style>
