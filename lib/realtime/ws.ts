import type http from 'http';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import ApiKey from '../../models/apiKey';
import User from '../../models/user';
import { WebSocketServer, type WebSocket } from 'ws';
import { getRedisClient } from '../redis';

type Topic = string;
type ClientState = { topics: Set<Topic>; alive: boolean };
type RealtimeMessage =
  | { type: 'ping' }
  | { type: 'subscribe'; topic: string }
  | { type: 'unsubscribe'; topic: string };
type BroadcastEnvelope = {
  topic: Topic;
  event: string;
  publishedAt: string;
  data: unknown;
};

const REDIS_CHANNEL = '28-markets:realtime:v1';
const MAX_SUBSCRIPTIONS = 100;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const HEARTBEAT_INTERVAL_MS = 30_000;
const STREAM_RETRY_BASE_MS = 1_000;
const STREAM_RETRY_MAX_MS = 30_000;

let wss: WebSocketServer | null = null;
let changeStream: ReturnType<NonNullable<typeof mongoose.connection.db>['watch']> | null = null;
let streamStarting = false;
let streamStopped = false;
let streamRetryTimer: NodeJS.Timeout | null = null;
let streamRetryAttempt = 0;
let heartbeatTimer: NodeJS.Timeout | null = null;
let redisSubscriber: ReturnType<NonNullable<Awaited<ReturnType<typeof getRedisClient>>>['duplicate']> | null = null;
let redisSubscriptionReady = false;
let redisRetryTimer: NodeJS.Timeout | null = null;
let redisRetryAttempt = 0;
const clientState = new WeakMap<WebSocket, ClientState>();

async function isAuthorizedWebSocketRequest(req: http.IncomingMessage): Promise<boolean> {
  const authorization = req.headers.authorization;
  const url = new URL(req.url ?? '/', 'http://localhost');
  const bearerToken = typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : url.searchParams.get('token');
  if (bearerToken) {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) return false;
    try {
      jwt.verify(bearerToken, secret);
      return true;
    } catch {
      return false;
    }
  }

  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey !== 'string' || apiKey.length < 32 || apiKey.length > 256) return false;
  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
  let record = await ApiKey.findOne({ keyHash, revoked: false }).select('_id userId').lean();

  // Match REST authentication: accept legacy plaintext keys once and migrate
  // them to the hashed representation without interrupting existing clients.
  if (!record) {
    const legacy = await ApiKey.findOne({ key: apiKey, revoked: false })
      .select('_id userId').lean();
    if (legacy) {
      record = legacy;
      await ApiKey.updateOne(
        { _id: legacy._id, key: apiKey },
        { $set: { keyHash }, $unset: { key: 1 } },
      );
    }
  }

  if (!record) return false;
  const user = await User.findById(record.userId).select('isActive').lean();
  return Boolean(user?.isActive);
}

const MODEL_TOPICS: Record<string, string> = {
  Forex: 'forex', ForexPriceHistory: 'forex', ForexInterbank: 'forexInterbank', ForexInterbankPriceHistory: 'forexInterbank',
  Commodity: 'commodities', Crypto: 'crypto', CoinGainers: 'crypto',
  CoinLosers: 'crypto', CoinHistory: 'crypto',
  Index: 'indices', Bond: 'bonds', ETF: 'etfs', MutualFund: 'mutual_funds',
  Pump: 'pumps', Profile: 'stocks', Statistics: 'stocks', Dividends: 'stocks',
  Earnings: 'stocks', Financial: 'stocks', Holders: 'stocks', PriceHistory: 'stocks',
  Goldbod: 'gold', GoldBod: 'gold', GoldbodPriceHistory: 'gold', TreasuryBond: 'treasury', Event: 'events',
  EconomicObservation: 'local',
};

const DATASET_TOPICS = new Set([
  'forex', 'forexInterbank', 'commodities', 'crypto', 'indices', 'bonds',
  'etfs', 'mutual_funds', 'pumps', 'stocks', 'gold', 'treasury', 'events',
  'economy', 'local', 'forex_interbank',
]);
export const realtimeTopicMatches = (subscribed: string, published: string): boolean =>
  published === subscribed || published.startsWith(`${subscribed}:`);

export function isValidRealtimeTopic(topic: string): boolean {
  if (topic === 'shared') return true;
  const parts = topic.split(':');
  if (parts[0] === 'shared') {
    return parts.length <= 3 && (parts.length === 1 || DATASET_TOPICS.has(parts[1])) &&
      (parts.length < 3 || /^[a-zA-Z0-9_-]{1,100}$/.test(parts[2]));
  }
  return parts.length <= 2 && DATASET_TOPICS.has(parts[0]) &&
    (parts.length === 1 || /^[a-zA-Z0-9_-]{1,100}$/.test(parts[1]));
}

