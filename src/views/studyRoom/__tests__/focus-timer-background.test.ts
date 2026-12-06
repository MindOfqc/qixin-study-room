import { createApp, nextTick, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reminder = vi.hoisted(() => ({
  armReminder: vi.fn(),
  cancelReminder: vi.fn(),
  claimReminderFire: vi.fn(() => true),
  hasArmedReminder: vi.fn(() => true),
  initReminderEngine: vi.fn(),
  playCloudVoice: vi.fn(() => false),
  playReminderNow: vi.fn(),
  prepareCloudVoice: vi.fn(async () => true),
  showReminderNotification: vi.fn(),
  speakReminder: vi.fn(),
  unlockReminderAudio: vi.fn(),
}));

vi.mock('../focus-reminder-engine', () => reminder);
vi.mock('../focus-reminder-prefs', () => ({
  loadReminderPrefs: () => ({
    enabled: true, sound: 'bell', useVoice: true, voiceSource: 'browser',
    text: '休息一下', useNotification: false,
  }),
}));
vi.mock('../study-room-state-store', () => ({
  useStudyRoomState: () => ({ state: ref({ focus_sessions: [] }) }),
  scheduleSaveStudyRoom: vi.fn(),
}));
vi.mock('#/components/IconifyIcon.vue', () => ({ default: { template: '<span />' } }));

import FocusTimer from '../FocusTimer.vue';

describe('计时器后台提醒', () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof createApp>;
  let hidden: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(FocusTimer, { focusMinutes: 1 });
    app.mount(host);
  });

  afterEach(() => {
    app.unmount();
    host.remove();
    hidden.mockRestore();
    vi.useRealTimers();
  });

  it('切换标签页后保留排程，回到页面时不重复排程', async () => {
    host.querySelector<HTMLButtonElement>('[aria-label="开始"]')!.click();
    await nextTick();
    expect(reminder.armReminder).toHaveBeenCalledTimes(1);
    reminder.cancelReminder.mockClear();
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reminder.cancelReminder).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reminder.armReminder).toHaveBeenCalledTimes(1);
  });

  it('后台定时器先到点时补播提示音和语音', async () => {
    reminder.hasArmedReminder.mockReturnValue(false);
    host.querySelector<HTMLButtonElement>('[aria-label="开始"]')!.click();
    await nextTick();
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(60_000);
    expect(reminder.playReminderNow).toHaveBeenCalledWith('bell');
    expect(reminder.speakReminder).toHaveBeenCalledWith('休息一下', expect.any(Object));
    reminder.hasArmedReminder.mockReturnValue(true);
  });
});
