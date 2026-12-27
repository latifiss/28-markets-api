import './strictUpdateValidation';
import { isValidCountryCode } from '../utils/countryCode';
import { countryRegionPlugin } from '../utils/countryRegionPlugin';
import mongoose, { Schema } from 'mongoose';

const priceHistorySchema = new Schema(
  {
    date: { type: Date, required: true },
    price: { type: Number, required: true },
    percentage_change: { type: Number },
  },
  { _id: false }
);

const indexSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true },
  country_code: { type: String, trim: true, uppercase: true, index: true, validate: { validator: isValidCountryCode, message: 'country_code must be a valid ISO 3166-1 alpha-2 code.' } },
  category: { type: String, required: true, trim: true },
  price: { type: Number, required: true },
  percentage_change: { type: Number, required: true },
  monthly_change: { type: Number },
  yearly_change: { type: Number },
  previous_price: { type: Number },
  highest_price: { type: Number },
  lowest_price: { type: Number },
  price_history: { type: [priceHistorySchema], default: [] },
  last_updated: { type: Date, default: Date.now },
});

indexSchema.plugin(countryRegionPlugin);
const Index = mongoose.model('Index', indexSchema);

export default Index;
