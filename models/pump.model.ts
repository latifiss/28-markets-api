import './strictUpdateValidation';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import { isValidCountryCode } from '../utils/countryCode';
import mongoose, { Document, Schema } from 'mongoose';

export interface IPumpPriceHistoryEntry {
  date: Date;
  petrol_price: number;
  diesel_price: number;
}

export interface IPump extends Document {
  code: string;
  country: string;
  country_code?: string;
  region?: string;
  brand_code: string;
  brand: string;
  petrol_code: string;
  petrol_price: number;
  petrol_unit: string;
  petrol_price_percentage_change: number;
  diesel_code: string;
  diesel_price: number;
  diesel_unit: string;
  diesel_price_percentage_change: number;
  currency: string;
  price_history: IPumpPriceHistoryEntry[];
  last_updated: Date;
  createdAt: Date;
  updatedAt: Date;
}

const priceHistoryEntrySchema = new Schema<IPumpPriceHistoryEntry>(
  {
    date: { type: Date, required: true },
    petrol_price: { type: Number, required: true, min: 0 },
    diesel_price: { type: Number, required: true, min: 0 },
  },
  { _id: true },
);

const pumpSchema = new Schema<IPump>(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    country: { type: String, default: 'Ghana', trim: true, index: true },
    country_code: { type: String, default: 'GH', trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
    region: { type: String, trim: true, uppercase: true, index: true },
    brand_code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    brand: { type: String, required: true, trim: true },
    petrol_code: { type: String, required: true, trim: true, uppercase: true, default: 'PMS' },
    petrol_price: { type: Number, required: true, min: 0 },
    petrol_unit: { type: String, required: true, trim: true, lowercase: true, default: 'litre' },
    petrol_price_percentage_change: { type: Number, required: true, default: 0 },
    diesel_code: { type: String, required: true, trim: true, uppercase: true, default: 'AGO' },
    diesel_price: { type: Number, required: true, min: 0 },
    diesel_unit: { type: String, required: true, trim: true, lowercase: true, default: 'litre' },
    diesel_price_percentage_change: { type: Number, required: true, default: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true, default: 'GHS' },
    price_history: { type: [priceHistoryEntrySchema], default: [] },
    last_updated: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

pumpSchema.plugin(countryRegionPlugin);
pumpSchema.index({ brand: 1 });
pumpSchema.index({ 'price_history.date': -1 });

const Pump = mongoose.model<IPump>('Pump', pumpSchema);

export default Pump;
