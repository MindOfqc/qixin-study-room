<script setup lang="ts">
import { computed } from 'vue';

import { icons } from '#/lib/icons';

const props = defineProps<{
  icon: string;
  size?: string | number;
}>();

const resolved = computed(() => icons[props.icon]);

const accentPalette = ['#f0ae72', '#e99b98', '#79cbb8', '#b7a1e2', '#7dbce2'];
const accent = computed(() => {
  const hash = [...props.icon].reduce((value, char) => value * 31 + char.charCodeAt(0), 0);
  return accentPalette[Math.abs(hash) % accentPalette.length];
});
const iconStyle = computed(() => ({
  '--doodle-size': props.size === undefined ? undefined : typeof props.size === 'number' ? `${props.size}px` : props.size,
  '--doodle-accent': accent.value,
}));
</script>

<template>
  <span v-if="resolved" class="doodle-icon" :style="iconStyle" aria-hidden="true">
    <component
      :is="resolved"
      :size="size ?? '1em'"
      :stroke-width="2.4"
      class="doodle-icon__layer doodle-icon__sketch"
    />
    <component
      :is="resolved"
      :size="size ?? '1em'"
      :stroke-width="2"
      class="doodle-icon__layer doodle-icon__ink"
    />
  </span>
  <span v-else class="doodle-icon" aria-hidden="true" />
</template>

<style scoped>
.doodle-icon {
  position: relative;
  display: inline-flex;
  width: var(--doodle-size, 1em);
  height: var(--doodle-size, 1em);
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
}

.doodle-icon :deep(.doodle-icon__layer) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  fill: none;
}

.doodle-icon :deep(.doodle-icon__sketch) {
  color: var(--doodle-accent, #f0ae72);
  opacity: 0.88;
  transform: translate(-0.55px, 0.5px) rotate(-3deg);
}

.doodle-icon :deep(.doodle-icon__ink) {
  color: currentColor;
  transform: translate(0.2px, -0.15px);
}
</style>
