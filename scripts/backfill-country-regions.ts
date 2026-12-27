import 'dotenv/config';
import mongoose from 'mongoose';
import Bond from '../models/bond.model';
import ETF from '../models/etfs.model';
import MutualFund from '../models/mutualFunds.model';
import Index from '../models/indice.model';
import { EconomicObservation } from '../models/local.model';
import { Profile } from '../models/stocks.model';
import {
  GDPGrowthQuarterly, GDPGrowthAnnual, GovernmentGDPValue, InterestRate, InflationRate,
  UnemploymentRate, BalanceOfTrade, GovernmentDebtToGDP, GovernmentDebtValue,
  GovernmentBudgetValue, GovernmentRevenues, FiscalExpenditure, GovernmentSpending,
} from '../models/economic.model';
import {
  getCountryCodeByName,
  getRegionByCountryCode,
  normalizeCountryCode,
} from '../utils/countryRegion';

const TARGET_MODELS = [
  Bond, ETF, MutualFund, Index, EconomicObservation, Profile,
  GDPGrowthQuarterly, GDPGrowthAnnual, GovernmentGDPValue, InterestRate, InflationRate,
  UnemploymentRate, BalanceOfTrade, GovernmentDebtToGDP, GovernmentDebtValue,
  GovernmentBudgetValue, GovernmentRevenues, FiscalExpenditure, GovernmentSpending,
];
const TARGET_COLLECTIONS = [...new Set(TARGET_MODELS.map((model: any) => model.collection.name))];

async function backfillCountryRegions(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required');

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is not available.');

  let scanned = 0;
  let updated = 0;
  let skipped = 0;
  const availableCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name),
  );

  try {
    for (const name of TARGET_COLLECTIONS) {
      if (!availableCollections.has(name)) continue;
      const collection = db.collection(name);
      const isProfile = name === 'profiles';
      const cursor = collection.find(
        isProfile
          ? {
              $or: [
                { 'about.country_code': { $exists: true, $nin: [null, ''] } },
                { 'about.country': { $exists: true, $nin: [null, ''] } },
              ],
            }
          : {
              $or: [
                { country_code: { $exists: true, $nin: [null, ''] } },
                { country: { $exists: true, $nin: [null, ''] } },
              ],
            },
        {
          projection: isProfile
            ? { 'about.country_code': 1, 'about.country': 1 }
            : { country_code: 1, country: 1 },
        },
      );

      let operations: any[] = [];
      for await (const document of cursor) {
        scanned += 1;
        const countryData = isProfile ? document.about || {} : document;
        try {
          const rawCode = countryData.country_code;
          const code = rawCode
            ? normalizeCountryCode(rawCode)
            : getCountryCodeByName(countryData.country);

          if (!code) {
            skipped += 1;
            continue;
          }

          const region = getRegionByCountryCode(code);
          operations.push({
            updateOne: {
              filter: { _id: document._id },
              update: isProfile
                ? { $set: { 'about.country_code': code, 'about.region': region } }
                : { $set: { country_code: code, region } },
            },
          });
        } catch (error) {
          skipped += 1;
          console.warn(`Skipped ${name}/${String(document._id)}: ${(error as Error).message}`);
        }

        if (operations.length >= 500) {
          const result = await collection.bulkWrite(operations, { ordered: false });
          updated += result.modifiedCount;
          operations = [];
        }
      }

      if (operations.length) {
        const result = await collection.bulkWrite(operations, { ordered: false });
        updated += result.modifiedCount;
      }
    }

    console.info('Country region backfill completed', {
      collections: TARGET_COLLECTIONS.length,
      scanned,
      updated,
      skipped,
    });
  } finally {
    await mongoose.disconnect();
  }
}

backfillCountryRegions().catch((error) => {
  console.error('Country region backfill failed:', error);
  process.exitCode = 1;
});
