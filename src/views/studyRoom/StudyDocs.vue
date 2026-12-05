<script setup lang="ts">
import { BookOpen, FileText, ImageOff, List, Pencil, Plus, Search, Trash2, Upload } from 'lucide-vue-next';
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue';

import { fitsStudyRoomSync, scheduleSaveStudyRoom, useStudyRoomState } from './study-room-state-store';
import type { StudyRoomDoc } from './study-room-types';

const { state } = useStudyRoomState();
const props = defineProps<{ active: boolean }>();
const MAX_FILE_BYTES = 200 * 1024;
const maxDocs = 500;
const activeId = ref('');
const query = ref('');
const editing = ref(false);
const newDocId = ref('');
const draftTitle = ref('');
const draftContent = ref('');
const deletePending = ref(false);
const reader = ref<HTMLElement>();
const titleInput = ref<HTMLInputElement>();
const fileInput = ref<HTMLInputElement>();
const imageInput = ref<HTMLInputElement>();
const pendingImageSource = ref('');
const showNotes = ref(false);
const noteDraft = ref('');
const feedback = ref('');
const hasFeedbackError = ref(false);
const visibleProgress = ref(0);
const activeHeadingIndex = ref<number | null>(null);
const failedImageKeys = ref(new Set<string>());
let progressTimer: ReturnType<typeof setTimeout> | undefined;

const docs = computed(() => state.value.docs);
const activeDoc = computed(() => docs.value.find((item) => item.id === activeId.value));
const filteredDocs = computed(() => {
  const key = query.value.trim().toLocaleLowerCase();
  return docs.value
    .filter((doc) => !key || [doc.title, doc.content, doc.readingNote].some((text) => text?.toLocaleLowerCase().includes(key)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
});
type InlineTokenType = 'text' | 'strong' | 'em' | 'del' | 'code' | 'link' | 'image';

interface InlineToken {
  type: InlineTokenType;
  text: string;
  destination?: string;
  title?: string;
}

type ReaderBlock =
  | { type: 'paragraph' | 'quote'; tokens: InlineToken[] }
  | { type: 'image'; src: string; alt: string; title?: string }
  | { type: 'list'; ordered: boolean; items: InlineToken[][] }
  | { type: 'code'; language: string; text: string }
  | { type: 'rule' };

interface ReaderSection {
  heading: string;
  level: number;
  blocks: ReaderBlock[];
}

function safeImageUrl(source: string): string {
  const value = source.trim().replace(/^<(.+)>$/, '$1');
  if (!value || value.length > 4096) return '';
  const attached = activeDoc.value?.imageAssets?.[value];
  if (attached && /^data:image\/(?:avif|gif|jpe?g|png|webp);base64,/i.test(attached)) return attached;
  if (/^data:image\/(?:avif|gif|jpe?g|png|webp);base64,/i.test(value)) return value;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function safeLinkUrl(destination: string): string | undefined {
  const value = destination.trim().replace(/^<(.+)>$/, '$1');
  if (value.startsWith('#')) return value;
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function parseInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)|\[([^\]]+)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`]+)`|\*(.+?)\*|_(.+?)_/g;
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) tokens.push({ type: 'text', text: source.slice(cursor, index) });
    if (match[1] !== undefined) {
      tokens.push({ type: 'image', text: match[1], destination: match[2], title: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ type: 'link', text: match[4], destination: match[5], title: match[6] });
    } else if (match[7] !== undefined || match[8] !== undefined) {
      tokens.push({ type: 'strong', text: match[7] ?? match[8] ?? '' });
    } else if (match[9] !== undefined) {
      tokens.push({ type: 'del', text: match[9] });
    } else if (match[10] !== undefined) {
      tokens.push({ type: 'code', text: match[10] });
    } else {
      tokens.push({ type: 'em', text: match[11] ?? match[12] ?? '' });
    }
    cursor = index + match[0].length;
  }
  if (cursor < source.length) tokens.push({ type: 'text', text: source.slice(cursor) });
  return tokens;
}

