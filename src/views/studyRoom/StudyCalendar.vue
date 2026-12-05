<script setup lang="ts">
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  Flower2,
  Moon,
  PartyPopper,
  Plus,
  Sailboat,
  Sparkles,
  Star,
  Sun,
} from 'lucide-vue-next';
import { computed, nextTick, ref, type Component } from 'vue';

import {
  calendarMonthDays, countdownLabel, holidayOn, holidaySources, isMakeupWorkday, nextCalendarEvents,
} from './study-calendar';
import { fitsStudyRoomSync, scheduleSaveStudyRoom, useStudyRoomState } from './study-room-state-store';
import { dateKeyOf, isDateKey } from './study-room-store';
import type { StudyRoomCalendarEvent } from './study-room-types';

const props = defineProps<{ today: string }>();
const { state } = useStudyRoomState();
const month = ref(props.today.slice(0, 7));
const selected = ref(props.today);
const editing = ref(false);
const editingId = ref('');
const eventDate = ref('');
const title = ref('');
const note = ref('');
const reminderDays = ref(7);
const titleInput = ref<HTMLInputElement>();
const calendarGrid = ref<HTMLElement>();
const deletingId = ref('');
const message = ref('');
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const leadTimes = [0, 1, 3, 7, 14, 30];

interface HolidayDecoration {
  icon: Component;
  color: string;
  shortLabel: string;
}

const holidayDecorations: Record<string, HolidayDecoration> = {
  元旦: { icon: Sparkles, color: '#f3d47b', shortLabel: '元旦' },
  春节: { icon: PartyPopper, color: '#ff9f8b', shortLabel: '新春' },
  清明节: { icon: Flower2, color: '#9fd5b3', shortLabel: '清明' },
  劳动节: { icon: Sun, color: '#ffc47e', shortLabel: '劳动' },
  端午节: { icon: Sailboat, color: '#8dd4bd', shortLabel: '端午' },
  中秋节: { icon: Moon, color: '#c3adff', shortLabel: '中秋' },
  国庆节: { icon: Flag, color: '#ff9292', shortLabel: '国庆' },
};

function decorationFor(name?: string): HolidayDecoration {
  return name ? holidayDecorations[name] ?? { icon: CalendarDays, color: '#d7ef83', shortLabel: name } : {
    icon: CalendarDays,
    color: '#d7ef83',
    shortLabel: '',
  };
}

const events = computed(() => state.value.calendar_events ?? []);
const eventIndex = computed(() => {
  const byDate = new Map<string, StudyRoomCalendarEvent[]>();
  for (const event of events.value) {
    const list = byDate.get(event.date) ?? [];
    list.push(event);
    byDate.set(event.date, list);
  }
  return byDate;
});
const monthTitle = computed(() => {
  const [year, number] = month.value.split('-');
  return `${year} 年 ${Number(number)} 月`;
});
const days = computed(() => calendarMonthDays(month.value).map((day) => ({
  ...day,
  holiday: holidayOn(day.key),
  workday: isMakeupWorkday(day.key),
  weekend: [0, 6].includes(new Date(`${day.key}T12:00:00`).getDay()),
  events: eventIndex.value.get(day.key) ?? [],
})));
const monthHolidayCount = computed(() => new Set(
  days.value.filter((day) => day.inMonth && day.holiday).map((day) => day.holiday?.[0]),
).size);
const monthEventCount = computed(() => events.value.filter((event) => event.date.startsWith(month.value)).length);
const selectedDateMeta = computed(() => {
  const [year, monthNumber, day] = selected.value.split('-');
  const date = new Date(`${selected.value}T12:00:00`);
  return {
    yearMonth: `${year} 年 ${Number(monthNumber)} 月`,
    day: Number(day),
    weekday: `周${weekdays[(date.getDay() + 6) % 7]}`,
  };
});
const selectedEvents = computed(() => eventIndex.value.get(selected.value) ?? []);
const selectedHoliday = computed(() => holidayOn(selected.value));
const upcoming = computed(() => nextCalendarEvents(events.value, props.today));
const source = computed(() => holidaySources[month.value.slice(0, 4)]);

function chooseDay(date: string) {
  selected.value = date;
  month.value = date.slice(0, 7);
  editing.value = false;
  deletingId.value = '';
  message.value = '';
}

function changeMonth(offset: number) {
  const [year = 0, number = 1] = month.value.split('-').map(Number);
  const next = new Date(year, number - 1 + offset, 1, 12);
  const key = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
  chooseDay(key === props.today.slice(0, 7) ? props.today : `${key}-01`);
}

