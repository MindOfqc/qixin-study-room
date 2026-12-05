<script setup lang="ts">
import IconifyIcon from '#/components/IconifyIcon.vue';
import type { PixelIconName } from '#/lib/pixel-icons';

const iconByName: Record<PixelIconName, string> = {
  island: 'lucide:leaf',
  focus: 'lucide:target',
  plans: 'lucide:flag',
  docs: 'lucide:book-open',
  calendar: 'lucide:calendar',
  home: 'lucide:chart-line-up',
  admin: 'lucide:shield-check',
};

withDefaults(
  defineProps<{
    name: PixelIconName;
    size?: number | string;
  }>(),
  { size: 16 },
);
</script>

<template>
  <IconifyIcon :icon="iconByName[name]" :size="size" class="pixel-icon" />
</template>

<style scoped>
.pixel-icon {
  display: inline-flex;
  flex-shrink: 0;
}
</style>
