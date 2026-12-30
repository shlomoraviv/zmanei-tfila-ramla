import { badRequest } from './errors';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let data: unknown;
  try {
    data = await request.json();
  } catch {
    throw badRequest('גוף הבקשה אינו JSON תקין');
  }
  if (!isRecord(data)) throw badRequest('גוף הבקשה חייב להיות אובייקט');
  return data;
}

export function reqString(
  value: unknown,
  field: string,
  label: string,
  opts: { min?: number; max?: number } = {},
): string {
  if (typeof value !== 'string') throw badRequest(`יש למלא את השדה "${label}"`, { [field]: 'שדה חובה' });
  const trimmed = value.trim();
  const min = opts.min ?? 1;
  const max = opts.max ?? 500;
  if (trimmed.length < min) {
    throw badRequest(`השדה "${label}" קצר מדי`, { [field]: min <= 1 ? 'שדה חובה' : `יש להזין לפחות ${min} תווים` });
  }
  if (trimmed.length > max) {
    throw badRequest(`השדה "${label}" ארוך מדי (עד ${max} תווים)`, { [field]: `עד ${max} תווים` });
  }
  return trimmed;
}

export function optString(value: unknown, field: string, label: string, max = 500): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw badRequest(`השדה "${label}" אינו תקין`, { [field]: 'ערך לא תקין' });
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`השדה "${label}" ארוך מדי (עד ${max} תווים)`, { [field]: `עד ${max} תווים` });
  return trimmed;
}

export function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return fallback;
}

export function toInt(value: unknown, field: string, label: string, min: number, max: number): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    throw badRequest(`השדה "${label}" חייב להיות מספר שלם`, { [field]: 'מספר שלם בלבד' });
  }
  if (num < min || num > max) {
    throw badRequest(`השדה "${label}" חייב להיות בין ${min} ל־${max}`, { [field]: `טווח תקין: ${min}–${max}` });
  }
  return num;
}

export function toNumber(value: unknown, field: string, label: string, min: number, max: number): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(num)) throw badRequest(`השדה "${label}" חייב להיות מספר`, { [field]: 'מספר בלבד' });
  if (num < min || num > max) {
    throw badRequest(`השדה "${label}" חייב להיות בין ${min} ל־${max}`, { [field]: `טווח תקין: ${min}–${max}` });
  }
  return num;
}

export function isHHMM(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

export function isDateYMD(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 200;
}

export function isIsoDateTime(value: string): boolean {
  if (!value) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms);
}

export function normalizeIsoDateTime(value: unknown, field: string, label: string): string {
  if (typeof value !== 'string' || !isIsoDateTime(value)) {
    throw badRequest(`השדה "${label}" חייב להיות תאריך ושעה תקינים`, { [field]: 'תאריך ושעה לא תקינים' });
  }
  return new Date(value).toISOString();
}

export function slugifyEnglish(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function pickEnum<T extends string>(value: unknown, allowed: readonly T[], field: string, label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw badRequest(`השדה "${label}" אינו תקין`, { [field]: 'ערך לא תקין' });
  }
  return value as T;
}
