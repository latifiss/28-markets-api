# Realtime WebSockets

The API exposes a WebSocket endpoint for database-driven real-time updates. REST GET endpoints remain unchanged and continue to work. Clients connect once and receive new/updated/deleted records automatically without polling or making another GET request.

## Endpoint

- WebSocket URL: `ws://<host>:<port>/ws`
- Production: `wss://<api-host>/ws`
- Optional custom path: set `WS_PATH=/ws`.

Connections require the same credentials as the REST API: a valid bearer JWT or an active API key. Native clients can send an `Authorization: Bearer <token>` or `x-api-key: <key>` header. Browser WebSocket APIs cannot set arbitrary headers, so browser clients can pass a short-lived bearer JWT in the `token` query parameter:

```text
wss://<api-host>/ws?token=<jwt>&topics=forex,crypto,shared
```

Avoid putting long-lived API keys in URLs. Query-string JWTs may appear in proxy access logs, so use short-lived tokens and redact the `token` parameter from logs.

Or subscribe after connecting:

```json
{ "type": "subscribe", "topic": "forex" }
```

Unsubscribe and heartbeat:

```json
{ "type": "unsubscribe", "topic": "forex" }
{ "type": "ping" }
```

## Topics

Subscribe to a category to receive all records in it, or to a category/entity topic to receive only that entity.

| Dataset | Broad topic | Entity topic |
|---|---|---|
| Forex | `forex` | `forex:<code>` |
| Forex interbank | `forexInterbank` | `forexInterbank:<bankCode-or-code>` |
| Stocks / equities | `stocks` | `stocks:<ticker-or-company-id>` |
| Commodities | `commodities` | `commodities:<code>` |
| Crypto | `crypto` | `crypto:<symbol-or-code>` |
| Indices | `indices` | `indices:<code>` |
| Bonds | `bonds` | `bonds:<code>` |
| ETFs | `etfs` | `etfs:<code>` |
| Mutual funds | `mutual_funds` | `mutual_funds:<code>` |
| Pumps / fuel prices | `pumps` | `pumps:<brand-or-id>` |
| GoldBod | `gold` | `gold:<code>` |
| Treasury | `treasury` | `treasury:<id-or-name>` |
| Economic datasets | `economy` | `economy:<id>` |
| Local observations | `local` | `local:<id>` |
| Events | `events` | `events:<code>` |

### Shared endpoint subscriptions

The shared REST endpoints are also covered. Subscribe to `shared` to receive changes from every dataset exposed by the shared endpoint, or use a dataset-specific shared topic. The shared endpoint's dataset names are preserved:

- `shared`
- `shared:forex`
- `shared:forex_interbank`
- `shared:stocks`
- `shared:commodities`
- `shared:crypto`
- `shared:indices`
- `shared:bonds`
- `shared:etfs`
- `shared:mutual_funds`
- `shared:pumps`
- `shared:economy`
- `shared:local`

A shared topic publishes the changed record and identifies its dataset in the topic. It does not send a full re-query of the entire shared response on every change.

## Server messages

Connection acknowledgement:

```json
{
  "event": "connected",
  "path": "/ws",
  "subscribedTopics": ["forex", "shared"],
  "now": "2026-12-28T00:00:00.000Z"
}
```

Update envelope:

```json
{
  "topic": "forex:USDGHS",
  "event": "updated",
  "publishedAt": "2026-12-28T00:00:00.000Z",
  "data": {
    "operation": "updated",
    "collection": "forexes",
    "id": "USDGHS",
    "document": {
      "code": "USDGHS",
      "currentPrice": 10.5
    }
  }
}
```

The `event` is `created`, `updated`, or `deleted`. For deletes, the server requests MongoDB's pre-image when available; otherwise `document` may be null and `documentKey` contains the deleted record identifier. For updates and inserts, `document` contains the latest document returned by MongoDB's change stream.

## Browser example

```js
const ws = new WebSocket("wss://<api-host>/ws?token=<short-lived-jwt>&topics=forex,shared");

ws.addEventListener("message", ({ data }) => {
  const update = JSON.parse(data);
  if (update.event === "updated" || update.event === "created") {
    // Update the relevant item in your client-side state/cache.
    console.log(update.topic, update.data.document);
  } else if (update.event === "deleted") {
    // Remove update.data.id from the relevant client-side collection.
    console.log("Deleted", update.topic, update.data.id);
  }
});

ws.addEventListener("open", () => {
  ws.send(JSON.stringify({ type: "subscribe", topic: "crypto" }));
});
```

## How updates are detected

The server listens to MongoDB change streams at database level. This captures writes made by API routes, background jobs, and external scraper processes that write to the same MongoDB database. It does not depend on each GET controller manually publishing an event.

**MongoDB requirement:** change streams require a replica set or sharded cluster. MongoDB Atlas supports this. A standalone local MongoDB server will not provide change streams.

The WebSocket server uses Redis Pub/Sub when `REDIS_URL` (or the supported `REDIS_HOST` configuration) is available. Each API instance publishes database changes to the shared channel and relays messages to its own connected clients. If Redis is unavailable, the process falls back to local delivery; cross-instance delivery is therefore unavailable until Redis recovers. MongoDB change streams remain the source of change detection.


## Delivery and operational limits

- Every connection is authenticated using the API's bearer JWT or active API key rules. Browser origins are checked against the API's configured CORS origin allow-list. Non-browser clients without an `Origin` header are allowed.
- Each connection can hold up to 100 subscriptions. Messages are limited to 16 KiB.
- The server sends WebSocket protocol ping frames every 30 seconds and terminates unresponsive clients.
- A slow client whose outgoing buffer reaches 1 MiB is not sent additional messages until it catches up.
- Change streams restart with bounded exponential backoff after an error or close. Resume tokens are retained in process memory while the process remains alive; a process restart begins from the current stream position, so events written while the process is down are not replayed.
- The stream publishes only collections mapped to public market datasets. User, API-key, and usage collections are deliberately excluded.
- Entity topics are derived from common identifiers such as code, symbol, ticker, bank code, company ID, country code, asset code, or pair. If a record has no recognized identifier, its MongoDB ID is used.