function parseDocument(source: string): ReaderSection[] {
  const result: ReaderSection[] = [];
  let current: ReaderSection = { heading: '', level: 0, blocks: [] };
  let paragraph: string[] = [];
  let fence = '';
  let codeLanguage = '';
  let codeLines: string[] = [];

  const flushParagraph = () => {
    const text = paragraph.join('\n').trim();
    if (text) current.blocks.push({ type: 'paragraph', tokens: parseInline(text) });
    paragraph = [];
  };
  const finishSection = () => {
    flushParagraph();
    if (current.heading || current.blocks.length) result.push(current);
  };
  const addListItem = (ordered: boolean, item: string) => {
    const last = current.blocks[current.blocks.length - 1];
    if (last?.type === 'list' && last.ordered === ordered) last.items.push(parseInline(item));
    else current.blocks.push({ type: 'list', ordered, items: [parseInline(item)] });
  };

  for (const line of source.split(/\r?\n/)) {
    const fenceMarker = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceMarker) {
      if (!fence) {
        flushParagraph();
        fence = fenceMarker[1] ?? '';
        codeLanguage = fenceMarker[2]?.trim().split(/\s+/)[0] ?? '';
        codeLines = [];
      } else if (fenceMarker[1]?.[0] === fence[0] && (fenceMarker[1]?.length ?? 0) >= fence.length) {
        current.blocks.push({ type: 'code', language: codeLanguage, text: codeLines.join('\n') });
        fence = '';
        codeLanguage = '';
        codeLines = [];
      } else {
        codeLines.push(line);
      }
      continue;
    }
    if (fence) {
      codeLines.push(line);
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})[ \t]+(.+)/);
    if (heading?.[1] && heading[2]) {
      finishSection();
      current = { heading: heading[2].trim(), level: heading[1].length, blocks: [] };
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    const image = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)\s*$/);
    if (image?.[2]) {
      flushParagraph();
      current.blocks.push({ type: 'image', alt: image[1] ?? '', src: image[2], title: image[3] });
      continue;
    }

    const unordered = line.match(/^\s{0,3}[-+*]\s+(.+?)\s*$/);
    const ordered = line.match(/^\s{0,3}\d+[.)]\s+(.+?)\s*$/);
    if (unordered?.[1] || ordered?.[1]) {
      flushParagraph();
      addListItem(Boolean(ordered), unordered?.[1] ?? ordered?.[1] ?? '');
      continue;
    }

    const quote = line.match(/^\s{0,3}>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      current.blocks.push({ type: 'quote', tokens: parseInline(quote[1] ?? '') });
      continue;
    }
    if (/^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      flushParagraph();
      current.blocks.push({ type: 'rule' });
      continue;
    }
    paragraph.push(line);
  }

  if (fence) current.blocks.push({ type: 'code', language: codeLanguage, text: codeLines.join('\n') });
  finishSection();
  return result;
}

function markImageFailed(key: string) {
  const next = new Set(failedImageKeys.value);
  next.add(key);
  failedImageKeys.value = next;
}

function chooseImage(source: string) {
  pendingImageSource.value = source;
  imageInput.value?.click();
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取图片。')), { once: true });
    reader.addEventListener('error', () => reject(new Error('无法读取图片。')), { once: true });
    reader.readAsDataURL(blob);
  });
}

async function compressedImageDataUrl(file: File): Promise<string> {
  if (!/^image\/(?:png|jpeg|webp)$/i.test(file.type)) {
    throw new Error('请选择 PNG、JPG 或 WebP 格式的图片。');
  }
  if (file.size > 8 * 1024 * 1024) throw new Error('图片不能超过 8 MB。');
  if (file.size <= 140 * 1024) return readDataUrl(file);

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('浏览器无法处理这张图片。');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let best: Blob | null = null;
  for (const quality of [0.88, 0.78, 0.68, 0.58]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob) throw new Error('图片压缩失败，请换一张图片重试。');
    best = blob;
    if (blob.size <= 210 * 1024) return readDataUrl(blob);
  }
  if (best && best.size <= 210 * 1024) return readDataUrl(best);
  throw new Error('压缩后图片仍然过大，请选择较小的图片。');
}

async function attachImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  const source = pendingImageSource.value;
  pendingImageSource.value = '';
  const doc = activeDoc.value;
  if (!file || !source || !doc) return;

  try {
    const imageAssets = { ...doc.imageAssets, [source]: await compressedImageDataUrl(file) };
    const updated = { ...doc, imageAssets, updatedAt: new Date().toISOString() };
    if (!saveDocs(docs.value.map((item) => item.id === doc.id ? updated : item))) return;
    failedImageKeys.value = new Set();
    notify('图片已关联到这篇文档');
  } catch (error) {
    notify(error instanceof Error ? error.message : '图片关联失败，请重试。', true);
  }
}

function blockKey(sectionIndex: number, blockIndex: number) {
  return `${activeDoc.value?.id ?? 'doc'}-${sectionIndex}-${blockIndex}`;
}

