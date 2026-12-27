import mongoose from 'mongoose';
import MutualFund from '../../models/mutualFunds.model';

describe('MutualFund model', () => {
  it('requires country on every fund', async () => {
    const fund = new MutualFund({ code: 'test-fund', name: 'Test Fund', provider: 'Test Asset Management', category: 'Equity', currency: 'GHS', nav: 10, nav_date: new Date() });
    await expect(fund.validate()).rejects.toMatchObject({ errors: { country: expect.anything() } });
  });

  it('accepts a country-scoped fund and stores NAV history', async () => {
    const fund = new MutualFund({ code: 'test-fund', name: 'Test Fund', country: 'Ghana', provider: 'Test Asset Management', category: 'Equity', currency: 'GHS', nav: 10, nav_date: new Date() });
    await expect(fund.validate()).resolves.toBeUndefined();
    expect(fund.country).toBe('Ghana');
    expect(fund.nav_history).toHaveLength(0);
  });
});
