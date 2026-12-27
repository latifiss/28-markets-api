import { isValidCountryCode } from '../utils/countryCode';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import mongoose, { Schema, Document } from 'mongoose';

export const ECONOMIC_SECTORS = [
  'minerals-precious-metals',
  'agriculture-cash-crops',
  'energy-utilities',
  'fixed-income-fx-banking',
  'ports-trade-payments',
  'macroeconomic-inflation',
  'monetary-fiscal-external',
] as const;

export interface IEconomicObservation extends Document {
  country: string;
  country_code?: string;
  region?: string;
  sector: string;
  institution: string;
  metric: string;
  indicator: string;
  value?: number;
  values: Record<string, unknown>;
  unit?: string;
  currency?: string;
  location?: string;
  grade?: string;
  period?: string;
  frequency?: string;
  observed_at: Date;
  source?: string;
  source_url?: string;
  notes?: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const economicObservationSchema = new Schema<IEconomicObservation>({
  country: { type: String, required: true, trim: true, default: 'Ghana', index: true },
  country_code: { type: String, trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
  sector: { type: String, required: true, enum: ECONOMIC_SECTORS, index: true },
  institution: { type: String, required: true, trim: true, maxlength: 160 },
  metric: { type: String, required: true, trim: true, maxlength: 180, index: true },
  indicator: { type: String, required: true, trim: true, maxlength: 180 },
  value: { type: Number },
  values: { type: Schema.Types.Mixed, default: {} },
  unit: { type: String, trim: true },
  currency: { type: String, trim: true, default: 'GHS' },
  location: { type: String, trim: true },
  grade: { type: String, trim: true },
  period: { type: String, trim: true },
  frequency: { type: String, trim: true },
  observed_at: { type: Date, required: true, default: Date.now, index: true },
  source: { type: String, trim: true },
  source_url: { type: String, trim: true },
  notes: { type: String, trim: true, maxlength: 4000 },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, strict: 'throw', toJSON: { virtuals: true }, toObject: { virtuals: true } });

economicObservationSchema.index({ country_code: 1, sector: 1, metric: 1, observed_at: -1 });
economicObservationSchema.index({ country: 1, sector: 1, metric: 1, observed_at: -1 });
economicObservationSchema.index({ country: 1, institution: 1, observed_at: -1 });
economicObservationSchema.index({ country: 1, observed_at: -1 });

economicObservationSchema.plugin(countryRegionPlugin);

export const EconomicObservation = mongoose.models.EconomicObservation ||
  mongoose.model<IEconomicObservation>('EconomicObservation', economicObservationSchema);
