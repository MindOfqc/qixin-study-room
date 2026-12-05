import { ref, shallowRef } from 'vue';

import type { StudyRoomScene } from './study-room-scene';

export const SCENE_VIDEOS: Partial<Record<StudyRoomScene, string>> = {
  rain: 'optimized/scene-rain-smooth-sourceinfo-2026-11-27.mp4',
  cloud: 'optimized/scene-cloud-4k-enhanced-smooth-2026-11-27.mp4',
  starry: 'optimized/scene-starry-continuous-audio-2026-11-27.mp4',
  summer: 'optimized/scene-summer-visualmatch-loop-2026-11-27.mp4',
  coast: 'optimized/scene-coast-smooth-sourceinfo-2026-11-27.mp4',
  wheat: 'optimized/scene-wheat-4k-enhanced-loop-2026-11-27.mp4',
  pool: 'optimized/scene-pool-4k-enhanced-smooth-2026-11-27.mp4',
  snow: 'optimized/scene-snow-squirrel-4k-loop-2026-11-27.mp4',
  dawn: 'optimized/scene-dawn-smooth-sourceinfo-2026-11-27.mp4',
};

// 全部场景使用高分辨率、30fps 且首尾动作匹配的循环版本。

export const activeSceneVideo = shallowRef<HTMLVideoElement | null>(null);
export const sceneVideoAudioActive = ref(false);
export const sceneVideoAudioUnlocked = ref(false);
export const sceneVideoMuted = ref(true);
export const sceneVideoVolume = ref(0.3);

export function setActiveSceneVideo(element: HTMLVideoElement | null): void {
  activeSceneVideo.value = element;
  if (!element) {
    sceneVideoAudioActive.value = false;
    return;
  }
  element.volume = sceneVideoVolume.value;
  element.muted = sceneVideoMuted.value;
}

export function setSceneVideoPlaying(playing: boolean): void {
  sceneVideoAudioActive.value = playing;
  const element = activeSceneVideo.value;
  if (!element) return;
  element.volume = sceneVideoVolume.value;
  element.muted = sceneVideoMuted.value;
}

export function setSceneVideoVolume(volume: number): void {
  sceneVideoVolume.value = Math.max(0, Math.min(1, volume));
  if (activeSceneVideo.value) activeSceneVideo.value.volume = sceneVideoVolume.value;
}

export function unlockSceneVideoAudio(): void {
  sceneVideoAudioUnlocked.value = true;
  syncSceneVideoMute();
}

export function syncSceneVideoMute(): void {
  sceneVideoMuted.value = document.hidden || !sceneVideoAudioUnlocked.value;
  if (activeSceneVideo.value) activeSceneVideo.value.muted = sceneVideoMuted.value;
}