function editEvent(event?: StudyRoomCalendarEvent) {
  deletingId.value = '';
  message.value = '';
  editingId.value = event?.id ?? '';
  eventDate.value = event?.date ?? selected.value;
  title.value = event?.title ?? '';
  note.value = event?.note ?? '';
  reminderDays.value = event?.reminderDays ?? 7;
  editing.value = true;
  void nextTick(() => titleInput.value?.focus());
}

function moveDateFocus(event: KeyboardEvent, key: string) {
  const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  const offset = offsets[event.key];
  if (!offset) return;
  event.preventDefault();
  const date = new Date(`${key}T12:00:00`);
  date.setDate(date.getDate() + offset);
  const next = dateKeyOf(date);
  chooseDay(next);
  void nextTick(() => calendarGrid.value?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus());
}

function saveEvent() {
  if (!title.value.trim()) {
    message.value = '请输入日期名称';
    titleInput.value?.focus();
    return;
  }
  if (!isDateKey(eventDate.value)) {
    message.value = '请选择有效日期';
    return;
  }
  const eventId = editingId.value;
  if (!eventId && events.value.length >= 500) {
    message.value = '已达 500 个特殊日期的上限';
    return;
  }
  const event = {
    id: eventId || `event-${crypto.randomUUID()}`,
    date: eventDate.value,
    title: title.value.trim(),
    note: note.value.trim(),
    reminderDays: reminderDays.value,
  };
  const next = eventId
    ? events.value.map((item) => item.id === eventId ? event : item)
    : [...events.value, event];
  if (!fitsStudyRoomSync({ ...state.value, calendar_events: next })) {
    message.value = '自习室数据已接近存储上限，请缩短备注后重试。';
    return;
  }
  state.value.calendar_events = next;
  scheduleSaveStudyRoom();
  chooseDay(event.date);
  message.value = '日期已保存';
}

function removeEvent(id: string) {
  state.value.calendar_events = events.value.filter((event) => event.id !== id);
  scheduleSaveStudyRoom();
  deletingId.value = '';
  message.value = '日期已删除';
}
</script>

