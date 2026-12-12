/**
 * Relative time beside absolute time.
 *
 * A quota card used to say `08-13 14:30` and leave the arithmetic to the
 * reader. The absolute instant is what you need to plan around; the relative
 * one ("in 11 days") is what you need to *react* to. Showing both costs one
 * short span and removes the mental subtraction, so every date on a card now
 * carries its own countdown.
 *
 * Pure and clock-free — `nowMs` is always passed in, so every case is directly
 * testable and the caller decides how often it ticks (see `useNow`).
 */

import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

export interface RelativeTimeParts {
  /** Signed magnitude: positive is future, negative is past. */
  value: number;
  unit: 'day' | 'hour' | 'minute';
}

/**
 * Coarsest unit that still describes the gap, with a signed magnitude.
 *
 * Signed on purpose: the earlier timeline-local version clamped with
 * `Math.max(0, …)`, so a credit that expired last week read "in 1 minute" —
 * technically monotonic, actively misleading.
 *
 * Truncated, not rounded up, for two reasons. It is the ordinary countdown
 * convention ("2 hours left" holds from 2:59 down to 2:00), and rounding up
 * crosses the unit thresholds: `DAY_MS - 1` picks the hour unit and then
 * ceils to "24 hours", `HOUR_MS - 1` to "60 minutes". For a deadline it also
 * errs in the safe direction — never claiming more time than remains.
 *
 * Sub-minute gaps floor to a magnitude of 1 so nothing renders "in 0 minutes".
 */
export function relativeTimeParts(targetMs: number, nowMs: number): RelativeTimeParts {
  const delta = targetMs - nowMs;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);

  if (abs >= DAY_MS) return { value: sign * Math.floor(abs / DAY_MS), unit: 'day' };
  if (abs >= HOUR_MS) return { value: sign * Math.floor(abs / HOUR_MS), unit: 'hour' };
  return { value: sign * Math.max(1, Math.floor(abs / MINUTE_MS)), unit: 'minute' };
}

/**
 * Formatters are cached per locale: this runs once per quota row per minute,
 * and constructing an Intl formatter is the expensive part.
 */
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeFormatter(locale?: string): Intl.RelativeTimeFormat {
  const key = locale ?? '';
  const cached = relativeFormatters.get(key);
  if (cached) return cached;

  let formatter: Intl.RelativeTimeFormat;
  try {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
  } catch {
    // An unexpected `resolvedLanguage` throws RangeError rather than falling
    // back on its own. A countdown in the wrong language beats no card at all.
    formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' });
  }
  relativeFormatters.set(key, formatter);
  return formatter;
}

/** Localized relative phrase, e.g. `in 11 days` / `11 天后` / `11 days ago`. */
export function formatRelativeInstant(
  targetMs: number,
  nowMs: number,
  locale: string | undefined
): string {
  const { value, unit } = relativeTimeParts(targetMs, nowMs);
  return getRelativeFormatter(locale).format(value, unit);
}

export type InstantShape = 'dateTime' | 'date' | 'time';

const DATE_PARTS = { month: '2-digit', day: '2-digit' } as const;
const TIME_PARTS = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
const INSTANT_SHAPES: Record<InstantShape, Intl.DateTimeFormatOptions> = {
  dateTime: { ...DATE_PARTS, ...TIME_PARTS },
  date: DATE_PARTS,
  time: TIME_PARTS,
};

const instantFormatters = new Map<string, Intl.DateTimeFormat>();

function getInstantFormatter(locale: string | undefined, shape: InstantShape) {
  const key = `${locale ?? ''}|${shape}`;
  const cached = instantFormatters.get(key);
  if (cached) return cached;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(locale, INSTANT_SHAPES[shape]);
  } catch {
    formatter = new Intl.DateTimeFormat(undefined, INSTANT_SHAPES[shape]);
  }
  instantFormatters.set(key, formatter);
  return formatter;
}

export function formatInstantShort(
  ms: number,
  locale: string | undefined,
  shape: InstantShape = 'dateTime'
): string {
  if (!Number.isFinite(ms)) return '-';
  return getInstantFormatter(locale, shape).format(ms);
}

export interface ResetDisplay {
  absolute: string;
  /** Null when no usable instant was available — render the absolute half alone. */
  relative: string | null;
}

export function buildResetDisplay(
  fallbackLabel: string | undefined | null,
  atMs: number | undefined | null,
  nowMs: number,
  locale: string | undefined
): ResetDisplay | null {
  if (typeof atMs === 'number' && Number.isFinite(atMs)) {
    return {
      absolute: formatInstantShort(atMs, locale),
      relative: formatRelativeInstant(atMs, nowMs, locale),
    };
  }
  const label = fallbackLabel?.trim();
  return label && label !== '-' ? { absolute: label, relative: null } : null;
}
