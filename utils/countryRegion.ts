/**
 * ISO 3166-1 alpha-2 country-to-continent reference.
 * Region values are stable API codes: AF, NA, SA, EU, AS and OC.
 * AQ (Antarctica) is a valid ISO territory code but intentionally has no market region.
 */
export const REGION_CODES = ['AF', 'NA', 'SA', 'EU', 'AS', 'OC'] as const;
export type RegionCode = typeof REGION_CODES[number];

const COUNTRY_CODES_BY_REGION: Record<RegionCode, string[]> = {
  AF: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW IO TF'.split(' '),
  NA: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI'.split(' '),
  SA: 'AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE'.split(' '),
  EU: 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA'.split(' '),
  AS: 'AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE'.split(' '),
  OC: 'AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS'.split(' '),
};

const countryToRegion = new Map<string, RegionCode>();
for (const region of REGION_CODES) {
  for (const code of COUNTRY_CODES_BY_REGION[region]) countryToRegion.set(code, region);
}

// All ISO alpha-2 codes, including territories not assigned to one of the six market regions.
export const ISO_COUNTRY_CODES: ReadonlySet<string> = new Set(
  [...countryToRegion.keys(), 'AQ', 'BV', 'GS', 'HM', 'IO', 'PN', 'TF', 'UM']
);

export const normalizeCountryCode = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const code = String(value).trim().toUpperCase();
  if (!ISO_COUNTRY_CODES.has(code)) {
    throw new Error('country_code must be a valid ISO 3166-1 alpha-2 code.');
  }
  return code;
};

const countryDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryCodeByName = new Map<string, string>(
  [...ISO_COUNTRY_CODES].map((code) => [countryDisplayNames.of(code)?.toLowerCase() || '', code]),
);

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  'uk': 'GB',
  'u.k.': 'GB',
  'united kingdom': 'GB',
  'usa': 'US',
  'u.s.a.': 'US',
  'united states of america': 'US',
  'uae': 'AE',
  'south korea': 'KR',
  'north korea': 'KP',
  'russia': 'RU',
  'iran': 'IR',
  'syria': 'SY',
  'laos': 'LA',
  'vietnam': 'VN',
  'bolivia': 'BO',
  'tanzania': 'TZ',
  'moldova': 'MD',
  'venezuela': 'VE',
  'brunei': 'BN',
  'taiwan': 'TW',
  'ivory coast': 'CI',
  'cote d’ivoire': 'CI',
  "cote d'ivoire": 'CI',
  'cape verde': 'CV',
  'swaziland': 'SZ',
  'macedonia': 'MK',
  'burma': 'MM',
};

export const getCountryCodeByName = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const name = String(value).trim().toLowerCase();
  const code = COUNTRY_NAME_ALIASES[name] || countryCodeByName.get(name);
  return code ? normalizeCountryCode(code) : undefined;
};

export const isValidCountryCode = (value: unknown): boolean => {
  try {
    return normalizeCountryCode(value) !== undefined;
  } catch {
    return false;
  }
};

export const getRegionByCountryCode = (value: unknown): RegionCode | undefined => {
  const code = normalizeCountryCode(value);
  if (!code) return undefined;
  const region = countryToRegion.get(code);
  if (!region) throw new Error(`No market region is assigned to country code "${code}".`);
  return region;
};

export const isValidRegionCode = (value: unknown): value is RegionCode =>
  typeof value === 'string' && REGION_CODES.includes(value.toUpperCase() as RegionCode);

export const normalizeRegionCode = (value: unknown): RegionCode | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const region = String(value).trim().toUpperCase();
  if (!isValidRegionCode(region)) throw new Error('region must be one of AF, NA, SA, EU, AS or OC.');
  return region as RegionCode;
};

export const deriveCountryRegion = <T extends Record<string, any>>(record: T): T & { country_code?: string; region?: RegionCode } => {
  const countryCode = normalizeCountryCode(record.country_code);
  if (!countryCode) {
    const result = { ...record };
    delete result.region;
    return result as T & { country_code?: string; region?: RegionCode };
  }
  return { ...record, country_code: countryCode, region: getRegionByCountryCode(countryCode) };
};
