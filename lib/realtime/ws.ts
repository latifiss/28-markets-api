import type http from 'http';
import mongoose from 'mongoose';
import { WebSocketServer, type WebSocket } from 'ws';

type Topic = string;
type ClientState = { topics: Set<Topic> };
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

let wss: WebSocketServer | null = null;
let changeStream: ReturnType<NonNullable<typeof mongoose.connection.db>['watch']> | null = null;
let changeStreamStarting = false;
const clientState = new WeakMap<WebSocket, ClientState>();

const MODEL_TOPICS: Record<string, string> = {
  Forex: 'forex',
  ForexInterbank: 'forexInterbank',
  Commodity: 'commodities',
  Crypto: 'crypto',
  CoinGainers: 'crypto',
  CoinLosers: 'crypto',
  CoinHistory: 'crypto',
  Index: 'indices',
  Bond: 'bonds',
  ETF: 'etfs',
  MutualFund: 'mutual_funds',
  Pump: 'pumps',
  Profile: 'stocks',
  Statistics: 'stocks',
  Dividends: 'stocks',
  Earnings: 'stocks',
  Financial: 'stocks',
  Holders: 'stocks',
  PriceHistory: 'stocks',
  Goldbod: 'gold',
  TreasuryBond: 'treasury',
  Event: 'events',
  EconomicObservation: 'local',
};

const topicMatches = (subscribed: string, published: string): boolean =>
  published === subscribed || published.startsWith(`${subscribed}:`);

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
    verifyClient: (info: any, done: (res: boolean, code?: number, name?: string) => void) => {
      const origin = info.origin;
      if (!origin || allowedOrigins.length === 0) return done(true);
      return done(allowedOrigins.includes(origin));
    },
  });

  wss.on('connection', (ws: WebSocket, req: any) => {
    const url = new URL(req.url ?? path, 'http://localhost');
    const initialTopics = (url.searchParams.get('topics') ?? '')
      .split(',').map((topic) => topic.trim()).filter(Boolean);
    clientState.set(ws, { topics: new Set(initialTopics) });

    ws.send(JSON.stringify({
      event: 'connected',
      path,
      subscribedTopics: initialTopics,
      now: new Date().toISOString(),
    }));

    ws.on('message', (raw: any) => {
      const state = clientState.get(ws);
      if (!state) return;
      let msg: RealtimeMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        ws.send(JSON.stringify({ event: 'error', message: 'Invalid JSON message' }));
        return;
      }

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ event: 'pong', now: new Date().toISOString() }));
        return;
      }
      if ((msg.type === 'subscribe' || msg.type === 'unsubscribe') &&
          typeof msg.topic === 'string' && /^[a-zA-Z0-9:_-]{1,120}$/.test(msg.topic)) {
        if (msg.type === 'subscribe') {
          state.topics.add(msg.topic);
          ws.send(JSON.stringify({ event: 'subscribed', topic: msg.topic }));
        } else {
          state.topics.delete(msg.topic);
          ws.send(JSON.stringify({ event: 'unsubscribed', topic: msg.topic }));
        }
        return;
      }
      ws.send(JSON.stringify({ event: 'error', message: 'Unsupported message or invalid topic.' }));
    });
  });

  return wss;
}

export function broadcast(topic: Topic, event: string, data: unknown) {
  if (!wss) return;
  const payload: BroadcastEnvelope = {
    topic,
    event,
    publishedAt: new Date().toISOString(),
    data,
  };
  const message = JSON.stringify(payload);

  for (const ws of wss.clients) {
    if (ws.readyState !== ws.OPEN) continue;
    const state = clientState.get(ws);
    if (!state || ![...state.topics].some((subscribed) => topicMatches(subscribed, topic))) continue;
    ws.send(message);
  }
}

const getEntityKey = (document: Record<string, any> | undefined, id: unknown): string => {
  if (!document) return String(id ?? 'unknown');
  const value = document.code ?? document.symbol ?? document.ticker_symbol ??
    document.bankCode ?? document.company_id ?? document._id ?? id;
  return String(value ?? 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
};

const topicForModel = (modelName: string, collectionName: string): string => {
  if (MODEL_TOPICS[modelName]) return MODEL_TOPICS[modelName];
  if (/^GDP|Growth|Inflation|InterestRate|Unemployment|BalanceOfTrade|Government|Fiscal/.test(modelName)) return 'economy';
  if (/forexinterbank/i.test(collectionName)) return 'forexInterbank';
  if (/forex.*history/i.test(collectionName)) return 'forex';
  if (/goldbod/i.test(collectionName)) return 'gold';
  if (/crypto/i.test(collectionName)) return 'crypto';
  if (/commodity/i.test(collectionName)) return 'commodities';
  return `collection:${collectionName}`;
};

/**
 * Publish database changes, not GET requests. MongoDB change streams observe writes
 * from API handlers, scraper jobs, and other services sharing this database.
 * Requires a MongoDB replica set or sharded cluster (e.g. MongoDB Atlas).
 */
export function startRealtimeChangeStreams() {
  if (changeStream || changeStreamStarting) return;
  const db = mongoose.connection.db;
  if (!db) {
    console.warn('Realtime change streams not started: MongoDB is not connected.');
    return;
  }
  changeStreamStarting = true;

  const collectionTopics = new Map<string, string>();
  for (const model of Object.values(mongoose.models)) {
    const topic = topicForModel(model.modelName, model.collection.name);
    // Never publish unrelated collections such as API keys, users, or usage records.
    if (!topic.startsWith('collection:')) collectionTopics.set(model.collection.name, topic);
  }

  try {
    changeStream = db.watch([], { fullDocument: 'updateLookup' });
    changeStream.on('change', (change: any) => {
      const collection = change.ns?.coll;
      if (!collection) return;
      const topic = collectionTopics.get(collection);
      if (!topic) return;
      const document = change.fullDocument?.toObject
        ? change.fullDocument.toObject()
        : change.fullDocument ?? undefined;
      const id = getEntityKey(document, change.documentKey?._id);
      const operation = change.operationType === 'insert' ? 'created'
        : change.operationType === 'delete' ? 'deleted' : 'updated';
      const payload = {
        operation,
        collection,
        id,
        document: document ?? null,
        documentKey: change.documentKey ?? null,
        clusterTime: change.clusterTime?.toString?.() ?? null,
      };

      const sharedDataset = topic === 'forexInterbank' ? 'forex_interbank' : topic;
      broadcast(`${topic}:${id}`, operation, payload);
      broadcast(`shared:${sharedDataset}:${id}`, operation, payload);
    });
    changeStream.on('error', (error: Error) => {
      console.error('Realtime MongoDB change stream error:', error);
      changeStream = null;
    });
    changeStream.on('close', () => {
      changeStream = null;
      console.warn('Realtime MongoDB change stream closed.');
    });
  } catch (error) {
    changeStream = null;
    console.error('Unable to start realtime MongoDB change stream:', error);
  } finally {
    changeStreamStarting = false;
  }
}

export async function stopRealtimeChangeStreams() {
  const stream = changeStream;
  changeStream = null;
  if (stream) await stream.close();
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
