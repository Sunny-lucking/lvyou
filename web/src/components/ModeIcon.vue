<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 });

const ICONS: Record<string, string[]> = {
  walk: [
    '<circle cx="12" cy="4.6" r="2.1"/>',
    '<path d="M12.1 8.3 10.6 12l2.1 2 .9 5.3"/>',
    '<path d="M12.7 14 15.6 18.2"/>',
    '<path d="M12.4 10.2l3.1 2.3"/>',
    '<path d="M10.7 9.7 7.7 11.3"/>',
  ],
  car: [
    '<path d="M4.2 15.6h15.6"/>',
    '<path d="M5.6 15.6v-2.5c0-.5.2-.9.5-1.2l1.5-2.5c.3-.5.8-.8 1.4-.8h6c.6 0 1.1.3 1.4.8l1.5 2.5c.3.3.5.7.5 1.2v2.5"/>',
    '<circle cx="8" cy="17.8" r="1.6"/>',
    '<circle cx="16" cy="17.8" r="1.6"/>',
  ],
  bus: [
    '<rect x="5" y="3.6" width="14" height="13.2" rx="2.6"/>',
    '<path d="M5 10.6h14"/>',
    '<circle cx="9" cy="18.6" r="1.4"/>',
    '<circle cx="15" cy="18.6" r="1.4"/>',
    '<path d="M9.4 6.6h5.2"/>',
  ],
  bike: [
    '<circle cx="6.4" cy="17" r="3.4"/>',
    '<circle cx="17.6" cy="17" r="3.4"/>',
    '<path d="M6.4 17 10 9.4h3.3"/>',
    '<path d="M13.3 9.4 17.6 17"/>',
    '<path d="M8.6 9.4h4.7"/>',
  ],
  mixed: [
    '<circle cx="5.4" cy="18" r="2.2"/>',
    '<circle cx="18.6" cy="6" r="2.2"/>',
    '<path d="M7.6 18h6.2a3.4 3.4 0 0 0 0-6.8H10a3.4 3.4 0 0 1 0-6.8h6.4"/>',
  ],
};
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="(ICONS[name] || ICONS.walk).join('')"
  />
</template>
