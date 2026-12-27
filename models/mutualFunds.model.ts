import './strictUpdateValidation';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import { isValidCountryCode } from '../utils/countryCode';
import mongoose, { Document, Schema } from 'mongoose';

export interface IMutualFundHistoryPoint { date: Date; nav: number; percentage_change?: number; }
export interface IMutualFund extends Document {
  code: string; name: string; country: string; country_code?: string; region?: string; provider: string; category: string;
  fund_type?: string; currency: string; nav: number; nav_date: Date; previous_nav?: number;
  percentage_change?: number; expense_ratio?: number; management_fee?: number;
  assets_under_management?: number; minimum_investment?: number; benchmark?: string;
  risk_level?: string; inception_date?: Date; distribution_frequency?: string;
  returns?: Record<string, number>; holdings?: unknown[]; asset_allocation?: Record<string, unknown>;
  description?: string; status: 'active' | 'closed' | 'suspended';
  nav_history: IMutualFundHistoryPoint[]; last_updated: Date; createdAt: Date; updatedAt: Date;
}
const historyPointSchema = new Schema<IMutualFundHistoryPoint>({
  date: { type: Date, required: true }, nav: { type: Number, required: true, min: 0 },
  percentage_change: { type: Number },
}, { _id: false });
const schema = new Schema<IMutualFund>({
  code: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 180 },
  country: { type: String, required: true, trim: true, index: true },
  country_code: { type: String, trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
  provider: { type: String, required: true, trim: true, maxlength: 180 },
  category: { type: String, required: true, trim: true, index: true },
  fund_type: { type: String, trim: true, index: true },
  currency: { type: String, required: true, trim: true, uppercase: true },
  nav: { type: Number, required: true, min: 0 },
  nav_date: { type: Date, required: true, index: true },
  previous_nav: { type: Number, min: 0 }, percentage_change: { type: Number },
  expense_ratio: { type: Number, min: 0 }, management_fee: { type: Number, min: 0 },
  assets_under_management: { type: Number, min: 0 }, minimum_investment: { type: Number, min: 0 },
  benchmark: { type: String, trim: true }, risk_level: { type: String, trim: true, index: true },
  inception_date: { type: Date }, distribution_frequency: { type: String, trim: true },
  returns: { type: Schema.Types.Mixed, default: {} }, holdings: { type: [Schema.Types.Mixed], default: [] },
  asset_allocation: { type: Schema.Types.Mixed, default: {} },
  description: { type: String, trim: true, maxlength: 5000 },
  status: { type: String, enum: ['active', 'closed', 'suspended'], default: 'active', index: true },
  nav_history: { type: [historyPointSchema], default: [] }, last_updated: { type: Date, default: Date.now, index: true },
}, { timestamps: true, versionKey: false, strict: 'throw' });
schema.plugin(countryRegionPlugin);
schema.index({ country_code: 1, code: 1 });
schema.index({ country: 1, code: 1 }, { unique: true });
schema.index({ country: 1, category: 1, name: 1 });
schema.index({ country: 1, nav_date: -1 });
schema.index({ 'nav_history.date': -1 });
const MutualFund = mongoose.models.MutualFund || mongoose.model<IMutualFund>('MutualFund', schema);
export default MutualFund;
