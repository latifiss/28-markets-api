# 28 Markets API

A versioned financial-market data API for currencies, equities, indices, commodities, economic indicators, treasury securities, crypto assets and market events.

## API base URL

`https://<your-render-service>.onrender.com/api/v1`

All `/api/v1` endpoints and the root API information endpoint require either a bearer JWT or an API key. The only API bootstrap exceptions are `POST /auth/register` and `POST /auth/login`; operational health checks remain public for Render. Send credentials using:

```http
X-API-Key: <your-api-key>
# or
Authorization: Bearer <your-jwt>
```

Create and manage API keys using an account JWT:

- `POST /auth/register`
- `POST /auth/login`
- `GET /auth/me`
- `GET /auth/api-keys`
- `POST /auth/api-keys`
- `DELETE /auth/api-keys/:keyId`

The API key is displayed once when created. Only a SHA-256 hash is stored. Never send API keys in query parameters or URLs.

## Market-data resources

| Resource | Base path | Examples |
|---|---|---|
| Crypto assets | `/crypto` | `GET /`, `GET /symbols/:symbol`, `GET /symbols/:symbol/history` |
| Market indices | `/indices` | `GET /`, `GET /:code`, `GET /:code/history` |
| FX pairs | `/forex/pairs` | `GET /`, `GET /:code`, `GET /:code/history` |
| Interbank FX | `/forex/interbank-pairs` | `GET /`, `GET /:id`, `GET /:id/history` |
| Commodities | `/commodities` | `GET /`, `GET /:code`, `GET /:code/history` |
| Gold prices | `/gold/prices` | `GET /`, `GET /:code`, `GET /:code/history` |
| Fuel prices | `/pumps` | `GET /`, `GET /brands`, `GET /averages/petrol?date=YYYY-MM-DD`, `GET /averages/diesel?date=YYYY-MM-DD`, `GET /averages/petrol/history?range=3m`, `GET /averages/diesel/history?range=3m`, custom history via `start_date`/`end_date`, `GET /:brand_code`, `GET /:brand_code/history` |
| Economic indicators | `/economic-indicators` | `GET /interest-rate`, `GET /inflation-rate/latest`, `GET /indicators/latest-all` |
| Economic observations | `/economic-data` | `GET /catalog`, `GET /observations`, `GET /observations/latest`, `GET /observations/:id` |
| Treasury bonds | `/treasury/bonds` | `GET /`, `GET /active`, `GET /highest-yielding`, `GET /:id` |
| Equities | `/equities` | `GET /profiles/:company_id`, `GET /price-history/:company_id`, `GET /exchanges/:exchangeSymbol/market-movers`, `GET /companies/:company_id/overview` |
| Market events | `/events` | `GET /`, `GET /latest`, `GET /upcoming`, `GET /search`, `GET /:id`, `GET /codes/:code` |

Economic observation filters include country, sector, institution, metric, period, location, grade and observed-at date range. See `docs/economic-api.md` for the full schema and examples. The legacy `/economy/records` path remains available as an alias.

New integrations should prefer the readable resource-oriented aliases documented in `docs/api-v1.md`. Existing paths remain available for backward compatibility. The route modules also expose history, statistics, dividends, earnings, financials, holders, bulk-ingestion and administrative operations.

## Historical price ranges

All supported price-history endpoints accept the same UTC date filters:

| Query | Meaning |
|---|---|
| `range=1d` | Current UTC calendar day |
| `range=1w` | Latest five dates with actual observations for weekday-traded markets; seven calendar days for crypto and fuel-price histories |
| `range=1m`, `3m`, `6m` | Calendar month ranges |
| `range=ytd` | January 1 of the current UTC year through today |
| `range=1y`, `2y`, `5y`, `10y`, `20y` | Calendar-year ranges |
| `range=all` | All available history |

Use custom inclusive dates instead of `range`:

```http
GET /api/v1/forex/pairs/USDGHS/history?start_date=2026-05-20&end_date=2026-10-30
```

Both custom dates are required in `YYYY-MM-DD` format. The API rejects invalid dates, future end dates, reversed date ranges, and requests that combine a range with custom dates. History records are returned oldest-first; the API does not manufacture missing daily observations. Use `limit` to cap returned records. Responses include the selected range, resolved date bounds, and record count while retaining resource-specific price/yield fields.

The common query contract applies to forex, interbank forex, crypto asset history and coin-market history, equities, indices, commodities, GoldBod, bonds, individual pump brands, and average petrol/diesel histories. For weekday-traded markets, `range=1w` selects the latest five UTC dates with actual observations (preserving all records on those dates); crypto and fuel-price histories retain a seven-calendar-day window.

## Authentication and authorization

- Every `/api/v1` endpoint requires a valid API key or bearer JWT, including GET, HEAD, POST, PUT, PATCH and DELETE.
- Only `POST /auth/register` and `POST /auth/login` are exempt so users can obtain credentials. `/health/live` and `/health/ready` remain public for platform health checks; CORS OPTIONS preflight is also unauthenticated.
- All operations that change stored market data require an authenticated administrator. Read-only POST operations for bulk queries/exports and treasury calculations require authentication but do not require administrator privileges.
- Administrator access is granted by the account `role: admin` or the `MARKET_DATA_ADMIN_USER_IDS` allowlist.
- Account and API-key management endpoints require a bearer JWT.

## Rate limits

Redis-backed token buckets apply across all Render instances:

- Authenticated reads: 600 requests/minute per account by default.
- Mutations: 60 requests/minute per account by default.
- IP ingress guard: 1,200 requests/minute per source IP by default.
- Login and registration: 10 attempts per 15 minutes per IP by default.

Tune with `API_RATE_LIMIT_MAX`, `API_WRITE_RATE_LIMIT_MAX`, `API_IP_RATE_LIMIT_MAX`, and `AUTH_RATE_LIMIT_MAX`. Limits are global service-abuse controls and apply consistently to every API consumer. Redis failure returns HTTP 503 rather than silently disabling protection.

Rate-limited responses use HTTP 429 with `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`, and a machine-readable error code.

## Response and operational behavior

- JSON responses; resource handlers retain their existing domain-specific response fields during this route migration.
- `/health/live` is process liveness; `/health/ready` checks MongoDB and Redis readiness. These two platform health probes remain public so Render can monitor the service.
- Authenticated responses bypass the shared public response cache; the API no longer serves anonymous market-data reads.
- Mutations are protected centrally before they reach route handlers.

## Load testing

An authenticated k6 scenario is provided at `load-tests/public-api.js`. It tests sustained throughput and a burst. See `docs/production-foundation.md` for the 50-million-requests/day test procedure and rate-limit configuration. Passing the script is a prerequisite for capacity claims, not a guarantee of production capacity.

## Compatibility

The versioned `/api/v1` namespace is the canonical interface. The old unversioned `/api/*` routes are intentionally not mounted in this versioned router. Update clients to the paths above before deploying this branch.