const InlineContent = defineComponent({
  name: 'ReadingInlineContent',
  props: {
    tokens: { type: Array as PropType<InlineToken[]>, required: true },
    prefix: { type: String, required: true },
  },
  setup(inlineProps) {
    return () => inlineProps.tokens.map((token, index) => {
      const key = `${inlineProps.prefix}-${index}`;
      if (token.type === 'image') {
        const source = safeImageUrl(token.destination ?? '');
        if (!source || failedImageKeys.value.has(key)) {
          return h('span', { key, class: 'reading-inline-image-missing', role: 'img', 'aria-label': token.text || '图片无法加载' }, [
            h(ImageOff, { size: 14, 'aria-hidden': 'true' }),
            h('span', token.text || token.destination || '图片无法加载'),
          ]);
        }
        return h('img', {
          key,
          src: source,
          alt: token.text || '文档图片',
          title: token.title,
          class: 'reading-inline-image',
          loading: 'lazy',
          onError: () => markImageFailed(key),
        });
      }
      if (token.type === 'link') {
        const href = safeLinkUrl(token.destination ?? '');
        return href
          ? h('a', { key, href, title: token.title, target: /^https?:/i.test(href) ? '_blank' : undefined, rel: 'noopener noreferrer' }, token.text)
          : h('span', { key }, token.text);
      }
      if (token.type === 'strong') return h('strong', { key }, token.text);
      if (token.type === 'em') return h('em', { key }, token.text);
      if (token.type === 'del') return h('del', { key }, token.text);
      if (token.type === 'code') return h('code', { key, class: 'reading-inline-code' }, token.text);
      return h('span', { key }, token.text);
    });
  },
});

const sections = computed(() => parseDocument(activeDoc.value?.content ?? ''));
const headings = computed(() => sections.value.flatMap((section, index) =>
  section.heading ? [{ ...section, index }] : [],
));
const characterCount = computed(() => activeDoc.value?.content.replace(/\s/g, '').length ?? 0);

function notify(text: string, isError = false) {
  feedback.value = text;
  hasFeedbackError.value = isError;
}

function saveDocs(next: StudyRoomDoc[]) {
  if (!fitsStudyRoomSync({ ...state.value, docs: next })) {
    notify('自习室数据已接近存储上限，请缩短文档或笔记后重试。', true);
    return false;
  }
  state.value.docs = next;
  scheduleSaveStudyRoom();
  return true;
}

function updateDoc(id: string, changes: Partial<StudyRoomDoc>) {
  return saveDocs(docs.value.map((doc) => doc.id === id ? { ...doc, ...changes } : doc));
}

function persistProgress() {
  clearTimeout(progressTimer);
  progressTimer = undefined;
  const doc = activeDoc.value;
  if (doc && !editing.value && (doc.readingProgress ?? 0) !== visibleProgress.value) {
    state.value.docs = docs.value.map((item) => item.id === doc.id ? { ...item, readingProgress: visibleProgress.value } : item);
    scheduleSaveStudyRoom();
  }
}

function trackProgress() {
  const element = reader.value;
  if (!element) return;
  const sectionHeadings = Array.from(element.querySelectorAll<HTMLElement>('[data-reading-section]'));
  const marker = element.getBoundingClientRect().top + 34;
  const currentHeading = sectionHeadings.filter((heading) => heading.getBoundingClientRect().top <= marker).at(-1);
  const currentIndex = Number(currentHeading?.dataset.readingSection);
  activeHeadingIndex.value = Number.isFinite(currentIndex)
    ? currentIndex
    : headings.value[0]?.index ?? null;
  const distance = element.scrollHeight - element.clientHeight;
  if (distance <= 0) return;
  visibleProgress.value = Math.max(0, Math.min(100, Math.round(element.scrollTop / distance * 100)));
  clearTimeout(progressTimer);
  progressTimer = setTimeout(persistProgress, 650);
}

function restoreProgress() {
  const progress = activeDoc.value?.readingProgress ?? 0;
  visibleProgress.value = progress;
  void nextTick(() => {
    const element = reader.value;
    if (element) {
      element.scrollTop = Math.max(0, element.scrollHeight - element.clientHeight) * progress / 100;
      trackProgress();
    }
  });
}

function jumpToSection(index: number) {
  const element = reader.value;
  const heading = element?.querySelector<HTMLElement>(`[data-reading-section="${index}"]`);
  if (!element || !heading) return;
  element.scrollTop += heading.getBoundingClientRect().top - element.getBoundingClientRect().top - 16;
  activeHeadingIndex.value = index;
  heading.focus({ preventScroll: true });
  trackProgress();
  persistProgress();
}

