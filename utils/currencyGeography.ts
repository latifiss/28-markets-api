import { REGION_CODES, getRegionByCountryCode, type RegionCode } from './countryRegion';

/** ISO 4217 currency codes mapped to countries that use them. */
export const CURRENCY_COUNTRIES: Record<string, string[]> = {
  USD: ['US','EC','SV','PA','TL','FM','MH','PW','BQ','VG','TC'],
  EUR: ['AD','AT','BE','CY','DE','EE','ES','FI','FR','GR','HR','IE','IT','LT','LU','LV','MC','MT','NL','PT','SI','SK','SM','VA','ME','XK'],
  GBP: ['GB'],
  GHS: ['GH'], NGN: ['NG'], ZAR: ['ZA','LS','NA','SZ'], KES: ['KE'], UGX: ['UG'],
  TZS: ['TZ'], RWF: ['RW'], XOF: ['BJ','BF','CI','GW','ML','NE','SN','TG'],
  XAF: ['CM','CF','TD','CG','GQ','GA'], MAD: ['MA'], EGP: ['EG'], DZD: ['DZ'],
  TND: ['TN'], LYD: ['LY'], ETB: ['ET'], SOS: ['SO'], SDG: ['SD'], SSP: ['SS'],
  INR: ['IN'], PKR: ['PK'], BDT: ['BD'], LKR: ['LK'], NPR: ['NP'], CNY: ['CN'],
  JPY: ['JP'], KRW: ['KR'], HKD: ['HK'], TWD: ['TW'], SGD: ['SG'], MYR: ['MY'],
  THB: ['TH'], IDR: ['ID'], PHP: ['PH'], VND: ['VN'], AUD: ['AU','KI','NR','TV'],
  NZD: ['NZ'], FJD: ['FJ'], CAD: ['CA'], MXN: ['MX'], BRL: ['BR'], ARS: ['AR'],
  CLP: ['CL'], COP: ['CO'], PEN: ['PE'], UYU: ['UY'], CHF: ['CH','LI'],
  SEK: ['SE'], NOK: ['NO'], DKK: ['DK','GL','FO'], PLN: ['PL'], CZK: ['CZ'],
  HUF: ['HU'], RON: ['RO'], BGN: ['BG'], TRY: ['TR'], RUB: ['RU'],
  UAH: ['UA'], ILS: ['IL'], SAR: ['SA'], AED: ['AE'], QAR: ['QA'], KWD: ['KW'],
  BHD: ['BH'], OMR: ['OM'], JOD: ['JO'], IRR: ['IR'], IQD: ['IQ'],
  XCD: ['AG','DM','GD','KN','LC','VC'], BSD: ['BS'], BBD: ['BB'], JMD: ['JM'],
  DOP: ['DO'], CRC: ['CR'], GTQ: ['GT'], PAB: ['PA'], UAH: ['UA'],
};

const COUNTRY_CURRENCY = new Map<string, string>();
for (const [currency, countries] of Object.entries(CURRENCY_COUNTRIES)) {
  for (const country of countries) COUNTRY_CURRENCY.set(country, currency);
}

export const currencyCodesForCountry = (countryCode: string): string[] =>
  Object.entries(CURRENCY_COUNTRIES).filter(([, countries]) => countries.includes(countryCode)).map(([currency]) => currency);

export const currencyCodesForRegion = (region: RegionCode): string[] => {
  const currencies = new Set<string>();
  for (const code of COUNTRY_CURRENCY.keys()) {
    try { if (getRegionByCountryCode(code) === region) currencies.add(COUNTRY_CURRENCY.get(code)!); } catch {}
  }
  return [...currencies];
};

export const currenciesForCountries = (countryCodes: string[]): string[] =>
  [...new Set(countryCodes.flatMap(currencyCodesForCountry))];

export const supportedCurrencyCodes = Object.keys(CURRENCY_COUNTRIES);
