import request from 'supertest';
jest.mock('../../lib/redis', () => ({
  getRedisClient: async () => ({
    eval: async (_script: string, options: { keys: string[] }) =>
      options.keys[0].includes(':auth-rl:') ? [1, 9, 0] : [1, 500, 0],
    get: async () => null,
    set: async () => 'OK',
    del: async () => 1,
    incr: async () => 2,
    rPush: async () => 1,
  }),
}));

import { createApp } from '../../app';
import { generateToken } from '../../middleware/auth';
import User from '../../models/user';
import Commodity from '../../models/commodity.model';

describe('Commodity routes', () => {
  it('updates a commodity through the canonical resource path', async () => {
    await Commodity.create({
      code: 'GOLD',
      name: 'Gold',
      unit: 'oz',
      category: 'metals',
      price: 100,
      percentage_change: 0,
      last_updated: new Date(),
    });

    await User.create({
      _id: '64b000000000000000000013',
      email: 'commodity-admin@example.com',
      name: 'Test Administrator',
      password: 'test-password-hash',
      role: 'admin',
      isActive: true,
    });
    const token = generateToken({ userId: '64b000000000000000000013', email: 'commodity-admin@example.com', role: 'admin' });
    const response = await request(createApp())
      .post('/api/v1/commodities/GOLD/price')
      .set('Authorization', `Bearer ${token}`)
      .send({ price: 110 })
      .expect(200);

    expect(response.body?.success).toBe(true);
    // Commodity codes are stored and returned in lowercase by the model schema.
    expect(response.body?.data?.code).toBe('gold');
    expect(response.body?.data?.price).toBe(110);
  });
});