function toggleFinished() {
  const doc = activeDoc.value;
  if (!doc) return;
  visibleProgress.value = visibleProgress.value === 100 ? 0 : 100;
  persistProgress();
  restoreProgress();
}

function selectDoc(id: string) {
  if (id === activeId.value) return;
  persistProgress();
  if (editing.value && !commit()) return;
  activeId.value = id;
  deletePending.value = false;
  notify('');
}

function beginEdit() {
  const doc = activeDoc.value;
  if (!doc) return;
  persistProgress();
  draftTitle.value = doc.title;
  draftContent.value = doc.content;
  editing.value = true;
  deletePending.value = false;
  notify('');
  void nextTick(() => titleInput.value?.focus());
}

function commit() {
  const doc = activeDoc.value;
  if (!doc) return false;
  const title = draftTitle.value.trim() || '未命名文档';
  const content = draftContent.value;
  if ((doc.title !== title || doc.content !== content) &&
      !updateDoc(doc.id, { title, content, updatedAt: new Date().toISOString() })) return false;
  editing.value = false;
  newDocId.value = '';
  notify('文档已保存');
  restoreProgress();
  return true;
}

function cancelEdit() {
  const id = newDocId.value;
  newDocId.value = '';
  editing.value = false;
  if (id && id === activeId.value) {
    saveDocs(docs.value.filter((doc) => doc.id !== id));
  }
  notify('');
  restoreProgress();
}

function createDoc() {
  if (!addDoc('未命名文档', '')) return;
  newDocId.value = activeId.value;
  beginEdit();
}

function addDoc(title: string, content: string) {
  persistProgress();
  if (editing.value && !commit()) return false;
  if (docs.value.length >= maxDocs) {
    notify('已达 500 篇文档的上限。', true);
    return false;
  }
  const doc = { id: `doc-${crypto.randomUUID()}`, title, content, updatedAt: new Date().toISOString() };
  if (!saveDocs([doc, ...docs.value])) return false;
  query.value = '';
  selectDoc(doc.id);
  return true;
}

async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > MAX_FILE_BYTES) {
    notify('请选择不超过 200 KB 的 TXT 或 Markdown 文件。', true);
    return;
  }
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (addDoc(file.name.replace(/\.[^.]+$/, '').slice(0, 120) || '导入的文档', content)) notify('文件已导入');
  } catch {
    notify('无法读取文件，请确认文件使用 UTF-8 编码。', true);
  }
}

function removeDoc() {
  if (!activeDoc.value) return;
  clearTimeout(progressTimer);
  state.value.docs = docs.value.filter((doc) => doc.id !== activeId.value);
  scheduleSaveStudyRoom();
  deletePending.value = false;
  notify('文档已删除');
}

function saveNote() {
  const doc = activeDoc.value;
  if (!doc || noteDraft.value === (doc.readingNote ?? '')) return;
  if (updateDoc(doc.id, { readingNote: noteDraft.value })) notify('阅读笔记已保存');
}

watch(
  () => docs.value.map((doc) => doc.id),
  (ids) => {
    if (ids.includes(activeId.value)) return;
    editing.value = false;
    activeId.value = filteredDocs.value[0]?.id ?? '';
  },
  { immediate: true },
);

watch(activeId, () => {
  noteDraft.value = activeDoc.value?.readingNote ?? '';
  failedImageKeys.value = new Set();
  activeHeadingIndex.value = headings.value[0]?.index ?? null;
  restoreProgress();
}, { immediate: true });
watch(() => activeDoc.value?.readingNote, (note) => { noteDraft.value = note ?? ''; });
watch(() => props.active, (active) => {
  if (!active) persistProgress();
});
onMounted(() => window.addEventListener('pagehide', persistProgress));
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', persistProgress);
  persistProgress();
});
</script>

