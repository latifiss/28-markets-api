import './strictUpdateValidation';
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

const Index = mongoose.model('Index', indexSchema);

export default Index;
