import { describe, expect, it } from 'vitest';
import { describeSchedule, nextScheduledAt, previewScheduledRuns } from '../src/modules/ai/scheduled-task/schedule';
import { aiTaskScheduleConfigSchema } from '@nexus/shared';

describe('AI 定时任务结构化频率', () => {
  it('严格校验五种频率，拒绝未知字段与非法取值', () => {
    expect(() => aiTaskScheduleConfigSchema.parse({ kind: 'DAILY', timeOfDay: '09:00' })).not.toThrow();
    expect(() => aiTaskScheduleConfigSchema.parse({ kind: 'WEEKLY', timeOfDay: '09:00', daysOfWeek: [1, 5] })).not.toThrow();
    expect(() => aiTaskScheduleConfigSchema.parse({ kind: 'MONTHLY', timeOfDay: '09:00', dayOfMonth: 31 })).not.toThrow();
    expect(() => aiTaskScheduleConfigSchema.parse({ kind: 'INTERVAL', intervalSeconds: 3600 })).not.toThrow();
    expect(() => aiTaskScheduleConfigSchema.parse({ kind: 'ONE_TIME', runAt: '2026-12-30T09:00:00+08:00' })).not.toThrow();
    for (const bad of [
      { kind: 'DAILY' }, { kind: 'DAILY', timeOfDay: '9:00' }, { kind: 'DAILY', timeOfDay: '24:00' },
      { kind: 'WEEKLY', timeOfDay: '09:00' }, { kind: 'WEEKLY', timeOfDay: '09:00', daysOfWeek: [8] },
      { kind: 'MONTHLY', timeOfDay: '09:00' }, { kind: 'MONTHLY', timeOfDay: '09:00', dayOfMonth: 32 },
      { kind: 'INTERVAL' }, { kind: 'INTERVAL', intervalSeconds: 30 }, { kind: 'ONE_TIME' },
      { kind: 'CRON', cronExpr: '0 9 * * *' },
    ]) {
      expect(() => aiTaskScheduleConfigSchema.parse(bad)).toThrow();
    }
  });

  it('每天按指定本地时间计算下一次执行并预览 5 次', () => {
    const config = { kind: 'DAILY' as const, timeOfDay: '09:00', timeZoneOffsetMinutes: 480 };
    const from = new Date('2026-12-28T00:59:00.000Z');
    expect(nextScheduledAt(config, from).toISOString()).toBe('2026-12-28T01:00:00.000Z');
    const preview = previewScheduledRuns(config, from, 5);
    expect(preview).toHaveLength(5);
    expect(preview[0]).toBe('2026-12-28T01:00:00.000Z');
    expect(preview[1]).toBe('2026-12-29T01:00:00.000Z');
    expect(new Set(preview).size).toBe(5);
  });

  it('每周指定日：按 1=周一 ... 7=周日 语义', () => {
    const config = { kind: 'WEEKLY' as const, timeOfDay: '10:30', daysOfWeek: [1, 5], timeZoneOffsetMinutes: 480 };
    const from = new Date('2026-12-28T02:00:00.000Z');
    expect(nextScheduledAt(config, from).toISOString()).toBe('2026-12-28T02:30:00.000Z');
    expect(describeSchedule(config)).toContain('10:30');
  });

  it('每月指定日：31 号在短月自动落到当月最后一天', () => {
    const config = { kind: 'MONTHLY' as const, timeOfDay: '08:00', dayOfMonth: 31, timeZoneOffsetMinutes: 480 };
    const from = new Date('2026-01-31T01:00:00.000Z');
    expect(nextScheduledAt(config, from).toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(nextScheduledAt(config, new Date('2026-02-28T00:00:00.000Z')).toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('按间隔与单次执行严格晚于当前时间', () => {
    const from = new Date('2026-12-28T01:00:00.000Z');
    expect(nextScheduledAt({ kind: 'INTERVAL', intervalSeconds: 900 }, from).toISOString()).toBe('2026-12-28T01:15:00.000Z');
    expect(nextScheduledAt({ kind: 'ONE_TIME', runAt: '2026-12-28T02:00:00.000Z' }, from).toISOString()).toBe('2026-12-28T02:00:00.000Z');
    expect(() => nextScheduledAt({ kind: 'ONE_TIME', runAt: '2026-12-28T00:00:00.000Z' }, from)).toThrow();
  });
});