<template>
  <div class="study-room-extension study-calendar">
    <div class="sr-ext-header">
      <div><h1>日历</h1><p class="subtitle">查看节假日，记下考试、生日和其他重要日子。</p></div>
    </div>

    <div class="calendar-layout">
      <section class="sr-panel calendar-board" aria-label="月历">
        <div class="calendar-toolbar">
          <div class="calendar-month-heading">
            <h2 aria-live="polite">{{ monthTitle }}</h2>
            <p>{{ monthHolidayCount }} 个节假日 <span aria-hidden="true">·</span> {{ monthEventCount }} 个特别日期</p>
          </div>
          <div class="calendar-controls">
            <button type="button" class="sr-btn sr-btn--ghost" @click="chooseDay(today)">今天</button>
            <button type="button" class="calendar-arrow" aria-label="上个月" @click="changeMonth(-1)"><ChevronLeft :size="20" /></button>
            <button type="button" class="calendar-arrow" aria-label="下个月" @click="changeMonth(1)"><ChevronRight :size="20" /></button>
          </div>
        </div>

        <div ref="calendarGrid" class="calendar-grid">
          <span v-for="(day, index) in weekdays" :key="day" class="calendar-weekday" :class="{ weekend: index > 4 }">周{{ day }}</span>
          <button v-for="day in days" :key="day.key" type="button" class="calendar-day"
            :data-date="day.key" :tabindex="day.key === selected ? 0 : -1"
            :class="{ 'other-month': !day.inMonth, 'has-holiday': day.holiday, 'has-event': day.events.length, weekend: day.weekend }"
            :style="day.holiday ? { '--holiday-accent': decorationFor(day.holiday[0]).color } : undefined"
            :aria-current="day.key === today ? 'date' : undefined" :aria-pressed="day.key === selected"
            :aria-label="[day.key, day.holiday?.[0], day.workday ? '调休上班' : '', ...day.events.map(event => event.title)].filter(Boolean).join('，')"
            @click="chooseDay(day.key)" @keydown="moveDateFocus($event, day.key)">
            <span class="calendar-day-top">
              <span class="calendar-number">{{ day.day }}</span>
              <span v-if="day.holiday" class="holiday-decoration" aria-hidden="true">
                <component :is="decorationFor(day.holiday[0]).icon" :size="17" stroke-width="2" />
              </span>
              <span v-else-if="day.workday" class="calendar-tag work-tag">班</span>
            </span>
            <span v-if="day.holiday" class="calendar-holiday">
              <span>{{ decorationFor(day.holiday[0]).shortLabel }}</span>
              <small>放假</small>
            </span>
            <span v-if="day.events.length" class="calendar-event"><Star :size="12" aria-hidden="true" /><span>{{ day.events[0]?.title }}</span><small v-if="day.events.length > 1">+{{ day.events.length - 1 }}</small></span>
          </button>
        </div>

        <div class="calendar-legend">
          <span><span class="calendar-tag holiday-tag">休</span> 放假</span>
          <span><span class="calendar-tag work-tag">班</span> 调休上班</span>
          <span><Star :size="13" class="calendar-personal" aria-hidden="true" /> 特殊日期</span>
          <a v-if="source" :href="source" target="_blank" rel="noopener noreferrer">中国大陆节假日安排</a>
          <span v-else>该年份暂未收录放假安排</span>
        </div>
      </section>

      <aside class="calendar-sidebar">
        <section class="sr-panel calendar-detail" aria-labelledby="selected-day">
          <div class="calendar-selected-head">
            <div class="calendar-selected-date" :class="{ 'is-holiday': selectedHoliday }"
              :style="selectedHoliday ? { '--holiday-accent': decorationFor(selectedHoliday[0]).color } : undefined">
              <span class="calendar-selected-art" aria-hidden="true">
                <component :is="selectedHoliday ? decorationFor(selectedHoliday[0]).icon : CalendarDays" :size="22" stroke-width="1.8" />
              </span>
              <span class="calendar-selected-copy">
                <span class="calendar-selected-month">{{ selectedDateMeta.yearMonth }}</span>
                <h2 id="selected-day"><time :datetime="selected">{{ selectedDateMeta.day }}</time><span>{{ selectedDateMeta.weekday }}</span></h2>
              </span>
            </div>
            <button v-if="!editing" type="button" class="sr-btn calendar-add-button" @click="editEvent()"><Plus :size="16" /> 标记日程</button>
          </div>
          <div v-if="selectedHoliday" class="selected-holiday" :style="{ '--holiday-accent': decorationFor(selectedHoliday[0]).color }">
            <component :is="decorationFor(selectedHoliday[0]).icon" :size="17" aria-hidden="true" />
            <span><strong>{{ selectedHoliday[0] }}</strong><small>假期 · {{ selectedHoliday[1].slice(5) }} 至 {{ selectedHoliday[2].slice(5) }}</small></span>
          </div>
          <p v-else-if="isMakeupWorkday(selected)" class="work-text">调休上班</p>

          <form v-if="editing" class="calendar-form" @submit.prevent="saveEvent">
            <label>名称<input ref="titleInput" v-model="title" class="sr-input" maxlength="80" required placeholder="例如：英语考试" /></label>
            <label>日期<input v-model="eventDate" type="date" class="sr-input" required /></label>
            <label>备注<textarea v-model="note" class="sr-input" maxlength="500" rows="2" /></label>
            <label>站内提醒<select v-model.number="reminderDays" class="sr-input"><option v-for="daysBefore in leadTimes" :key="daysBefore" :value="daysBefore">{{ daysBefore ? `提前 ${daysBefore} 天` : '当天提醒' }}</option></select></label>
            <div class="calendar-controls"><button type="submit" class="sr-btn">保存</button><button type="button" class="sr-btn sr-btn--ghost" @click="editing = false; message = ''">取消</button></div>
          </form>
          <p v-else-if="!selectedEvents.length && !selectedHoliday && !isMakeupWorkday(selected)" class="calendar-muted">这一天还没有标记。</p>

          <ul v-if="selectedEvents.length" class="calendar-list">
            <li v-for="event in selectedEvents" :key="event.id" class="calendar-list-item">
              <strong><Star :size="14" class="calendar-personal" /> {{ event.title }}</strong>
              <p v-if="event.note" class="calendar-muted">{{ event.note }}</p>
              <p class="calendar-muted">{{ event.reminderDays ? `提前 ${event.reminderDays} 天提醒` : '当天提醒' }}</p>
              <div v-if="deletingId === event.id" class="calendar-controls">
                <button type="button" class="calendar-text-button danger" @click="removeEvent(event.id)">确认删除</button>
                <button type="button" class="calendar-text-button" @click="deletingId = ''">取消</button>
              </div>
              <div v-else-if="!editing" class="calendar-controls">
                <button type="button" class="calendar-text-button" @click="editEvent(event)">编辑</button>
                <button type="button" class="calendar-text-button danger" @click="deletingId = event.id">删除</button>
              </div>
            </li>
          </ul>
          <p v-if="message" class="calendar-feedback" role="status">{{ message }}</p>
        </section>

        <section class="sr-panel calendar-detail" aria-labelledby="calendar-reminders">
          <div class="calendar-section-head">
            <h2 id="calendar-reminders"><Bell :size="17" /> 即将到来</h2>
          </div>
          <p v-if="!upcoming.length" class="calendar-muted">标记特殊日期后，即可在这里查看倒计时。</p>
          <ul v-else class="calendar-list upcoming-list">
            <li v-for="event in upcoming" :key="event.id">
              <button type="button" class="upcoming-event" @click="chooseDay(event.date)">
                <span class="upcoming-date"><small>{{ Number(event.date.slice(5, 7)) }}月</small><strong>{{ Number(event.date.slice(-2)) }}</strong></span>
                <span class="upcoming-copy"><strong>{{ event.title }}</strong><time :datetime="event.date">{{ event.date }}</time></span>
                <span class="countdown" :class="{ due: event.days <= event.reminderDays }">{{ countdownLabel(event.days) }}</span>
              </button>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.study-calendar {
  display: grid;
  gap: 16px;
}