function send(ws: WebSocket, value: unknown) {
  if (ws.readyState === ws.OPEN && ws.bufferedAmount < 1_000_000) {
    ws.send(JSON.stringify(value));
  }
}

function broadcastLocal(message: BroadcastEnvelope) {
  if (!wss) return;
  for (const ws of wss.clients) {
    if (ws.readyState !== ws.OPEN) continue;
    const state = clientState.get(ws);
    if (!state || ![...state.topics].some((topic) => realtimeTopicMatches(topic, message.topic))) continue;
    send(ws, message);
  }
}

export function broadcast(topic: Topic, event: string, data: unknown) {
  if (!isValidRealtimeTopic(topic)) return;
  const message: BroadcastEnvelope = {
    topic, event, publishedAt: new Date().toISOString(), data,
  };
  void publishEnvelope(message);
}

async function publishEnvelope(message: BroadcastEnvelope) {
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      await redis.publish(REDIS_CHANNEL, JSON.stringify(message));
      if (!redisSubscriptionReady) broadcastLocal(message);
      return;
    }
  } catch (error) {
    console.error('Realtime Redis publish failed; using local broadcast:', error);
  }
  broadcastLocal(message);
}

function scheduleRedisSubscriberRetry() {
  if (redisSubscriptionReady || redisRetryTimer || streamStopped) return;
  const delay = Math.min(1_000 * (2 ** redisRetryAttempt), 30_000);
  redisRetryAttempt += 1;
  redisRetryTimer = setTimeout(() => {
    redisRetryTimer = null;
    void initRedisSubscriber();
  }, delay);
  redisRetryTimer.unref();
}

async function initRedisSubscriber() {
  if (redisSubscriptionReady || streamStopped) return;
  try {
    const publisher = await getRedisClient();
    if (!publisher?.isReady) { scheduleRedisSubscriberRetry(); return; }
    const subscriber = publisher.duplicate();
    subscriber.on('error', (error: Error) => {
      redisSubscriptionReady = false;
      console.error('Realtime Redis subscriber error:', error.message);
    });
    // Redis clients automatically reconnect and restore subscriptions. While the
    // subscriber is reconnecting, keep local delivery enabled so this instance
    // does not silently drop messages published to Redis.
    subscriber.on('reconnecting', () => {
      redisSubscriptionReady = false;
    });
    subscriber.on('ready', () => {
      if (redisSubscriber === subscriber) {
        redisSubscriptionReady = true;
        redisRetryAttempt = 0;
      }
    });
    subscriber.on('end', () => {
      redisSubscriptionReady = false;
      redisSubscriber = null;
      scheduleRedisSubscriberRetry();
    });
    await subscriber.connect();
    await subscriber.subscribe(REDIS_CHANNEL, (raw) => {
      try {
        const message = JSON.parse(raw) as BroadcastEnvelope;
        if (message && typeof message.topic === 'string' && isValidRealtimeTopic(message.topic)) {
          broadcastLocal(message);
        }
      } catch (error) {
        console.error('Invalid realtime Redis message:', error);
      }
    });
    redisSubscriber = subscriber;
    redisSubscriptionReady = true;
    redisRetryAttempt = 0;
    console.info('Realtime Redis Pub/Sub connected');
  } catch (error) {
    console.error('Realtime Redis Pub/Sub unavailable; local delivery remains active:', error);
    scheduleRedisSubscriberRetry();
  }
}

