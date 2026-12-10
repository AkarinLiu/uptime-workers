export type LightLevel = 'up' | 'warn' | 'down' | 'none'

/** Normalized light, shared by the homepage strip and the detail-page strip. */
export interface StripLight {
  level: LightLevel
  from: string
  to: string
  count: number
  failed: number
  /** Pre-formatted second line: status codes or the error message. */
  detail: string
}
