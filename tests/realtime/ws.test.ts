import { isValidRealtimeTopic, realtimeTopicMatches } from '../../lib/realtime/ws';

describe('realtime topic validation', () => {
  it('accepts public dataset and entity topics', () => {
    for (const topic of [
      'forex', 'forex:USDGHS', 'crypto:BTC', 'stocks:GSE',
      'shared', 'shared:forex', 'shared:forex_interbank', 'shared:pumps',
    ]) expect(isValidRealtimeTopic(topic)).toBe(true);
  });

  it('rejects unknown, malformed, and private collection topics', () => {
    for (const topic of [
      'users', 'apiKeys', 'usage', 'collection:users', 'forex:USD/GHS',
      'shared:unknown', 'stocks:one:two', '', 'forex: ',
    ]) expect(isValidRealtimeTopic(topic)).toBe(false);
  });
});

describe('realtime topic matching', () => {
  it('matches a broad dataset subscription to entity events', () => {
    expect(realtimeTopicMatches('forex', 'forex:USDGHS')).toBe(true);
    expect(realtimeTopicMatches('shared', 'shared:crypto:BTC')).toBe(true);
    expect(realtimeTopicMatches('shared:crypto', 'shared:crypto:BTC')).toBe(true);
  });

  it('does not match unrelated datasets or partial identifiers', () => {
    expect(realtimeTopicMatches('forex', 'forexInterbank:USDGHS')).toBe(false);
    expect(realtimeTopicMatches('crypto:BTC', 'crypto:BTCUSDT')).toBe(false);
    expect(realtimeTopicMatches('stocks', 'crypto:BTC')).toBe(false);
  });
});