export function initRealtimeWebsocketServer(
  server: http.Server,
  opts?: { path?: string; allowedOrigins?: string[] },
) {
  if (wss) return wss;
  const path = opts?.path ?? '/ws';
  const allowedOrigins = opts?.allowedOrigins ?? [];
  wss = new WebSocketServer({
    server,
    path,
    maxPayload: MAX_PAYLOAD_BYTES,
    perMessageDeflate: false,
    verifyClient: (info: any, done: (res: boolean, code?: number, name?: string) => void) => {
      const origin = info.origin;
      if (origin && allowedOrigins.length > 0 && !allowedOrigins.includes(origin)) {
        return done(false, 403, 'Origin not allowed');
      }
      void isAuthorizedWebSocketRequest(info.req)
        .then((authorized) => done(authorized, authorized ? undefined : 401, authorized ? undefined : 'Authentication required'))
        .catch((error) => {
          console.error('Realtime WebSocket authentication failed:', error);
          done(false, 503, 'Authentication unavailable');
        });
    },
  });

  wss.on('connection', (ws: WebSocket, req: any) => {
    const url = new URL(req.url ?? path, 'http://localhost');
    const initialTopics = (url.searchParams.get('topics') ?? '')
      .split(',').map((topic) => topic.trim())
      .filter((topic) => topic && isValidRealtimeTopic(topic)).slice(0, MAX_SUBSCRIPTIONS);
    const state: ClientState = { topics: new Set(initialTopics), alive: true };
    clientState.set(ws, state);

    ws.on('pong', () => { state.alive = true; });
    ws.on('message', (raw) => {
      let msg: RealtimeMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        send(ws, { event: 'error', message: 'Invalid JSON message' });
        return;
      }
      if (msg.type === 'ping') {
        send(ws, { event: 'pong', now: new Date().toISOString() });
        return;
      }
      if ((msg.type === 'subscribe' || msg.type === 'unsubscribe') &&
          typeof msg.topic === 'string' && isValidRealtimeTopic(msg.topic)) {
        if (msg.type === 'subscribe') {
          if (!state.topics.has(msg.topic) && state.topics.size >= MAX_SUBSCRIPTIONS) {
            send(ws, { event: 'error', message: `Maximum ${MAX_SUBSCRIPTIONS} subscriptions reached.` });
            return;
          }
          state.topics.add(msg.topic);
          send(ws, { event: 'subscribed', topic: msg.topic });
        } else {
          state.topics.delete(msg.topic);
          send(ws, { event: 'unsubscribed', topic: msg.topic });
        }
        return;
      }
      send(ws, { event: 'error', message: 'Unsupported message or invalid topic.' });
    });
    ws.on('error', (error) => console.error('Realtime WebSocket client error:', error.message));
    send(ws, { event: 'connected', path, subscribedTopics: initialTopics, now: new Date().toISOString() });
  });

  heartbeatTimer = setInterval(() => {
    for (const ws of wss?.clients ?? []) {
      const state = clientState.get(ws);
      if (!state) continue;
      if (!state.alive) {
        ws.terminate();
        continue;
      }
      state.alive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();
  void initRedisSubscriber();
  return wss;
}

function topicForModel(modelName: string, collectionName: string): string | null {
  if (MODEL_TOPICS[modelName]) return MODEL_TOPICS[modelName];
  if (/^(GDP|Growth|Inflation|InterestRate|Unemployment|BalanceOfTrade|Government|Fiscal)/i.test(modelName)) return 'economy';
  if (/forex.?interbank/i.test(`${modelName} ${collectionName}`)) return 'forexInterbank';
  if (/forex/i.test(`${modelName} ${collectionName}`)) return 'forex';
  if (/goldbod/i.test(`${modelName} ${collectionName}`)) return 'gold';
  if (/crypto|coin(gainer|loser|history)/i.test(`${modelName} ${collectionName}`)) return 'crypto';
  if (/commodity/i.test(`${modelName} ${collectionName}`)) return 'commodities';
  if (/pump|fuel/i.test(`${modelName} ${collectionName}`)) return 'pumps';
  if (/treasury/i.test(`${modelName} ${collectionName}`)) return 'treasury';
  if (/mutual.?fund/i.test(`${modelName} ${collectionName}`)) return 'mutual_funds';
  if (/\betf\b/i.test(`${modelName} ${collectionName}`)) return 'etfs';
  if (/bond/i.test(`${modelName} ${collectionName}`)) return 'bonds';
  if (/index|indice/i.test(`${modelName} ${collectionName}`)) return 'indices';
  if (/stock|equity|profile|dividend|earning|holder|financial|pricehistory|statistics/i.test(`${modelName} ${collectionName}`)) return 'stocks';
  if (/economicobservation|local/i.test(`${modelName} ${collectionName}`)) return 'local';
  if (/event/i.test(`${modelName} ${collectionName}`)) return 'events';
  return null;
}

const getEntityKey = (document: Record<string, any> | undefined, id: unknown): string => {
  const value = document?.brand_code ?? document?.bankCode ?? document?.bank_code ??
    document?.ticker_symbol ?? document?.symbol ?? document?.company_id ??
    document?.asset_code ?? document?.pair ?? document?.code ??
    document?.event_code ?? document?.metric ?? document?.country_code ??
    document?.name ?? document?._id ?? id;
  return String(value ?? 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
};

let resumeToken: unknown;
function scheduleStreamRestart() {
  if (streamStopped || streamRetryTimer) return;
  const delay = Math.min(STREAM_RETRY_BASE_MS * (2 ** streamRetryAttempt), STREAM_RETRY_MAX_MS);
  streamRetryAttempt += 1;
  streamRetryTimer = setTimeout(() => {
    streamRetryTimer = null;
    startRealtimeChangeStreams();
  }, delay);
  streamRetryTimer.unref();
}

/** MongoDB change streams observe writes from API handlers, scrapers and workers. */
export function startRealtimeChangeStreams() {
  if (changeStream || streamStarting || streamStopped) return;
  const db = mongoose.connection.db;
  if (!db) {
    console.warn('Realtime change streams not started: MongoDB is not connected.');
    scheduleStreamRestart();
    return;
  }
  streamStarting = true;
  try {
    const collectionTopics = new Map<string, string>();
    for (const model of Object.values(mongoose.models)) {
      const topic = topicForModel(model.modelName, model.collection.name);
      if (topic) collectionTopics.set(model.collection.name, topic);
    }
    const options: Record<string, unknown> = { fullDocument: 'updateLookup', fullDocumentBeforeChange: 'whenAvailable' };
    if (resumeToken) options.resumeAfter = resumeToken;
    changeStream = db.watch([], options as any);
    changeStream.on('change', (change: any) => {
      resumeToken = change._id ?? resumeToken;
      const collection = change.ns?.coll;
      const topic = collection ? collectionTopics.get(collection) : null;
      if (!topic) return;
      if (!['insert', 'update', 'replace', 'delete'].includes(change.operationType)) return;
      const document = change.fullDocument?.toObject
        ? change.fullDocument.toObject()
        : change.fullDocument ?? change.fullDocumentBeforeChange ?? undefined;
      const id = getEntityKey(document, change.documentKey?._id);
      const operation = change.operationType === 'insert' ? 'created'
        : change.operationType === 'delete' ? 'deleted' : 'updated';
      const payload = {
        operation, collection, id, document: document ?? null,
        documentKey: change.documentKey ?? null,
        clusterTime: change.clusterTime?.toString?.() ?? null,
      };
      const sharedDataset = topic === 'forexInterbank' ? 'forex_interbank' : topic;
      broadcast(`${topic}:${id}`, operation, payload);
      broadcast(`shared:${sharedDataset}:${id}`, operation, payload);
      broadcast(`shared:${sharedDataset}`, operation, payload);
    });
    changeStream.on('error', (error: Error) => {
      console.error('Realtime MongoDB change stream error:', error);
      const failed = changeStream;
      changeStream = null;
      void failed?.close().catch(() => undefined);
      scheduleStreamRestart();
    });
    changeStream.on('close', () => {
      changeStream = null;
      if (!streamStopped) {
        console.warn('Realtime MongoDB change stream closed; scheduling restart.');
        scheduleStreamRestart();
      }
    });
    streamRetryAttempt = 0;
  } catch (error) {
    changeStream = null;
    console.error('Unable to start realtime MongoDB change stream:', error);
    scheduleStreamRestart();
  } finally {
    streamStarting = false;
  }
}

export async function stopRealtimeChangeStreams() {
  streamStopped = true;
  if (streamRetryTimer) clearTimeout(streamRetryTimer);
  streamRetryTimer = null;
  if (redisRetryTimer) clearTimeout(redisRetryTimer);
  redisRetryTimer = null;
  const stream = changeStream;
  changeStream = null;
  if (stream) await stream.close();
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  if (redisSubscriber?.isOpen) await redisSubscriber.quit();
  redisSubscriber = null;
  redisSubscriptionReady = false;
}

export function publishForexUpdate(code: string, forex: unknown) {
  broadcast(`forex:${code}`, 'updated', forex);
}
export function publishCommodityUpdate(code: string, commodity: unknown) {
  broadcast(`commodities:${code}`, 'updated', commodity);
}
export function publishCryptoUpdate(symbol: string, crypto: unknown) {
  broadcast(`crypto:${String(symbol).toUpperCase()}`, 'updated', crypto);
}
export function publishForexInterbankUpdate(key: { id?: string; code?: string; bankCode?: string }, pair: unknown) {
  const identifier = key.bankCode ?? key.code ?? key.id ?? 'updated';
  broadcast(`forexInterbank:${identifier}`, 'updated', pair);
}
export function publishStockUpdate(key: { company_id?: string; ticker_symbol?: string }, payload: unknown) {
  const identifier = key.ticker_symbol ?? key.company_id ?? 'updated';
  broadcast(`stocks:${identifier}`, 'updated', payload);
}
