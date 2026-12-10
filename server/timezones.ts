// Preset display timezones. Keep in sync with src/composables/timezone.ts.
export const TIMEZONES = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Kolkata",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "Africa/Johannesburg",
] as const;

export const DEFAULT_TIMEZONE = "UTC";

export function isValidTimezone(tz: string): boolean {
  return (TIMEZONES as readonly string[]).includes(tz);
}
