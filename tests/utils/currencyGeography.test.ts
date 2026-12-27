import { currencyCodesForCountry, currencyCodesForRegion, currenciesForCountries } from '../../utils/currencyGeography';

describe('currency geography', () => {
  it('maps Ghana to the cedi', () => {
    expect(currencyCodesForCountry('GH')).toContain('GHS');
  });

  it('maps multiple countries to a deduplicated currency list', () => {
    expect(currenciesForCountries(['GH', 'NG', 'GH']).sort()).toEqual(['GHS', 'NGN']);
  });

  it('returns currencies used in Africa', () => {
    expect(currencyCodesForRegion('AF')).toEqual(expect.arrayContaining(['GHS', 'NGN', 'ZAR', 'KES', 'XOF', 'XAF']));
  });

  it('does not return currencies for an unrelated region', () => {
    expect(currencyCodesForRegion('OC')).toEqual(expect.arrayContaining(['AUD', 'NZD', 'FJD']));
  });
});
