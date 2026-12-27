import ETF from '../../models/etfs.model';

describe('ETF model', () => {
  it('requires country on every ETF', async () => {
    const etf = new ETF({ code: 'test-etf', name: 'Test ETF', issuer: 'Test Issuer', category: 'Equity', currency: 'USD', price: 10, price_date: new Date() });
    await expect(etf.validate()).rejects.toMatchObject({ errors: { country: expect.anything() } });
  });

  it('accepts a country-scoped ETF and stores price history', async () => {
    const etf = new ETF({ code: 'test-etf', name: 'Test ETF', country: 'United States', issuer: 'Test Issuer', category: 'Equity', currency: 'USD', price: 10, price_date: new Date() });
    await expect(etf.validate()).resolves.toBeUndefined();
    expect(etf.country).toBe('United States');
    expect(etf.price_history).toHaveLength(0);
  });
});
