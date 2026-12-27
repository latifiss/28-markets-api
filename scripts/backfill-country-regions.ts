import 'dotenv/config';
import mongoose from 'mongoose';
import { getRegionByCountryCode, normalizeCountryCode } from '../utils/countryRegion';

async function backfillCountryRegions(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required');

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is not available.');

  let scanned = 0;
  let updated = 0;
  let skipped = 0;

  try {
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();

    for (const { name } of collections) {
      const collection = db.collection(name);
      const cursor = collection.find(
        {
          $or: [
            { country_code: { $exists: true, $nin: [null, ''] } },
            { 'about.country_code': { $exists: true, $nin: [null, ''] } },
          ],
        },
        { projection: { country_code: 1, 'about.country_code': 1 } },
      );

      let operations: any[] = [];
      for await (const document of cursor) {
        scanned += 1;
        const nested = Boolean(document.about?.country_code);
        const codeValue = nested ? document.about.country_code : document.country_code;
        try {
          const code = normalizeCountryCode(codeValue);
          const region = getRegionByCountryCode(code);
          operations.push({
            updateOne: {
              filter: { _id: document._id },
              update: nested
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

    console.info('Country region backfill completed', { collections: collections.length, scanned, updated, skipped });
  } finally {
    await mongoose.disconnect();
  }
}

backfillCountryRegions().catch((error) => {
  console.error('Country region backfill failed:', error);
  process.exitCode = 1;
});
