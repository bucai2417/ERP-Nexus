import { DatePicker, Form, InputNumber, Select, TimePicker } from 'antd';
import dayjs from 'dayjs';
import type { AiTaskScheduleConfig } from '../../services/api';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export const INTERVAL_OPTIONS = [
  { value: 60, unit: 'minutes', count: 1 },
  { value: 300, unit: 'minutes', count: 5 },
  { value: 900, unit: 'minutes', count: 15 },
  { value: 1800, unit: 'minutes', count: 30 },
  { value: 3600, unit: 'hours', count: 1 },
  { value: 7200, unit: 'hours', count: 2 },
  { value: 21600, unit: 'hours', count: 6 },
  { value: 43200, unit: 'hours', count: 12 },
  { value: 86400, unit: 'days', count: 1 },
  { value: 604800, unit: 'weeks', count: 1 },
];

export function describeScheduleConfig(t: Translate, config?: AiTaskScheduleConfig | null): string {
  if (!config) return '—';
  const opt = INTERVAL_OPTIONS.find(o => o.value === config.intervalSeconds);
  if (config.kind === 'INTERVAL') {
    return opt ? t(`auto.aiTask.interval.${opt.unit}`, { n: opt.count }) : t('auto.aiTask.interval.custom', { n: config.intervalSeconds ?? 0 });
  }
  if (config.kind === 'DAILY') return t('auto.aiTask.dailyAt', { time: config.timeOfDay ?? '—' });
  if (config.kind === 'WEEKLY') {
    const days = [...new Set(config.daysOfWeek ?? [])].sort((a, b) => a - b).map(d => WEEKDAY_LABELS[d - 1]).join('、');
    return t('auto.aiTask.weeklyAt', { weeks: `周${days}`, time: config.timeOfDay ?? '—' });
  }
  if (config.kind === 'MONTHLY') return t('auto.aiTask.monthlyAt', { day: config.dayOfMonth ?? 1, time: config.timeOfDay ?? '—' });
  return config.runAt
    ? t('auto.aiTask.onceAt', { time: new Date(config.runAt).toLocaleString('zh-CN', { hour12: false }) })
    : t('auto.aiTask.type.ONE_TIME');
}

export function scheduleConfigFromForm(values: {
  kind: AiTaskScheduleConfig['kind'];
  intervalSeconds?: number;
  timeOfDay?: string | dayjs.Dayjs | null;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  runAt?: string | dayjs.Dayjs | null;
}): AiTaskScheduleConfig {
  const time = values.timeOfDay
    ? (typeof values.timeOfDay === 'string' ? values.timeOfDay : values.timeOfDay.format('HH:mm'))
    : undefined;
  const config: AiTaskScheduleConfig = { kind: values.kind };
  if (values.kind === 'INTERVAL') config.intervalSeconds = Number(values.intervalSeconds ?? 3600);
  if (['DAILY', 'WEEKLY', 'MONTHLY'].includes(values.kind)) config.timeOfDay = time ?? '09:00';
  if (values.kind === 'WEEKLY') config.daysOfWeek = [...new Set(values.daysOfWeek ?? [1])].sort((a, b) => a - b);
  if (values.kind === 'MONTHLY') config.dayOfMonth = Number(values.dayOfMonth ?? 1);
  if (values.kind === 'ONE_TIME') {
    const at = values.runAt
      ? (typeof values.runAt === 'string' ? dayjs(values.runAt) : values.runAt)
      : dayjs().add(1, 'day').hour(9).minute(0);
    config.runAt = at.second(0).millisecond(0).format('YYYY-MM-DDTHH:mm:ssZ');
  }
  return config;
}

export function scheduleFormValues(config?: AiTaskScheduleConfig | null) {
  return {
    kind: config?.kind ?? 'DAILY',
    intervalSeconds: config?.intervalSeconds ?? 3600,
    timeOfDay: config?.timeOfDay ? dayjs(config.timeOfDay, 'HH:mm') : dayjs('09:00', 'HH:mm'),
    daysOfWeek: config?.daysOfWeek ?? [1, 2, 3, 4, 5],
    dayOfMonth: config?.dayOfMonth ?? 1,
    runAt: config?.runAt ? dayjs(config.runAt) : dayjs().add(1, 'day').hour(9).minute(0),
  };
}