<template>
  <div class="study-room-extension reading-room">
    <div class="sr-ext-header">
      <div><h1>阅读</h1><p class="subtitle">把学习资料放进书架，标记进度并随手记下要点。</p></div>
      <div class="reading-actions">
        <input ref="fileInput" type="file" accept=".txt,.md,.markdown" hidden @change="importFile" />
        <input ref="imageInput" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="attachImage" />
        <button type="button" class="sr-btn sr-btn--ghost" @click="fileInput?.click()"><Upload :size="16" /> 导入文件</button>
        <button type="button" class="sr-btn" @click="createDoc"><Plus :size="16" /> 新建文档</button>
      </div>
    </div>

    <p v-if="feedback" class="reading-feedback" :class="{ 'has-error': hasFeedbackError }" role="status">{{ feedback }}</p>

    <div v-if="!docs.length" class="sr-panel reading-empty">
      <BookOpen :size="34" aria-hidden="true" />
      <h2>书架还是空的</h2>
      <p>导入 UTF-8 编码的 TXT 或 Markdown 文件，或新建一篇文档。</p>
    </div>

    <div v-else class="reading-layout">
      <aside class="sr-panel reading-library" aria-label="书架">
        <div class="reading-library-head"><h2>书架</h2><span>{{ docs.length }} 篇</span></div>
        <label class="reading-search"><Search :size="16" aria-hidden="true" /><input v-model="query" class="sr-input" aria-label="搜索文档" placeholder="搜索标题、正文或笔记" /></label>
        <div v-if="filteredDocs.length" class="reading-list">
          <button v-for="doc in filteredDocs" :key="doc.id" type="button" class="reading-item"
            :aria-current="activeId === doc.id ? 'true' : undefined" @click="selectDoc(doc.id)">
            <FileText :size="17" aria-hidden="true" /><span>{{ doc.title }}</span>
            <small>{{ doc.readingProgress === 100 ? '已读' : `${doc.readingProgress ?? 0}%` }}</small>
          </button>
        </div>
        <p v-else class="reading-no-results">没有匹配的文档。</p>
      </aside>

      <section v-if="activeDoc" class="sr-panel reading-editor" aria-label="文档">
        <form v-if="editing" class="reading-edit-form" @submit.prevent="commit">
          <label>标题<input ref="titleInput" v-model="draftTitle" class="sr-input" maxlength="120" placeholder="文档标题" /></label>
          <label>正文<textarea v-model="draftContent" class="sr-input" rows="14" placeholder="使用 Markdown 标题（例如 ## 第一章）可生成目录" /></label>
          <div class="reading-actions">
            <button type="submit" class="sr-btn">保存</button>
            <button type="button" class="sr-btn sr-btn--ghost" @click="cancelEdit">取消</button>
          </div>
        </form>

        <template v-else>
          <div class="reading-document-head">
            <div class="reading-document-title"><h2>{{ activeDoc.title }}</h2><p>{{ characterCount }} 字符 · 已读 {{ visibleProgress }}%</p></div>
            <div class="reading-actions">
              <button type="button" class="sr-btn sr-btn--ghost" @click="beginEdit"><Pencil :size="15" /> 编辑</button>
              <button type="button" class="sr-btn sr-btn--ghost" :aria-expanded="showNotes" aria-controls="reading-notes"
                @click="showNotes = !showNotes">笔记</button>
              <button type="button" class="sr-btn sr-btn--ghost" aria-label="删除文档" title="删除文档" @click="deletePending = !deletePending"><Trash2 :size="16" /></button>
            </div>
          </div>
          <div v-if="deletePending" class="reading-confirm" role="group" aria-label="删除确认">
            <span>删除这篇文档及其阅读笔记？</span>
            <button type="button" class="sr-btn sr-btn--ghost" @click="removeDoc">确认删除</button>
            <button type="button" class="sr-btn sr-btn--ghost" @click="deletePending = false">取消</button>
          </div>
          <progress class="reading-progress" :value="visibleProgress" max="100" aria-label="阅读进度" />
          <div class="reading-content-grid" :class="{ 'with-directory': headings.length }">
            <nav v-if="headings.length" class="reading-directory" aria-label="文档目录">
              <div class="reading-directory-head">
                <h3><List :size="15" /> 章节目录</h3>
                <span>{{ headings.length }} 节</span>
              </div>
              <div class="reading-directory-list">
              <button v-for="heading in headings" :key="heading.index" type="button"
                class="reading-directory-item" :class="[`level-${Math.min(heading.level, 4)}`, { 'is-active': activeHeadingIndex === heading.index }]"
                :aria-current="activeHeadingIndex === heading.index ? 'location' : undefined"
                @click="jumpToSection(heading.index)">
                <span class="reading-directory-marker" aria-hidden="true"></span>
                <span class="reading-directory-label">{{ heading.heading }}</span>
              </button>
              </div>
            </nav>
            <article ref="reader" class="reading-text" tabindex="0" aria-label="阅读正文" @scroll.passive="trackProgress">
              <p v-if="!sections.length" class="reading-no-results">这篇文档还没有正文。</p>
              <section v-for="(section, index) in sections" :key="index">
                <h3 v-if="section.heading" :data-reading-section="index" tabindex="-1">{{ section.heading }}</h3>
                <template v-for="(block, blockIndex) in section.blocks" :key="blockKey(index, blockIndex)">
                  <p v-if="block.type === 'paragraph'" class="reading-markdown-paragraph">
                    <InlineContent :tokens="block.tokens" :prefix="blockKey(index, blockIndex)" />
                  </p>
                  <figure v-else-if="block.type === 'image'" class="reading-figure">
                    <img v-if="safeImageUrl(block.src) && !failedImageKeys.has(blockKey(index, blockIndex))"
                      :src="safeImageUrl(block.src)" :alt="block.alt || '文档图片'" :title="block.title"
                      loading="lazy" @load="trackProgress" @error="markImageFailed(blockKey(index, blockIndex))" />
                    <div v-else class="reading-image-missing" role="group" :aria-label="block.alt || '图片资源无法加载'">
                      <ImageOff :size="18" aria-hidden="true" />
                      <span>图片资源无法加载</span>
                      <small>{{ block.src }}</small>
                      <button type="button" class="reading-attach-image" @click="chooseImage(block.src)">选择对应图片</button>
                    </div>
                    <figcaption v-if="block.alt">{{ block.alt }}</figcaption>
                  </figure>
                  <component v-else-if="block.type === 'list'" :is="block.ordered ? 'ol' : 'ul'" class="reading-markdown-list">
                    <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
                      <InlineContent :tokens="item" :prefix="`${blockKey(index, blockIndex)}-${itemIndex}`" />
                    </li>
                  </component>
                  <pre v-else-if="block.type === 'code'" class="reading-code-block"><code>{{ block.text }}</code></pre>
                  <blockquote v-else-if="block.type === 'quote'" class="reading-quote">
                    <InlineContent :tokens="block.tokens" :prefix="blockKey(index, blockIndex)" />
                  </blockquote>
                  <hr v-else-if="block.type === 'rule'" class="reading-rule" />
                </template>
              </section>
            </article>
          </div>
          <div v-if="sections.length" class="reading-footer">
            <button type="button" class="sr-btn sr-btn--ghost" @click="toggleFinished">{{ visibleProgress === 100 ? '从头再读' : '标记已读' }}</button>
          </div>
          <form v-show="showNotes" id="reading-notes" class="reading-notes" @submit.prevent="saveNote">
            <label>阅读笔记<textarea v-model="noteDraft" class="sr-input" rows="4" maxlength="5000" placeholder="记录摘要、疑问或下次要复习的内容" /></label>
            <button type="submit" class="sr-btn">保存笔记</button>
          </form>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.reading-room { display: grid; gap: 16px; }
