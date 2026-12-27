import {
  deriveCountryRegion,
  ISO_COUNTRY_CODES,
  getCountryCodeByName,
  getRegionByCountryCode,
  isValidRegionCode,
  normalizeCountryCode,
  normalizeRegionCode,
} from '../../utils/countryRegion';

describe('country region reference', () => {
  it('contains all 249 ISO 3166-1 alpha-2 codes', () => {
    expect(ISO_COUNTRY_CODES.size).toBe(249);
  });
  it.each([
    ['GH', 'AF'],
    ['NG', 'AF'],
    ['ZA', 'AF'],
    ['US', 'NA'],
    ['CA', 'NA'],
    ['GB', 'EU'],
    ['DE', 'EU'],
    ['IN', 'AS'],
    ['CN', 'AS'],
    ['AU', 'OC'],
    ['BR', 'SA'],
  ])('maps %s to %s', (countryCode, region) => {
    expect(getRegionByCountryCode(countryCode)).toBe(region);
  });

  it('assigns regions to ISO territories outside the main country lists', () => {
    expect(getRegionByCountryCode('BV')).toBe('SA');
    expect(getRegionByCountryCode('GS')).toBe('SA');
    expect(getRegionByCountryCode('IO')).toBe('AF');
    expect(getRegionByCountryCode('PN')).toBe('OC');
    expect(getRegionByCountryCode('UM')).toBe('OC');
  });

  it('resolves country names for legacy data migration', () => {
    expect(getCountryCodeByName('Ghana')).toBe('GH');
    expect(getCountryCodeByName('United States')).toBe('US');
    expect(getCountryCodeByName('UK')).toBe('GB');
    expect(getCountryCodeByName('Not a country')).toBeUndefined();
  });

  it('normalizes country and region codes', () => {
    expect(normalizeCountryCode(' gh ')).toBe('GH');
    expect(normalizeRegionCode('af')).toBe('AF');
    expect(isValidRegionCode('NA')).toBe(true);
    expect(isValidRegionCode('XX')).toBe(false);
  });

  it('rejects invalid ISO country codes', () => {
    expect(() => normalizeCountryCode('GHA')).toThrow(/ISO 3166-1/);
    expect(() => getRegionByCountryCode('ZZ')).toThrow(/ISO 3166-1/);
  });

  it('does not assign a market region to Antarctica', () => {
    expect(normalizeCountryCode('AQ')).toBe('AQ');
    expect(() => getRegionByCountryCode('AQ')).toThrow(/No market region/);
  });

  it('overwrites client-supplied region using country_code', () => {
    expect(deriveCountryRegion({ country_code: 'gh', region: 'EU', name: 'Ghana' })).toEqual({
      country_code: 'GH',
      region: 'AF',
      name: 'Ghana',
    });
  });

  it('removes region when no country code is supplied', () => {
    expect(deriveCountryRegion({ country: 'Ghana', region: 'EU' })).toEqual({ country: 'Ghana' });
  });
});
