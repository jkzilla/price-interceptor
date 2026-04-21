# Price Interceptor

A Chrome extension that automatically captures product prices as you browse and search on [safeway.com](https://www.safeway.com), with all data stored in **Supabase**.

## Features

- **Automatic price capture** — Grabs product names, prices, sale prices, and unit prices as you scroll through search results and category pages
- **Dual capture strategy** — Scrapes the visible DOM *and* intercepts Safeway's API responses for maximum coverage
- **Supabase cloud storage** — All captured prices are synced to a Supabase Postgres database in real time
- **Local fallback** — Data is also cached in `chrome.storage.local` in case Supabase is unreachable
- **Live sync status** — Popup shows connection status with Supabase (syncing, synced, error)
- **MutationObserver + scroll listener** — Detects dynamically loaded products (infinite scroll, lazy loading)
- **Live badge count** — Shows how many products have been captured on the extension icon
- **Search & sort** — Filter captured products by name/category; sort by price, name, or recency
- **CSV export** — One-click export of all captured data to a CSV file

## Supabase Setup

1. Create a project at [supabase.com](https://supabase.com)
2. Open the **SQL Editor** in your Supabase dashboard
3. Run the contents of `supabase-migration.sql` to create the `products` table
4. Go to **Project Settings → API** and copy your:
   - **Project URL** (e.g. `https://abcdef.supabase.co`)
   - **anon / public key**
5. Paste them into `config.js`:
   ```js
   const CONFIG = {
     SUPABASE_URL: "https://YOUR_PROJECT_ID.supabase.co",
     SUPABASE_ANON_KEY: "YOUR_ANON_KEY_HERE",
   };
   ```

## Installation

1. Complete the Supabase setup above
2. Open Chrome and go to `chrome://extensions/`
3. Enable **Developer mode** (toggle in the top-right)
4. Click **Load unpacked**
5. Select this `price-interceptor` folder
6. Navigate to [safeway.com](https://www.safeway.com) and start browsing!

## Usage

1. Browse or search for products on Safeway's website
2. The extension icon badge will show the count of captured prices
3. Click the extension icon to view, filter, sort, and export captured prices
4. The sync status bar shows whether data is being synced to Supabase
5. Use **Export CSV** to download all data for analysis in a spreadsheet
6. Query the `products` table directly in Supabase for advanced analysis

## How It Works

### DOM Scraping
The content script uses multiple CSS selector strategies to find product cards on the page. A `MutationObserver` watches for new elements added to the DOM (e.g. infinite scroll), and a scroll listener triggers re-scans.

### API Interception
The extension monkey-patches `fetch()` and `XMLHttpRequest` to intercept Safeway's internal API responses. When product data is returned as JSON, it's parsed and captured directly — this is more reliable than DOM scraping since it gets structured data.

### Data Flow
```
Safeway.com page
  ├─ DOM scraping (MutationObserver + scroll)
  └─ API interception (fetch / XHR)
        │
        ▼
  content.js → background.js
        │              │
        ▼              ▼
  chrome.storage    Supabase
  (local cache)     (cloud DB)
        │              │
        └──────┬───────┘
               ▼
  popup.js (display, filter, sort, export)
```

## Files

| File | Description |
|------|-------------|
| `manifest.json` | Chrome extension manifest (Manifest V3) |
| `config.js` | Supabase URL and anon key (edit this!) |
| `supabase.js` | Lightweight Supabase REST client (no SDK) |
| `content.js` | Content script injected into Safeway pages |
| `background.js` | Service worker — syncs to Supabase, badge updates |
| `popup.html/js/css` | Extension popup UI with sync status |
| `supabase-migration.sql` | SQL to create the `products` table |
| `icons/` | Extension icons |

## Database Schema

| Column | Type | Description |
|--------|------|-------------|
| `id` | `BIGINT` | Auto-increment primary key |
| `name` | `TEXT UNIQUE` | Product name (used for dedup) |
| `regular_price` | `NUMERIC(10,2)` | Regular price |
| `sale_price` | `NUMERIC(10,2)` | Sale / member price |
| `unit_price` | `TEXT` | Price per unit string |
| `image_url` | `TEXT` | Product image URL |
| `page_url` | `TEXT` | Safeway page URL where captured |
| `search_query` | `TEXT` | Search query that surfaced this product |
| `category` | `TEXT` | Product category |
| `source` | `TEXT` | `dom` or `api` |
| `sku` | `TEXT` | SKU / UPC if available |
| `captured_at` | `TIMESTAMPTZ` | When the product was first seen |
| `created_at` | `TIMESTAMPTZ` | Row creation time |
| `updated_at` | `TIMESTAMPTZ` | Last update time |

## Notes

- Safeway uses React with dynamically generated class names that may change between deploys. The extension uses multiple fallback selector strategies to handle this.
- Local cache is capped at 5,000 items; Supabase has no such limit.
- The extension only activates on `*.safeway.com` domains.
- The Supabase client uses the PostgREST API directly (no `@supabase/supabase-js` SDK needed), keeping the extension lightweight.