.study-calendar .sr-ext-header {
  text-shadow: 0 1px 8px #091923;
}

.calendar-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 310px);
  align-items: start;
  gap: 16px;
}

.study-calendar .sr-panel {
  border-color: rgb(202 227 230 / 0.16);
  background: linear-gradient(145deg, rgb(17 36 47 / 0.96), rgb(9 24 34 / 0.94));
  box-shadow: 0 18px 44px rgb(3 12 18 / 0.24);
}

.calendar-board,
.calendar-detail {
  min-width: 0;
  padding: 18px;
}

.calendar-board {
  border-radius: 18px;
}

.calendar-toolbar,
.calendar-section-head,
.calendar-selected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.calendar-toolbar {
  margin-bottom: 16px;
}

.calendar-month-heading h2,
.calendar-section-head h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: #f5f8f7;
  font-size: 19px;
  font-weight: 720;
  letter-spacing: 0.01em;
}

.calendar-month-heading p {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 5px 0 0;
  color: #9db2bb;
  font-size: 12px;
}

.calendar-month-heading p span {
  color: #6e8993;
}

.calendar-controls {
  display: flex;
  align-items: center;
  gap: 7px;
}

.calendar-controls .sr-btn,
.calendar-add-button {
  min-height: 38px;
  padding: 7px 13px;
  white-space: nowrap;
}

.calendar-arrow {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 1px solid rgb(210 230 234 / 0.17);
  border-radius: 10px;
  color: #d8e5e8;
  background: rgb(255 255 255 / 0.055);
  cursor: pointer;
  transition: 160ms ease;
}

.calendar-arrow:hover,
.upcoming-event:hover {
  border-color: color-mix(in srgb, var(--study-room-primary) 70%, transparent);
  background: rgb(255 255 255 / 0.09);
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  overflow: hidden;
  border: 1px solid rgb(205 226 231 / 0.14);
  border-radius: 13px;
  background: rgb(6 18 27 / 0.34);
}

.calendar-weekday {
  padding: 10px 6px;
  border-bottom: 1px solid rgb(205 226 231 / 0.15);
  color: #a9bec5;
  background: rgb(255 255 255 / 0.035);
  text-align: center;
  font-size: 11px;
  font-weight: 650;
}

.calendar-weekday.weekend {
  color: #d1baca;
}

.calendar-day {
  position: relative;
  display: flex;
  min-width: 0;
  min-height: 82px;
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  padding: 8px 9px;
  border: 0;
  border-right: 1px solid rgb(205 226 231 / 0.1);
  border-bottom: 1px solid rgb(205 226 231 / 0.1);
  border-radius: 0;
  color: #eff4f4;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 150ms ease, box-shadow 150ms ease;
}

.calendar-day:nth-child(7n + 14) {
  border-right: 0;
}

.calendar-day:nth-last-child(-n + 7) {
  border-bottom: 0;
}

