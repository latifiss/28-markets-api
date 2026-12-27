import { Schema } from 'mongoose';
import { getRegionByCountryCode, normalizeCountryCode } from './countryRegion';

/**
 * Adds a derived region field to schemas that store country_code.
 * Covers document validation and common query update operations. Ingestion
 * controllers should also call deriveCountryRegion() before bulk writes.
 */
export const countryRegionPlugin = (schema: Schema): void => {
  if (!schema.path('country_code')) return;

  if (!schema.path('region')) {
    schema.add({ region: { type: String, enum: ['AF', 'NA', 'SA', 'EU', 'AS', 'OC'], index: true } });
  }

  schema.pre('validate', function (next) {
    const document = this as any;
    try {
      const code = normalizeCountryCode(document.country_code);
      if (!code) {
        document.region = undefined;
      } else {
        document.country_code = code;
        document.region = getRegionByCountryCode(code);
      }
      next();
    } catch (error) {
      next(error as Error);
    }
  });

  const deriveUpdate = function (this: any, next: (error?: Error) => void) {
    try {
      const update = this.getUpdate() || {};
      const target = update.$set || update;
      if (Object.prototype.hasOwnProperty.call(target, 'country_code')) {
        const code = normalizeCountryCode(target.country_code);
        target.country_code = code;
        target.region = code ? getRegionByCountryCode(code) : undefined;
      } else {
        delete target.region;
      }
      if (update.$set) update.$set = target;
      this.setUpdate(update);
      next();
    } catch (error) {
      next(error as Error);
    }
  };

  schema.pre('findOneAndUpdate', deriveUpdate);
  schema.pre('updateOne', deriveUpdate);
  schema.pre('updateMany', deriveUpdate);
};
