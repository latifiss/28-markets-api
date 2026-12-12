import './strictUpdateValidation';
import mongoose, { Schema, Document } from 'mongoose';

export interface IPriceHistoryEntry {
  date: Date;
  price: number;
}

export interface ICommodity extends Document {
  code: string;
  name: string;
  unit: string;
  category: string;
  price: number;
  percentage_change: number;
  daily_change?: number;
  monthly_percentage_change?: number;
  yearly_percentage_change?: number;
  price_history: IPriceHistoryEntry[];
  last_updated: Date;
  createdAt: Date;
  updatedAt: Date;
}

const priceHistoryEntrySchema = new Schema<IPriceHistoryEntry>(
  {
    date: { type: Date, required: true },
    price: { type: Number, required: true },
  },
  { _id: true },
);

const commoditySchema = new Schema<ICommodity>(
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    unit: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true, lowercase: true },
    price: { type: Number, required: true },
    percentage_change: { type: Number, required: true },
    daily_change: { type: Number },
    monthly_percentage_change: { type: Number },
    yearly_percentage_change: { type: Number },
    price_history: { type: [priceHistoryEntrySchema], default: [] },
    last_updated: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

commoditySchema.index({ category: 1 });

const Commodity = mongoose.model<ICommodity>('Commodity', commoditySchema);

export default Commodity;
