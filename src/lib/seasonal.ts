/**
 * Seasonal festive flag.
 * Set CHRISTMAS_OVERRIDE = false to turn off Christmas touches manually at any time.
 * Leave as null to auto-enable between December 20 and January 2 (inclusive).
 */
export const CHRISTMAS_OVERRIDE: boolean | null = null;

export function isChristmasSeason(date = new Date()): boolean {
  if (CHRISTMAS_OVERRIDE !== null) return CHRISTMAS_OVERRIDE;
  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  const day = date.getDate();
  return (month === 11 && day >= 20) || (month === 0 && day <= 2);
}

export const CHRISTMAS_MODE = isChristmasSeason();
