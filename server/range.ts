export interface RangeConf {
  modifier: string;
  /** seconds per bucket; null = return raw checks (no aggregation) */
  bucket: number | null;
}

export const RANGE_CONF: Record<string, RangeConf> = {
  "1h": { modifier: "-1 hours", bucket: null },
  "6h": { modifier: "-6 hours", bucket: null },
  "24h": { modifier: "-24 hours", bucket: null },
  "7d": { modifier: "-7 days", bucket: 3600 },
  "30d": { modifier: "-30 days", bucket: 86400 },
};

export function parseRange(range: string | null): RangeConf | null {
  if (!range) return null;
  return RANGE_CONF[range] ?? null;
}

export interface StripConf {
  modifier: string;
  /** seconds per bucket; fixed widths keep every range at <= 60 lights */
  bucket: number;
}

// Separate from RANGE_CONF because 1h/6h/24h return raw rows there (up to 1440
// per monitor). The homepage renders every enabled monitor at once, so it
// always needs server-side aggregation.
export const STRIP_CONF: Record<string, StripConf> = {
  "1h": { modifier: "-1 hours", bucket: 60 },
  "6h": { modifier: "-6 hours", bucket: 360 },
  "24h": { modifier: "-24 hours", bucket: 1440 },
  "7d": { modifier: "-7 days", bucket: 10800 },
  "30d": { modifier: "-30 days", bucket: 43200 },
};

export const DEFAULT_STRIP_RANGE = "24h";

export function parseStripRange(range: string | null): StripConf {
  if (range) {
    const conf = STRIP_CONF[range];
    if (conf) return conf;
  }
  return STRIP_CONF[DEFAULT_STRIP_RANGE]!;
}
