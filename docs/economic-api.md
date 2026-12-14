# Economic Data API

The Economic Data API stores observations from Ghanaian institutions and markets across seven sectors. It supports both headline numeric values and structured measurements such as price ladders, trade flows, tonnage, rates and operational statistics.

## Base URL

`/api/v1/economic-data`

All endpoints require an API key or bearer JWT.

## Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/catalog` | List supported sectors and tracked metrics |
| POST | `/observations` | Create one observation |
| POST | `/observations/bulk` | Import 1–1,000 observations |
| GET | `/observations` | Search and paginate observations |
| GET | `/observations/latest` | Get the latest observation for each metric |
| GET | `/observations/:id` | Get one observation |
| PATCH | `/observations/:id` | Update an observation |
| DELETE | `/observations/:id` | Delete an observation |

## Query parameters

### List observations

`GET /observations`

| Parameter | Description |
| --- | --- |
| `country` | Country name; defaults to `Ghana` |
| `sector` | One of the supported sector slugs |
| `institution` | Institution or data provider |
| `metric` | Metric name |
| `period` | Source reporting period |
| `location` | Market, region, port or other location |
| `grade` | Commodity or product grade |
| `from` | Inclusive observation timestamp (ISO 8601) |
| `to` | Inclusive observation timestamp (ISO 8601) |
| `page` | Page number; defaults to `1` |
| `limit` | Page size; defaults to `50`, maximum `500` |
| `sortBy` | `observed_at`, `createdAt`, `metric` or `institution` |
| `sortOrder` | `asc` or `desc`; defaults to `desc` |

Example:

`GET /observations?country=Ghana&sector=minerals-precious-metals&institution=GoldBod&from=2026-12-01T00:00:00.000Z&page=1&limit=50`

### Latest observations

`GET /observations/latest`

Supports `country` and optional `sector`. The response contains the latest observation grouped by sector, metric and institution.

## Create an observation

Example: GoldBod approved purchase price.

```json
{
  "sector": "minerals-precious-metals",
  "institution": "GoldBod",
  "metric": "AM approved purchase price",
  "indicator": "price_per_gram",
  "value": 1250.5,
  "unit": "GHS/gram",
  "currency": "GHS",
  "period": "2026-12-12-AM",
  "frequency": "daily",
  "observed_at": "2026-12-12T08:00:00.000Z",
  "source": "GoldBod",
  "values": {
    "price_per_pound": 9289.22,
    "price_per_gram": 1250.5,
    "lbma_fix": 4300,
    "bog_financing_fx_rate": 10.8
  },
  "metadata": {
    "fix": "AM",
    "buyer_tier": "tier-1"
  }
}
```

## Observation fields

- `country`: Country the observation describes. Defaults to `Ghana`.
- `sector`: Required sector slug from the catalog.
- `institution`: Required publishing institution or data provider.
- `metric`: Required human-readable metric name.
- `indicator`: Required machine-friendly indicator identifier.
- `value`: Optional primary numeric value.
- `values`: Optional object for related values, breakdowns and measurements.
- `unit` and `currency`: Units for interpreting numeric values. Not every value is denominated in GHS.
- `observed_at`: Time the measurement applies to, not ingestion time.
- `period` and `frequency`: Reporting period and update frequency.
- `location` and `grade`: Market/location and commodity grade, when relevant.
- `source` and `source_url`: Provenance.
- `notes` and `metadata`: Additional context and source-specific dimensions.

## Supported sectors

- `minerals-precious-metals`: GoldBod pricing, buyer spreads, assay/purity, ASM/export allocations, diamonds, lithium, bauxite and manganese.
- `agriculture-cash-crops`: COCOBOD producer prices and port arrivals, GCX bids/asks and warehouse receipts, foodstuff prices, fertilizer and inputs.
- `energy-utilities`: NPA price floors and levies, BDC/OMC wholesale and pump prices, GRIDCo generation, load and curtailment.
- `fixed-income-fx-banking`: GFIM bonds/bills, repo and commercial paper, interbank/street FX, bank treasury rates.
- `ports-trade-payments`: GPHA/ICUMS vessel, dwell and TEU data, customs trade flows, GhIPSS and mobile-money activity.
- `macroeconomic-inflation`: GSS GDP, CPI and PPI; BoG CIEA, sentiment and core inflation.
- `monetary-fiscal-external`: BoG policy/money supply/banking health; MoF debt/revenue/expenditure; reserves, remittances and FDI.

## Backwards compatibility

The original `/api/v1/economy/records` endpoints remain available as aliases. New integrations should use `/api/v1/economic-data/observations`.

The separate legacy indicator collection remains under `/api/v1/economic-indicators`.