.reading-room .sr-ext-header { flex-wrap: wrap; text-shadow: 0 1px 8px #091923; }
.reading-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.reading-actions .sr-btn, .reading-confirm .sr-btn, .reading-footer .sr-btn { min-height: 36px; padding: 6px 12px; }
.reading-room .sr-panel { background: rgb(15 30 39 / 0.9); }
.reading-layout { display: grid; grid-template-columns: minmax(180px, 250px) minmax(0, 1fr); gap: 16px; align-items: start; }
.reading-library, .reading-editor { min-width: 0; padding: 14px; }
.reading-library-head, .reading-document-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.reading-library-head h2, .reading-document-title h2 { margin: 0; font-size: 18px; overflow-wrap: anywhere; }
.reading-library-head span, .reading-document-title p, .reading-no-results { margin: 4px 0; color: #bdcdd4; font-size: 13px; }
.reading-search { position: relative; display: block; margin-block: 12px; }
.reading-search svg { position: absolute; left: 8px; top: 50%; transform: translateY(-50%); color: #bdcdd4; pointer-events: none; }
.reading-search input { padding-inline: 29px 7px; font-size: 13px; }
.reading-list { display: grid; align-content: start; gap: 5px; overflow-y: auto; }
.reading-list { max-height: 55vh; }
.reading-item { display: flex; align-items: center; gap: 6px; min-height: 38px; width: 100%; min-width: 0; padding: 6px 8px; border: 1px solid transparent; border-radius: 7px; background: rgb(255 255 255 / 0.035); color: #fff; text-align: left; cursor: pointer; }
.reading-item svg, .reading-item small { flex-shrink: 0; color: var(--study-room-primary); }
.reading-item span { min-width: 0; flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.reading-item:hover, .reading-item[aria-current='true'] { border-color: var(--study-room-primary); background: color-mix(in srgb, var(--study-room-primary) 10%, transparent); }
.reading-document-head { flex-wrap: wrap; align-items: center; padding-bottom: 10px; }
.reading-progress { display: block; width: 100%; height: 6px; margin-bottom: 12px; border: 0; border-radius: 5px; accent-color: var(--study-room-primary); }
.reading-progress::-webkit-progress-bar { background: rgb(255 255 255 / 0.12); border-radius: 5px; }
.reading-progress::-webkit-progress-value { background: var(--study-room-primary); border-radius: 5px; }
.reading-content-grid { display: grid; gap: 12px; min-width: 0; }
.reading-content-grid.with-directory { grid-template-columns: minmax(190px, 220px) minmax(0, 1fr); }
.reading-directory {
  display: grid;
  min-width: 0;
  max-height: min(64vh, 660px);
  grid-template-rows: auto minmax(0, 1fr);
  gap: 8px;
  padding: 9px;
  overflow: hidden;
  border: 1px solid rgb(198 220 224 / 0.13);
  border-radius: 13px;
  background: linear-gradient(155deg, rgb(24 43 52 / 0.9), rgb(13 29 38 / 0.9));
}
.reading-directory-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 5px 8px; border-bottom: 1px solid rgb(206 226 230 / 0.11); }
.reading-directory-head h3 { display: flex; align-items: center; gap: 7px; margin: 0; color: #e9f0ee; font-size: 13px; }
.reading-directory-head h3 svg { color: var(--study-room-primary); }
.reading-directory-head > span { flex: 0 0 auto; color: #94aab2; font-size: 10px; }
.reading-directory-list { display: grid; min-height: 0; align-content: start; gap: 4px; overflow: auto; padding-right: 2px; scrollbar-color: rgb(160 184 190 / 0.4) transparent; scrollbar-width: thin; }
.reading-directory-item {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 36px;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: #b8c8cd;
  background: rgb(255 255 255 / 0.035);
  text-align: left;
  font-size: 12px;
  line-height: 1.45;
  cursor: pointer;
  transition: 150ms ease;
}
.reading-directory-item.level-1 { padding-inline-start: 9px; color: #eef2ee; font-weight: 680; }
.reading-directory-item.level-2 { padding-inline-start: 16px; }
.reading-directory-item.level-3 { padding-inline-start: 24px; }
.reading-directory-item.level-4 { padding-inline-start: 32px; }
.reading-directory-marker { width: 5px; height: 5px; flex: 0 0 auto; margin-top: 6px; border-radius: 50%; background: #8199a0; }
.reading-directory-label { display: -webkit-box; min-width: 0; overflow: hidden; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.reading-directory-item:hover { border-color: rgb(210 232 232 / 0.14); background: rgb(255 255 255 / 0.075); color: #f2f6f3; }
.reading-directory-item.is-active { border-color: color-mix(in srgb, var(--study-room-primary) 46%, transparent); color: var(--study-room-primary); background: color-mix(in srgb, var(--study-room-primary) 10%, rgb(255 255 255 / 0.03)); }
.reading-directory-item.is-active .reading-directory-marker { background: var(--study-room-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--study-room-primary) 14%, transparent); }
.reading-text {
  --reader-ink: #344044;
  --reader-heading: #49664b;
  height: clamp(260px, 52vh, 560px);
  overflow-y: auto;
  padding: clamp(20px, 3vw, 30px) clamp(18px, 4vw, 48px);
  border: 1px solid #e5dece;
  border-radius: 12px;
  color: var(--reader-ink);
  background: linear-gradient(155deg, #fffdf8 0%, #faf7ef 72%, #f4efe5 100%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.85), 0 10px 24px rgb(4 13 19 / 0.16);
  scrollbar-color: #c7baa4 #f0eadf;
  scrollbar-width: thin;
}
.reading-text::-webkit-scrollbar { width: 10px; }
.reading-text::-webkit-scrollbar-track { border-radius: 999px; background: #f0eadf; }
.reading-text::-webkit-scrollbar-thumb { border: 2px solid #f0eadf; border-radius: 999px; background: #c7baa4; }
.reading-text ::selection { color: #253329; background: #dce9b5; }
.reading-text section { max-width: 72ch; margin-inline: auto; }
.reading-text section + section { margin-top: 30px; }
.reading-text h3 { margin: 0 0 13px; padding-bottom: 8px; border-bottom: 1px solid #e8e0d1; color: var(--reader-heading); font-size: 20px; overflow-wrap: anywhere; }
.reading-markdown-paragraph { margin: 0 0 14px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--reader-ink); font-size: 16px; line-height: 1.9; }
.reading-markdown-list { display: grid; gap: 7px; margin: 10px 0 18px; padding-inline-start: 1.45em; color: var(--reader-ink); font-size: 15px; line-height: 1.8; }
.reading-markdown-list li { padding-inline-start: 3px; }
.reading-figure { display: grid; justify-items: center; gap: 8px; margin: 22px auto; padding: 12px; border: 1px solid #e5dece; border-radius: 11px; background: rgb(255 255 255 / 0.62); }
.reading-figure img { display: block; max-width: 100%; max-height: min(64vh, 560px); object-fit: contain; border-radius: 6px; }
.reading-figure figcaption { max-width: 100%; color: #6b7775; text-align: center; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.reading-image-missing { display: grid; justify-items: center; gap: 7px; width: 100%; padding: 22px 14px; border: 1px dashed #c6b8a6; border-radius: 8px; color: #725c49; background: #f7f0e5; text-align: center; }
.reading-image-missing svg { color: #997b5e; }
.reading-image-missing small { max-width: 100%; color: #897b6b; overflow-wrap: anywhere; }
.reading-attach-image { min-height: 34px; padding: 5px 11px; border: 1px solid #a9b99d; border-radius: 8px; color: #3d6048; background: #fffdf7; font-size: 12px; font-weight: 650; cursor: pointer; }
.reading-quote { margin: 16px 0; padding: 10px 16px; border-inline-start: 3px solid #9daf88; color: #586560; background: rgb(73 102 75 / 0.07); line-height: 1.8; }
.reading-rule { height: 1px; margin: 20px 0; border: 0; background: #e8e0d1; }
.reading-code-block { overflow: auto; margin: 14px 0 18px; padding: 14px 16px; border: 1px solid #2e3c42; border-radius: 9px; color: #e4eceb; background: #1c292e; font: 13px/1.7 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre; }
.reading-text :deep(.reading-inline-code) { padding: 1px 5px; border-radius: 4px; color: #405f48; background: #e8eddf; font: 0.9em ui-monospace, SFMono-Regular, Consolas, monospace; }
.reading-text :deep(.reading-inline-image) { display: inline-block; max-width: min(100%, 620px); max-height: 480px; margin: 7px 0; object-fit: contain; vertical-align: middle; }
.reading-text :deep(.reading-inline-image-missing) { display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px; border-radius: 6px; color: #725c49; background: #f7f0e5; font-size: 13px; }
.reading-text :deep(a) { color: #315d72; text-decoration-color: rgb(49 93 114 / 0.45); text-underline-offset: 3px; }
.reading-notes, .reading-edit-form, .reading-notes label, .reading-edit-form label { display: grid; gap: 8px; font-size: 13px; }
.reading-notes, .reading-edit-form { gap: 12px; }
.reading-notes button { justify-self: start; }
.reading-edit-form textarea, .reading-notes textarea { resize: vertical; line-height: 1.65; }
.reading-footer { display: flex; justify-content: flex-end; margin-block: 10px; }
.reading-confirm, .reading-feedback, .reading-empty { padding: 12px; border-radius: 9px; background: rgb(11 25 33 / 0.9); }
.reading-confirm { margin-bottom: 10px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: #ffc0bf; }
.reading-feedback { margin: 0; color: var(--study-room-primary); }
.reading-feedback.has-error { color: #ffc0bf; }
.reading-empty { display: grid; justify-items: center; gap: 8px; padding-block: 42px; text-align: center; }
.reading-empty svg { color: var(--study-room-primary); }
.reading-empty h2, .reading-empty p { margin: 0; }
.reading-empty p { color: #bdcdd4; }
.reading-room :is(button, article):focus-visible { outline: 2px solid var(--study-room-primary); outline-offset: -2px; }
.reading-room .reading-text:focus-visible { outline: 2px solid #587451; outline-offset: 2px; }
@media (max-width: 900px) {
  .reading-content-grid.with-directory { grid-template-columns: minmax(0, 1fr); }
  .reading-directory { max-height: 210px; }
}
@media (max-width: 640px) {
  .reading-layout { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .reading-list { max-height: 156px; }
  .reading-library, .reading-editor { padding: 10px; }
  .reading-directory { max-height: 180px; padding: 7px; }
  .reading-text { height: clamp(280px, 62vh, 560px); padding: 18px 16px; }
  .reading-text h3 { font-size: 18px; }
  .reading-markdown-paragraph { font-size: 15px; }
}
</style>
