# Realtime WebSockets

The API exposes a WebSocket endpoint for database-driven real-time updates. REST GET endpoints remain unchanged and continue to work. Clients connect once and receive new/updated/deleted records automatically without polling or making another GET request.

## Endpoint

- WebSocket URL: `ws://<host>:<port>/ws`
- Production: `wss://<api-host>/ws`
- Optional custom path: set `WS_PATH=/ws`.

Subscribe on connection:

```text
wss://<api-host>/ws?topics=forex,crypto,shared
```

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

The shared REST endpoints are also covered. Subscribe to `shared` to receive changes from every dataset exposed by the shared endpoint, or use a dataset-specific shared topic:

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

The `event` is `created`, `updated`, or `deleted`. For deletes, `document` is null and `documentKey` contains the deleted record identifier. For updates and inserts, `document` contains the latest document returned by MongoDB's change stream.

## Browser example

```js
const ws = new WebSocket("wss://<api-host>/ws?topics=forex,shared");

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

The WebSocket server is initialized by the API process. If the API is deployed as multiple independent instances, each instance needs a cross-instance pub/sub layer (for example Redis) so every connected client receives updates regardless of which instance accepted the connection.
