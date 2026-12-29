import { aiTaskScheduleConfigSchema, type AiTaskScheduleConfig } from '@nexus/shared';

export type { AiTaskScheduleConfig };

export const DEFAULT_TIMEZONE_OFFSET_MINUTES = 480;
const MAX_LOOKAHEAD_DAYS = 5 * 366;

function localParts(date: Date, offsetMinutes: number) {
  const local = new Date(date.getTime() + offsetMinutes * 60_000);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    weekday: local.getUTCDay() === 0 ? 7 : local.getUTCDay(),
  };
}

function toUtc(localEpochMs: number, offsetMinutes: number): Date {
  return new Date(localEpochMs - offsetMinutes * 60_000);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function atLocalDate(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day);
}

/** 计算严格晚于 after 的下一次执行时间；按配置时区偏移换算为 UTC 语义。 */
export function nextScheduledAt(input: AiTaskScheduleConfig | unknown, after = new Date()): Date {
  const config = aiTaskScheduleConfigSchema.parse(input);
  const offset = config.timeZoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES;

  if (config.kind === 'INTERVAL') {
    const seconds = config.intervalSeconds!;
    return new Date(after.getTime() + seconds * 1000);
  }
  if (config.kind === 'ONE_TIME') {
    const at = new Date(config.runAt!);
    if (!Number.isFinite(at.getTime()) || at.getTime() <= after.getTime()) {
      throw new Error('单次执行时间必须晚于当前时间');
    }
    return at;
  }

  const [hour, minute] = config.timeOfDay!.split(':').map(Number);
  const cursor = localParts(after, offset);
  let dayEpoch = atLocalDate(cursor.year, cursor.month, cursor.day);
  const limitEpoch = dayEpoch + MAX_LOOKAHEAD_DAYS * 86_400_000;

  while (dayEpoch <= limitEpoch) {
    const d = new Date(dayEpoch);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const weekday = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    const candidate = toUtc(dayEpoch + hour * 3_600_000 + minute * 60_000, offset);

    const dayOk = config.kind === 'DAILY'
      || (config.kind === 'WEEKLY' && config.daysOfWeek!.includes(weekday))
      || (config.kind === 'MONTHLY' && Math.min(config.dayOfMonth!, daysInMonth(year, month)) === day);
    if (dayOk && candidate.getTime() > after.getTime()) return candidate;
    dayEpoch += 86_400_000;
  }
  throw new Error('无法计算后续执行时间，请检查频率设置');
}

export function describeSchedule(config: AiTaskScheduleConfig): string {
  const time = config.timeOfDay ?? '';
  if (config.kind === 'INTERVAL') {
    const s = config.intervalSeconds ?? 0;
    if (s >= 86400 && s % 86400 === 0) return `每 ${s / 86400} 天`;
    if (s >= 3600 && s % 3600 === 0) return `每 ${s / 3600} 小时`;
    if (s >= 60 && s % 60 === 0) return `每 ${s / 60} 分钟`;
    return `每 ${s} 秒`;
  }
  if (config.kind === 'DAILY') return `每天 ${time}`;
  if (config.kind === 'WEEKLY') {
    const names = ['一', '二', '三', '四', '五', '六', '日'];
    const days = [...new Set(config.daysOfWeek ?? [])].sort((a, b) => a - b).map(d => names[d - 1]).join('、');
    return `每周${days} ${time}`;
  }
  if (config.kind === 'MONTHLY') return `每月 ${config.dayOfMonth} 日 ${time}`;
  return config.runAt ? `单次 ${new Date(config.runAt).toISOString()}` : '单次';
}

export function previewScheduledRuns(input: AiTaskScheduleConfig | unknown, from = new Date(), count = 5): string[] {
  const config = aiTaskScheduleConfigSchema.parse(input);
  const result: string[] = [];
  let cursor = from;
  for (let i = 0; i < count; i++) {
    cursor = nextScheduledAt(config, cursor);
    result.push(cursor.toISOString());
  }
  return result;
}
