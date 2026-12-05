import { onBeforeUnmount, onMounted, ref } from 'vue';

import { dateKeyOf, todayKey } from './study-room-store';
import type { StudyRoomCalendarEvent } from './study-room-types';

const DAY_MS = 86_400_000;

export const holidaySources: Readonly<Record<string, string>> = {
  '2026': 'https://www.beijing.gov.cn/cs/gncs/zcwj/202603/t20260327_4568275.html',
  '2027': 'https://www.shyp.gov.cn/shypq/xwzx-gwyxx/20261123/517288.html',
};

const holidays = [
  ['元旦', '2026-01-01', '2026-01-03'],
  ['春节', '2026-02-15', '2026-02-23'],
  ['清明节', '2026-04-04', '2026-04-06'],
  ['劳动节', '2026-05-01', '2026-05-05'],
  ['端午节', '2026-06-19', '2026-06-21'],
  ['中秋节', '2026-09-25', '2026-09-27'],
  ['国庆节', '2026-10-01', '2026-10-07'],
  ['元旦', '2027-01-01', '2027-01-03'],
  ['春节', '2027-02-05', '2027-02-13'],
  ['清明节', '2027-04-03', '2027-04-05'],
  ['劳动节', '2027-05-01', '2027-05-05'],
  ['端午节', '2027-06-09', '2027-06-09'],
  ['中秋节', '2027-09-15', '2027-09-15'],
  ['国庆节', '2027-10-01', '2027-10-07'],
] as const;

const workdays = new Set([
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
  '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09',
]);

export function holidayOn(date: string) {
  return holidays.find(([, start, end]) => start <= date && date <= end);
}

export function isMakeupWorkday(date: string) {
  return workdays.has(date);
}

export function calendarMonthDays(month: string) {
  const [year = 0, monthNumber = 1] = month.split('-').map(Number);
  const first = new Date(2000, 0, 1, 12);
  first.setFullYear(year, monthNumber - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const end = new Date(first);
  end.setMonth(end.getMonth() + 1, 0);
  const cellCount = Math.ceil((offset + end.getDate()) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(first);
    date.setDate(index - offset + 1);
    return { key: dateKeyOf(date), day: date.getDate(), inMonth: date.getMonth() === first.getMonth() };
  });
}

export function daysUntil(date: string, from: string) {
  return (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
}

export function countdownLabel(days: number) {
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return `还有 ${days} 天`;
}

export function nextCalendarEvents(events: StudyRoomCalendarEvent[], today: string) {
  return events
    .filter((event) => event.date >= today)
    .map((event) => ({ ...event, days: daysUntil(event.date, today) }))
    .sort((a, b) => a.days - b.days || a.title.localeCompare(b.title, 'zh-CN'));
}

export function useCalendarToday() {
  const today = ref(todayKey());
  const update = () => { today.value = todayKey(); };
  let clock: ReturnType<typeof setInterval>;
  onMounted(() => {
    clock = setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
  });
  onBeforeUnmount(() => {
    clearInterval(clock);
    document.removeEventListener('visibilitychange', update);
  });
  return today;
}
