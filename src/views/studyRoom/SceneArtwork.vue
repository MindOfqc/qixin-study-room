<script lang="ts" setup>
import { computed } from 'vue';

import type { StudyRoomScene } from './study-room-scene';

const OPTIMIZED_SCENES = new Set<StudyRoomScene>(['pool', 'snow', 'dawn']);

const props = withDefaults(defineProps<{
  scene: StudyRoomScene;
  animated?: boolean;
}>(), { animated: true });

const imageSrc = computed(() => {
  const baseUrl = import.meta.env.BASE_URL;
  const imageSet = OPTIMIZED_SCENES.has(props.scene) ? 'optimized' : 'original';
  if (!props.animated) {
    return `${baseUrl}images/study-room/${imageSet}/thumbs/${props.scene}.webp`;
  }

  return `${baseUrl}images/study-room/${imageSet}/${props.scene}.webp`;
});
</script>

<template>
  <img
    class="scene-artwork"
    :src="imageSrc"
    loading="eager"
    alt=""
    aria-hidden="true"
    decoding="async"
  />
</template>

<style scoped>
.scene-artwork {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
