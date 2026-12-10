import { computed, ref } from 'vue'
import { useI18n } from './i18n'

// Preset display timezones. Keep in sync with server/timezones.ts.
export const TIMEZONES = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Australia/Sydney',
  'Pacific/Auckland',
  'Africa/Johannesburg',
] as const

const STORAGE_KEY = 'tz'

function isKnownTimezone(tz: string | null): tz is string {
  return tz != null && (TIMEZONES as readonly string[]).includes(tz)
}

// Site-wide default comes from the admin setting (denormalized on every
// /api/status response); the visitor can override it in the header.
const siteTimezone = ref<string>('UTC')
const override = ref<string>(isKnownTimezone(localStorage.getItem(STORAGE_KEY)) ? localStorage.getItem(STORAGE_KEY)! : '')

const effectiveTimezone = computed(() => override.value || siteTimezone.value || 'UTC')

export function setSiteTimezone(tz: string | undefined | null) {
  siteTimezone.value = isKnownTimezone(tz ?? null) ? tz! : 'UTC'
}

export function setTimezoneOverride(tz: string) {
  if (!tz) {
    override.value = ''
    localStorage.removeItem(STORAGE_KEY)
    return
  }
  if (!isKnownTimezone(tz)) return
  override.value = tz
  localStorage.setItem(STORAGE_KEY, tz)
}

/** "GMT+8"-style offset label for a zone. */
const labelCache = new Map<string, string>()

export function timezoneLabel(tz: string = effectiveTimezone.value): string {
  const cached = labelCache.get(tz)
  if (cached) return cached
  let label = tz
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date())
    label = parts.find((p) => p.type === 'timeZoneName')?.value ?? tz
  } catch { /* unknown zone → show the raw value */ }
  labelCache.set(tz, label)
  return label
}

export function timezoneOptions(): Array<{ value: string; label: string }> {
  return TIMEZONES.map((tz) => ({
    value: tz,
    label: tz === 'UTC' ? 'UTC' : `${tz.replace(/_/g, ' ')} (${timezoneLabel(tz)})`,
  }))
}

function toDate(ts: string | Date): Date {
  if (ts instanceof Date) return ts
  return new Date(ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`)
}

function intlLocale(locale: string): string {
  return locale === 'zh' ? 'zh-CN' : 'en-US'
}

// 60 lights are re-labelled on every render; reuse formatters instead of
// constructing one per light.
const formatterCache = new Map<string, Intl.DateTimeFormat>()

function formatter(locale: string): Intl.DateTimeFormat {
  const key = `${locale}|${effectiveTimezone.value}`
  const cached = formatterCache.get(key)
  if (cached) return cached
  const fmt = new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: effectiveTimezone.value,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  formatterCache.set(key, fmt)
  return fmt
}

/** Absolute timestamp in the effective display timezone, e.g. 2026/12/10 14:32:08. */
export function formatDateTime(ts: string | Date): string {
  const { locale } = useI18n()
  try {
    return formatter(locale.value).format(toDate(ts))
  } catch {
    return String(ts)
  }
}

export function useTimezone() {
  return {
    siteTimezone,
    override,
    effectiveTimezone,
    setSiteTimezone,
    setOverride: setTimezoneOverride,
    label: timezoneLabel,
    options: timezoneOptions,
  }
}
