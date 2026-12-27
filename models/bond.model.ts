import './strictUpdateValidation';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import { isValidCountryCode } from '../utils/countryCode';
import mongoose, { Document, Schema } from 'mongoose';

export interface IYieldHistoryEntry {
  date: Date;
  yield: number;
  percentage_change?: number;
}

export interface IBond extends Document {
  code: string; name: string; country: string; country_code?: string; region?: string; issuer: string; category: string;
  yield: number; percentage_change: number; monthly_change?: number; yearly_change?: number;
  previous_yield?: number; highest_yield?: number; lowest_yield?: number;
  price?: number | null; coupon?: number | null; maturity_date?: Date | null;
  term_to_maturity: string; maturity_days?: number; maturity_years?: number;
  maturity_bucket: 'bill' | 'short_term' | 'medium_term' | 'long_term' | 'ultra_long_term';
  yield_history: IYieldHistoryEntry[]; last_updated: Date; createdAt: Date; updatedAt: Date;
}

const yieldHistorySchema = new Schema<IYieldHistoryEntry>({
  date: { type: Date, required: true },
  yield: { type: Number, required: true },
  percentage_change: { type: Number },
}, { _id: true });

const bondSchema = new Schema<IBond>({
  code: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
  name: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true, index: true },
  country_code: { type: String, trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
  issuer: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true, index: true },
  // Negative yields are valid market observations in some jurisdictions.
  yield: { type: Number, required: true },
  percentage_change: { type: Number, default: 0 },
  monthly_change: { type: Number },
  yearly_change: { type: Number },
  previous_yield: { type: Number },
  highest_yield: { type: Number },
  lowest_yield: { type: Number },
  price: { type: Number, default: null },
  coupon: { type: Number, default: null },
  maturity_date: { type: Date, default: null },
  term_to_maturity: { type: String, required: true, trim: true, uppercase: true, index: true },
  maturity_days: { type: Number, min: 0 },
  maturity_years: { type: Number, min: 0 },
  maturity_bucket: { type: String, enum: ['bill','short_term','medium_term','long_term','ultra_long_term'], required: true, index: true },
  yield_history: { type: [yieldHistorySchema], default: [] },
  last_updated: { type: Date, default: Date.now, index: true },
}, { timestamps: true, versionKey: false });

bondSchema.plugin(countryRegionPlugin);
bondSchema.index({ country_code: 1, term_to_maturity: 1 });
bondSchema.index({ country: 1, term_to_maturity: 1 });
bondSchema.index({ country: 1, category: 1 });
bondSchema.index({ yield: -1 });
bondSchema.index({ 'yield_history.date': -1 });

export default mongoose.model<IBond>('Bond', bondSchema);
