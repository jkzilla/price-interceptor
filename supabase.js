// ---------------------------------------------------------------------------
// Price Interceptor — Lightweight Supabase REST Client
//
// Uses Supabase's PostgREST API directly via fetch (no SDK needed).
// This keeps the extension lightweight and avoids bundler requirements.
// ---------------------------------------------------------------------------

const Supabase = {
  // ---- Core request helper ----
  async _request(method, table, { body, query, headers: extra } = {}) {
    const url = new URL(`${CONFIG.SUPABASE_URL}/rest/v1/${table}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
    }

    const headers = {
      apikey: CONFIG.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : "return=minimal",
      ...extra,
    };

    const opts = { method, headers };
    if (body) opts.body = JSON.stringify(body);

    const res = await fetch(url.toString(), opts);

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Supabase ${method} ${table}: ${res.status} — ${errBody}`);
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return res.json();
    }
    return null;
  },

  // ---- Insert products (upsert by name to avoid duplicates) ----
  async upsertProducts(products) {
    if (!products || products.length === 0) return [];

    const rows = products.map((p) => ({
      name: p.name,
      regular_price: p.regularPrice,
      sale_price: p.salePrice,
      unit_price: p.unitPrice,
      image_url: p.image,
      page_url: p.url,
      search_query: p.searchQuery || null,
      category: p.category || null,
      source: p.source || "dom",
      sku: p.sku || null,
      captured_at: p.capturedAt || new Date().toISOString(),
    }));

    // Batch in chunks of 100 to stay within payload limits
    const BATCH_SIZE = 100;
    const results = [];

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      const data = await this._request("POST", "products", {
        body: batch,
        headers: {
          Prefer: "return=representation,resolution=merge-duplicates",
        },
        query: { on_conflict: "name" },
      });
      if (data) results.push(...data);
    }

    return results;
  },

  // ---- Fetch all products (with optional filters) ----
  async getProducts({ search, sortBy, sortAsc, limit } = {}) {
    const query = {
      select: "*",
      order: sortBy
        ? `${sortBy}.${sortAsc ? "asc" : "desc"}`
        : "captured_at.desc",
    };

    if (limit) query.limit = String(limit);
    if (search) query.name = `ilike.*${search}*`;

    return this._request("GET", "products", { query });
  },

  // ---- Get product count ----
  async getProductCount() {
    const res = await fetch(
      `${CONFIG.SUPABASE_URL}/rest/v1/products?select=count`,
      {
        headers: {
          apikey: CONFIG.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`,
          Prefer: "count=exact",
          "Range-Unit": "items",
          Range: "0-0",
        },
      }
    );
    const range = res.headers.get("content-range") || "";
    const match = range.match(/\/(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  },

  // ---- Delete all products ----
  async clearProducts() {
    // PostgREST requires a filter to DELETE; use a universal filter
    return this._request("DELETE", "products", {
      query: { id: "gt.0" },
    });
  },
};