.calendar-day.weekend:not(.other-month) {
  background-color: rgb(205 173 202 / 0.025);
}

.calendar-day:hover {
  background-color: rgb(255 255 255 / 0.07);
}

.calendar-day.has-holiday {
  background-image: radial-gradient(
    circle at 100% 0,
    color-mix(in srgb, var(--holiday-accent) 15%, transparent),
    transparent 72%
  );
}

.calendar-day.other-month {
  color: #81949c;
  background-color: rgb(0 0 0 / 0.08);
}

.calendar-day[aria-pressed='true'] {
  z-index: 1;
  border-radius: 8px;
  background-color: color-mix(in srgb, var(--study-room-primary) 11%, #122b35);
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--study-room-primary) 80%, transparent);
}

.calendar-day-top {
  display: flex;
  width: 100%;
  min-height: 26px;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.calendar-number {
  display: grid;
  min-width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 50%;
  color: inherit;
  font-size: 13px;
  font-weight: 560;
  font-variant-numeric: tabular-nums;
}

.calendar-day[aria-current='date'] .calendar-number {
  color: #10211a;
  background: var(--study-room-primary);
  font-weight: 800;
  box-shadow: 0 2px 10px color-mix(in srgb, var(--study-room-primary) 24%, transparent);
}

.holiday-decoration {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid color-mix(in srgb, var(--holiday-accent) 32%, transparent);
  border-radius: 9px;
  color: var(--holiday-accent);
  background: color-mix(in srgb, var(--holiday-accent) 11%, rgb(5 16 24 / 0.35));
}

.calendar-tag {
  display: inline-grid;
  min-width: 20px;
  height: 18px;
  place-items: center;
  padding-inline: 4px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 750;
  line-height: 1;
}

.holiday-tag {
  color: #ffe4c6;
  background: rgb(161 89 62 / 0.3);
}

.work-tag {
  color: #b9dff0;
  background: rgb(67 137 168 / 0.26);
}

.calendar-holiday {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--holiday-accent);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.35;
}

.calendar-holiday small {
  color: color-mix(in srgb, var(--holiday-accent) 72%, white);
  font-size: 10px;
  font-weight: 500;
}

.calendar-event {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 4px;
  color: #dfcaff;
  font-size: 11px;
  line-height: 1.4;
}

.calendar-event svg {
  flex: 0 0 auto;
}

.calendar-event span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.calendar-event small {
  margin-left: auto;
}

.calendar-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px 15px;
  margin-top: 14px;
  color: #a9bec5;
  font-size: 11px;
}

.calendar-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.calendar-personal {
  color: #d7baff;
}

.calendar-legend a {
  color: #c2dadd;
  text-decoration: underline;
  text-decoration-color: rgb(194 218 221 / 0.45);
  text-underline-offset: 3px;
}

.calendar-sidebar {
  position: sticky;
  top: 12px;
  display: grid;
  gap: 14px;
}

.calendar-detail {
  padding: 17px;
  border-radius: 16px;
}

.calendar-selected-head {
  align-items: center;
}

.calendar-selected-date {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 11px;
}

.calendar-selected-art {
  display: grid;
  width: 48px;
  height: 48px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid rgb(218 237 237 / 0.12);
  border-radius: 14px;
  color: var(--study-room-primary);
  background: rgb(255 255 255 / 0.055);
}

.calendar-selected-date.is-holiday .calendar-selected-art {
  border-color: color-mix(in srgb, var(--holiday-accent) 38%, transparent);
  color: var(--holiday-accent);
  background: color-mix(in srgb, var(--holiday-accent) 12%, transparent);
}

.calendar-selected-copy {
  display: grid;
  gap: 2px;
}

.calendar-selected-month {
  color: #a9bec5;
  font-size: 11px;
}

.calendar-selected-copy h2 {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin: 0;
}

