// 23 décembre 2026 à 23 h 59, heure de Douala (UTC+1).
export const AUDITION_CLOSES_AT = Date.parse('2026-12-23T22:59:00.000Z');

export function isAuditionClosed(now = Date.now()): boolean {
  return now >= AUDITION_CLOSES_AT;
}