function parseTimeOfDay(text: string): string | null {
  const m = text.match(/(上午|下午|晚上|中午|早上|凌晨)?\s*(\d{1,2})\s*[点时:：]\s*(半|\d{1,2}\s*分?)?/);
  if (!m) return null;
  let hour = Number(m[2]);
  if (hour > 23) return null;
  const period = m[1] ?? '';
  if (['下午', '晚上', '中午'].includes(period) && hour < 12) hour += 12;
  if (['上午', '早上', '凌晨'].includes(period) && hour === 12) hour = 0;
  const minuteText = m[3] ?? '';
  const minute = minuteText === '半' ? 30 : minuteText ? Number(minuteText.replace(/\D/g, '')) : 0;
  if (minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 从员工自然语言描述中预填频率；仅作为表单默认值，用户确认后才提交。 */
export function inferScheduleFromText(text: string): AiTaskScheduleConfig {
  const time = parseTimeOfDay(text) ?? '09:00';
  const interval = text.match(/每\s*(\d+)\s*(分钟|分|小时|时|天|日|周)/);
  if (interval) {
    const n = Number(interval[1]);
    const unit = interval[2];
    const factor = unit.startsWith('分') ? 60 : unit.startsWith('小') || unit === '时' ? 3600 : unit === '周' ? 604800 : 86400;
    const seconds = Math.min(2592000, Math.max(60, n * factor));
    return { kind: 'INTERVAL', intervalSeconds: seconds };
  }
  const monthly = text.match(/每月\s*(\d{1,2})\s*[号日]?/);
  if (monthly) {
    const day = Number(monthly[1]);
    if (day >= 1 && day <= 31) return { kind: 'MONTHLY', dayOfMonth: day, timeOfDay: time };
  }
  const range = text.match(/(周一|星期一|每周一).*?(周五|星期五)/);
  if (range || /工作日/.test(text)) {
    return { kind: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5], timeOfDay: time };
  }
  const weekdayMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const days = [...new Set(
    [...text.matchAll(/(?:每)?周([一二三四五六日天])/g)].map(m => weekdayMap[m[1]]).filter(Boolean),
  )].sort((a, b) => a - b);
  if (days.length) return { kind: 'WEEKLY', daysOfWeek: days, timeOfDay: time };
  if (/单次|只执行一次|明天|后天|今天/.test(text)) {
    const target = dayjs().add(/后天/.test(text) ? 2 : /明天/.test(text) ? 1 : 0, 'day');
    const [h, mi] = time.split(':').map(Number);
    return { kind: 'ONE_TIME', runAt: target.hour(h).minute(mi).second(0).millisecond(0).format('YYYY-MM-DDTHH:mm:ssZ') };
  }
  return { kind: 'DAILY', timeOfDay: time };
}

export function AiScheduleFields({ t, kind }: { t: Translate; kind: AiTaskScheduleConfig['kind'] }) {
  return (
    <>
      <Form.Item label={t('auto.aiTask.frequency')} name="kind" rules={[{ required: true }]}>
        <Select
          options={[
            { value: 'DAILY', label: t('auto.aiTask.type.DAILY') },
            { value: 'WEEKLY', label: t('auto.aiTask.type.WEEKLY') },
            { value: 'MONTHLY', label: t('auto.aiTask.type.MONTHLY') },
            { value: 'INTERVAL', label: t('auto.aiTask.type.INTERVAL') },
            { value: 'ONE_TIME', label: t('auto.aiTask.type.ONE_TIME') },
          ]}
        />
      </Form.Item>
      {kind === 'INTERVAL' && (
        <Form.Item label={t('auto.aiTask.repeatEvery')} name="intervalSeconds" rules={[{ required: true }]}>
          <Select options={INTERVAL_OPTIONS.map(o => ({ value: o.value, label: t(`auto.aiTask.interval.${o.unit}`, { n: o.count }) }))} />
        </Form.Item>
      )}
      {['DAILY', 'WEEKLY', 'MONTHLY'].includes(kind) && (
        <Form.Item label={t('auto.aiTask.timeOfDay')} name="timeOfDay" rules={[{ required: true }]}>
          <TimePicker format="HH:mm" style={{ width: '100%' }} />
        </Form.Item>
      )}
      {kind === 'WEEKLY' && (
        <Form.Item label={t('auto.aiTask.daysOfWeek')} name="daysOfWeek" rules={[{ required: true, type: 'array', min: 1 }]}>
          <Select
            mode="multiple"
            allowClear={false}
            options={WEEKDAY_LABELS.map((_, i) => ({ value: i + 1, label: t('auto.aiTask.weekday.' + (i + 1)) }))}
          />
        </Form.Item>
      )}
      {kind === 'MONTHLY' && (
        <Form.Item label={t('auto.aiTask.dayOfMonth')} name="dayOfMonth" rules={[{ required: true }]} extra={t('auto.aiTask.dayOfMonthHint')}>
          <InputNumber min={1} max={31} style={{ width: '100%' }} addonAfter={t('auto.aiTask.daySuffix')} />
        </Form.Item>
      )}
      {kind === 'ONE_TIME' && (
        <Form.Item label={t('auto.aiTask.runAt')} name="runAt" rules={[{ required: true }]}>
          <DatePicker showTime format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} />
        </Form.Item>
      )}
    </>
  );
}
