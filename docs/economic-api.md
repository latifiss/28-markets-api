# Economic Data API

Base URL: `/api/v1/economy`

The API stores Ghana-focused observations across seven sectors. Country defaults to `Ghana` when omitted. Values are deliberately flexible because the source feeds contain prices, percentages, tonnage, trade flows, rates, operational counts and nested breakdowns.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/catalog` | Sector and metric catalog |
| POST | `/records` | Create one observation |
| POST | `/records/bulk` | Import 1–1,000 observations |
| GET | `/records` | Filter and paginate observations |
| GET | `/records/latest` | Latest observation per institution/metric |
| GET | `/records/:id` | Fetch one observation |
| PATCH | `/records/:id` | Update an observation |
| DELETE | `/records/:id` | Delete an observation |

### Query parameters

`GET /records` supports `country`, `sector`, `institution`, `metric`, `period`, `location`, `grade`, `from`, `to`, `page`, `limit`, `sortBy` and `sortOrder`.

`GET /records/latest` supports `country` and optional `sector`.

### Example: GoldBod price observation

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

### Example: foodstuff market survey

```json
{
  "sector": "agriculture-cash-crops",
  "institution": "Open Markets and Inputs",
  "metric": "Wholesale foodstuff survey",
  "indicator": "tomato_crate_price",
  "value": 850,
  "unit": "GHS/crate",
  "currency": "GHS",
  "location": "Techiman",
  "period": "2026-W50",
  "frequency": "weekly",
  "values": {
    "tomato_crate_price": 850,
    "maize_100kg_bag": 1200,
    "beans_100kg_bag": 1800,
    "yam_100_tubers": 950
  }
}
```

### Observation design

- `value` is the primary numeric value when a metric has one headline value.
- `values` stores related measurements, components, price ladders, currency exposures or breakdowns.
- `unit` and `currency` make values interpretable; do not assume every metric is denominated in GHS.
- `observed_at` is the date/time the source measurement applies to, not necessarily the ingestion time.
- `period`, `frequency`, `location`, `grade`, `source` and `source_url` retain source context.
- `metadata` is reserved for source-specific dimensions that do not warrant first-class fields.

## Sectors covered

- `minerals-precious-metals`: GoldBod pricing, buyer spreads, assay/purity, ASM/export allocations, diamonds, lithium, bauxite and manganese.
- `agriculture-cash-crops`: COCOBOD producer prices and port arrivals, GCX bids/asks and warehouse receipts, foodstuff prices, fertilizer and inputs.
- `energy-utilities`: NPA price floors and levies, BDC/OMC wholesale and pump prices, GRIDCo generation, load and curtailment.
- `fixed-income-fx-banking`: GFIM bonds/bills, repo and commercial paper, interbank/street FX, bank treasury rates.
- `ports-trade-payments`: GPHA/ICUMS vessel, dwell and TEU data, customs HS-code trade flows, GhIPSS and mobile-money activity.
- `macroeconomic-inflation`: GSS GDP, CPI and PPI; BoG CIEA, sentiment and core inflation.
- `monetary-fiscal-external`: BoG MPR/GRR/money supply/banking health; MoF debt/revenue/expenditure; reserves, remittances and FDI.

## Existing indicator API

The existing routes remain available under `/api/v1/economic-indicators`. Their models now include `country`, defaulting to `Ghana` for newly created records. The new `/api/v1/economy` resource is the extensible observation API for the additional sector feeds.
