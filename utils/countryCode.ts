/**
 * ISO 3166-1 alpha-2 country-code helpers.
 * Uses the runtime's ICU region-name data to reject unknown two-letter values.
 */
export const normalizeCountryCode = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const code = String(value).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    throw new Error('country_code must be a valid ISO 3166-1 alpha-2 code.');
  }
  const displayName = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
  if (!displayName || displayName === code) {
    throw new Error('country_code must be a valid ISO 3166-1 alpha-2 code.');
  }
  return code;
};

export const isValidCountryCode = (value: unknown): boolean => {
  try {
    return normalizeCountryCode(value) !== undefined;
  } catch {
    return false;
  }
};
