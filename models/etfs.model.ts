import './strictUpdateValidation';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import { isValidCountryCode } from '../utils/countryCode';
import mongoose, { Document, Schema } from 'mongoose';

export interface IETFPriceHistoryPoint { date: Date; price: number; nav?: number; volume?: number; percentage_change?: number; }
export interface IETF extends Document {
  code: string; name: string; country: string; country_code?: string; region?: string; issuer: string; category: string; currency: string;
  exchange?: string; exchange_code?: string; tracking_index?: string; price: number; nav?: number;
  price_date: Date; previous_price?: number; percentage_change?: number; expense_ratio?: number;
  assets_under_management?: number; average_daily_volume?: number; shares_outstanding?: number;
  bid_price?: number; ask_price?: number; distribution_yield?: number; dividend_frequency?: string;
  inception_date?: Date; returns?: Record<string, number>; holdings?: unknown[];
  asset_allocation?: Record<string, unknown>; description?: string;
  status: 'active' | 'closed' | 'suspended'; price_history: IETFPriceHistoryPoint[];
  last_updated: Date; createdAt: Date; updatedAt: Date;
}
const historyPointSchema = new Schema<IETFPriceHistoryPoint>({
  date: { type: Date, required: true }, price: { type: Number, required: true, min: 0 },
  nav: { type: Number, min: 0 }, volume: { type: Number, min: 0 }, percentage_change: { type: Number },
}, { _id: false });
const schema = new Schema<IETF>({
  code: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 180 },
  country: { type: String, required: true, trim: true, index: true },
  country_code: { type: String, trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
  issuer: { type: String, required: true, trim: true, maxlength: 180 },
  category: { type: String, required: true, trim: true, index: true },
  currency: { type: String, required: true, trim: true, uppercase: true },
  exchange: { type: String, trim: true, index: true }, exchange_code: { type: String, trim: true, uppercase: true },
  tracking_index: { type: String, trim: true }, price: { type: Number, required: true, min: 0 },
  nav: { type: Number, min: 0 }, price_date: { type: Date, required: true, index: true },
  previous_price: { type: Number, min: 0 }, percentage_change: { type: Number },
  expense_ratio: { type: Number, min: 0 }, assets_under_management: { type: Number, min: 0 },
  average_daily_volume: { type: Number, min: 0 }, shares_outstanding: { type: Number, min: 0 },
  bid_price: { type: Number, min: 0 }, ask_price: { type: Number, min: 0 },
  distribution_yield: { type: Number }, dividend_frequency: { type: String, trim: true },
  inception_date: { type: Date }, returns: { type: Schema.Types.Mixed, default: {} },
  holdings: { type: [Schema.Types.Mixed], default: [] }, asset_allocation: { type: Schema.Types.Mixed, default: {} },
  description: { type: String, trim: true, maxlength: 5000 },
  status: { type: String, enum: ['active', 'closed', 'suspended'], default: 'active', index: true },
  price_history: { type: [historyPointSchema], default: [] }, last_updated: { type: Date, default: Date.now, index: true },
}, { timestamps: true, versionKey: false, strict: 'throw' });
schema.plugin(countryRegionPlugin);
schema.index({ country_code: 1, code: 1 });
schema.index({ country: 1, code: 1 }, { unique: true });
schema.index({ country: 1, category: 1, name: 1 });
schema.index({ country: 1, price_date: -1 });
schema.index({ 'price_history.date': -1 });
const ETF = mongoose.models.ETF || mongoose.model<IETF>('ETF', schema);
export default ETF;