.calendar-selected-copy time {
  color: #f4f8f6;
  font-size: 25px;
  font-weight: 760;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.calendar-selected-copy h2 span {
  color: #9fb5bc;
  font-size: 12px;
  font-weight: 500;
}

.calendar-add-button {
  flex: 0 0 auto;
}

.selected-holiday {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 15px;
  padding: 10px 11px;
  border: 1px solid color-mix(in srgb, var(--holiday-accent) 25%, transparent);
  border-radius: 10px;
  color: var(--holiday-accent);
  background: color-mix(in srgb, var(--holiday-accent) 8%, transparent);
}

.selected-holiday > span {
  display: grid;
  gap: 2px;
}

.selected-holiday strong {
  color: #f3f5f1;
  font-size: 13px;
}

.selected-holiday small {
  color: #b2c0c4;
  font-size: 11px;
}

.calendar-section-head h2 {
  font-size: 15px;
}

.calendar-sidebar,
.calendar-form,
.calendar-list {
  display: grid;
  gap: 10px;
}

.calendar-list {
  list-style: none;
  padding: 0;
  margin: 10px 0 0;
}

.calendar-list-item {
  min-width: 0;
  padding: 10px 0 0;
  border-top: 1px solid rgb(218 237 237 / 0.11);
  overflow-wrap: anywhere;
}

.calendar-list-item strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #f1e9ff;
  font-size: 13px;
}

.calendar-muted,
.work-text,
.calendar-feedback {
  margin: 8px 0 0;
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.55;
}

.calendar-muted {
  color: #aebfc5;
  white-space: pre-wrap;
}

.work-text {
  color: #b9dff0;
}

.calendar-feedback {
  color: var(--study-room-primary);
}

.calendar-form {
  margin-top: 14px;
}

.calendar-form label {
  display: grid;
  gap: 6px;
  color: #dce7e8;
  font-size: 12px;
}

.calendar-form :is(select, input[type='date']) {
  color-scheme: dark;
}

.calendar-form textarea {
  resize: vertical;
}

.calendar-text-button {
  min-height: 34px;
  margin-top: 8px;
  padding: 3px 9px;
  border: 1px solid rgb(218 237 237 / 0.15);
  border-radius: 8px;
  color: #dce7e8;
  background: rgb(255 255 255 / 0.045);
  cursor: pointer;
}

.calendar-text-button.danger {
  color: #ffc0bf;
}

.upcoming-list {
  max-height: 350px;
  overflow: auto;
}

.upcoming-event {
  display: grid;
  width: 100%;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 8px;
  border: 1px solid rgb(218 237 237 / 0.11);
  border-radius: 11px;
  color: inherit;
  background: rgb(255 255 255 / 0.035);
  text-align: left;
  cursor: pointer;
  transition: 160ms ease;
}

.upcoming-date {
  display: grid;
  width: 42px;
  height: 46px;
  place-content: center;
  border-radius: 9px;
  color: var(--study-room-primary);
  background: color-mix(in srgb, var(--study-room-primary) 11%, transparent);
  text-align: center;
}

.upcoming-date small {
  font-size: 10px;
}

.upcoming-date strong {
  font-size: 17px;
  line-height: 1.1;
}

.upcoming-copy {
  min-width: 0;
}

.upcoming-copy strong {
  display: block;
  overflow: hidden;
  color: #edf3f1;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.upcoming-copy time {
  display: block;
  margin-top: 3px;
  color: #9eb1b8;
  font-size: 10px;
}

.countdown {
  padding: 5px 7px;
  border-radius: 999px;
  color: #bbcad0;
  background: rgb(255 255 255 / 0.055);
  font-size: 10px;
  white-space: nowrap;
}

.countdown.due {
  color: #10211a;
  background: var(--study-room-primary);
  font-weight: 750;
}

.study-calendar :is(button, a):focus-visible {
  outline: 2px solid var(--study-room-primary);
  outline-offset: 2px;
}

@media (max-width: 900px) {
  .calendar-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .calendar-sidebar {
    position: static;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 620px) {
  .calendar-board,
  .calendar-detail {
    padding: 12px;
  }

  .calendar-grid {
    border-radius: 11px;
  }

  .calendar-day {
    min-height: 70px;
    gap: 3px;
    padding: 5px;
  }

  .calendar-number {
    min-width: 23px;
    height: 23px;
    font-size: 12px;
  }

  .holiday-decoration {
    width: 23px;
    height: 23px;
    border-radius: 7px;
  }

  .calendar-holiday small,
  .calendar-event span,
  .calendar-event small {
    display: none;
  }

  .calendar-holiday {
    font-size: 10px;
  }

  .calendar-sidebar {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 390px) {
  .calendar-month-heading h2 {
    font-size: 17px;
  }

  .calendar-weekday {
    padding-inline: 2px;
    font-size: 10px;
  }

  .calendar-day {
    min-height: 62px;
    padding: 4px 3px;
  }

  .calendar-selected-head {
    align-items: flex-start;
  }

  .calendar-add-button {
    width: 100%;
  }
}
</style>
