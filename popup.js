// ---------------------------------------------------------------------------
// Price Interceptor — Popup Script (with Supabase integration)
// ---------------------------------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
  const listEl = document.getElementById("product-list");
  const countEl = document.getElementById("product-count");
  const searchInput = document.getElementById("search-input");
  const sortSelect = document.getElementById("sort-select");
  const btnExport = document.getElementById("btn-export");
  const btnClear = document.getElementById("btn-clear");
  const syncIndicator = document.getElementById("sync-indicator");
  const syncText = document.getElementById("sync-text");

  let allProducts = [];

  // ---- Normalise Supabase rows (snake_case) to our internal format ----
  function normaliseRow(row) {
    if (row.regular_price !== undefined) {
      return {
        name: row.name,
        regularPrice: row.regular_price,
        salePrice: row.sale_price,
        unitPrice: row.unit_price,
        image: row.image_url,
        url: row.page_url,
        searchQuery: row.search_query,
        category: row.category,
        source: row.source,
        sku: row.sku,
        capturedAt: row.captured_at,
      };
    }
    return row; // already in local format
  }

  // ---- Load products: try Supabase first, fall back to local ----
  function loadProducts() {
    setSyncStatus("syncing", "Loading from Supabase…");

    chrome.runtime.sendMessage(
      { type: "GET_SUPABASE_PRODUCTS", options: { limit: 5000 } },
      (response) => {
        if (response && response.ok && response.products && response.products.length > 0) {
          allProducts = response.products.map(normaliseRow);
          setSyncStatus("ok", `${allProducts.length} products in Supabase`);
          render();
        } else {
          // Fallback to local storage
          chrome.storage.local.get({ safewayProducts: [] }, (result) => {
            allProducts = result.safewayProducts || [];
            if (response && !response.ok) {
              setSyncStatus("error", "Supabase error — showing local data");
            } else {
              setSyncStatus("ok", `${allProducts.length} products (local)`);
            }
            render();
          });
        }
      }
    );
  }

  // ---- Also try to get live data from active tab ----
  function fetchLiveProducts() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab || !tab.url || !tab.url.includes("safeway.com")) return;
      chrome.tabs.sendMessage(
        tab.id,
        { type: "GET_CURRENT_PRODUCTS" },
        (response) => {
          if (chrome.runtime.lastError || !response) return;
          if (response.products && response.products.length > 0) {
            mergeProducts(response.products);
            render();
          }
        }
      );
    });
  }

  function mergeProducts(incoming) {
    const existingKeys = new Set(
      allProducts.map((p) => p.name.trim().toLowerCase())
    );
    for (const p of incoming) {
      const key = p.name.trim().toLowerCase();
      if (!existingKeys.has(key)) {
        allProducts.push(p);
        existingKeys.add(key);
      }
    }
  }

  // ---- Sync status UI ----
  function setSyncStatus(state, text) {
    syncIndicator.className = "sync-dot sync-dot-" + state;
    syncText.textContent = text;
  }

  function refreshSyncStatus() {
    chrome.runtime.sendMessage({ type: "GET_SYNC_STATUS" }, (status) => {
      if (!status) return;
      if (status.error) {
        setSyncStatus("error", `Sync error: ${status.error}`);
      } else if (status.pending > 0) {
        setSyncStatus("syncing", `Syncing ${status.pending} products…`);
      } else if (status.synced > 0) {
        const timeStr = status.lastSync
          ? new Date(status.lastSync).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
        setSyncStatus("ok", `${status.synced} in Supabase${timeStr ? " · " + timeStr : ""}`);
      }
    });
  }

  // ---- Sorting ----
  function sortProducts(products) {
    const mode = sortSelect.value;
    const sorted = [...products];
    switch (mode) {
      case "name-asc":
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case "name-desc":
        sorted.sort((a, b) => b.name.localeCompare(a.name));
        break;
      case "price-asc":
        sorted.sort(
          (a, b) =>
            (a.salePrice ?? a.regularPrice ?? 999) -
            (b.salePrice ?? b.regularPrice ?? 999)
        );
        break;
      case "price-desc":
        sorted.sort(
          (a, b) =>
            (b.salePrice ?? b.regularPrice ?? 0) -
            (a.salePrice ?? a.regularPrice ?? 0)
        );
        break;
      case "recent":
      default:
        sorted.sort(
          (a, b) => new Date(b.capturedAt || 0) - new Date(a.capturedAt || 0)
        );
    }
    return sorted;
  }

  // ---- Filtering ----
  function filterProducts(products) {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.searchQuery && p.searchQuery.toLowerCase().includes(q))
    );
  }

  // ---- Render ----
  function render() {
    const filtered = filterProducts(allProducts);
    const sorted = sortProducts(filtered);

    countEl.textContent = allProducts.length;

    if (sorted.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <p>${
            allProducts.length === 0
              ? "No prices captured yet."
              : "No products match your filter."
          }</p>
          <p class="hint">${
            allProducts.length === 0
              ? 'Browse or search on <strong>safeway.com</strong> to start capturing prices.'
              : "Try a different search term."
          }</p>
        </div>`;
      return;
    }

    listEl.innerHTML = sorted.map(productCardHTML).join("");
  }

  function productCardHTML(p) {
    const displayPrice = p.salePrice ?? p.regularPrice;
    const hasDiscount = p.salePrice != null && p.regularPrice != null;
    const priceClass = hasDiscount ? "price-current price-sale" : "price-current";

    const thumb = p.image
      ? `<img class="product-thumb" src="${escapeAttr(p.image)}" alt="" />`
      : `<div class="product-thumb-placeholder">🛒</div>`;

    const originalPrice = hasDiscount
      ? `<span class="price-original">$${p.regularPrice.toFixed(2)}</span>`
      : "";

    const unitPrice = p.unitPrice
      ? `<span class="tag">${escapeHTML(p.unitPrice)}</span>`
      : "";

    const saleTag = hasDiscount ? '<span class="tag tag-sale">SALE</span>' : "";
    const sourceTag =
      p.source === "api" ? '<span class="tag tag-api">API</span>' : "";

    const category = p.category
      ? `<span class="tag">${escapeHTML(p.category)}</span>`
      : "";

    const time = p.capturedAt
      ? new Date(p.capturedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";

    return `
      <div class="product-card">
        ${thumb}
        <div class="product-info">
          <div class="product-name" title="${escapeAttr(p.name)}">${escapeHTML(
      p.name
    )}</div>
          <div class="product-prices">
            <span class="${priceClass}">$${displayPrice != null ? displayPrice.toFixed(2) : "—"}</span>
            ${originalPrice}
          </div>
          <div class="product-meta">
            ${saleTag}${sourceTag}${unitPrice}${category}
            ${time ? `<span>${time}</span>` : ""}
          </div>
        </div>
      </div>`;
  }

  // ---- Export CSV (pulls from Supabase via background) ----
  btnExport.addEventListener("click", () => {
    setSyncStatus("syncing", "Exporting…");

    chrome.runtime.sendMessage({ type: "EXPORT_CSV" }, (response) => {
      const products = (response?.products || []).map(normaliseRow);
      if (products.length === 0) {
        setSyncStatus("error", "No data to export");
        return;
      }

      const headers = [
        "Name",
        "Regular Price",
        "Sale Price",
        "Unit Price",
        "Category",
        "Search Query",
        "URL",
        "Captured At",
        "Source",
        "SKU",
      ];

      const rows = products.map((p) => [
        csvEscape(p.name),
        p.regularPrice ?? "",
        p.salePrice ?? "",
        csvEscape(p.unitPrice || ""),
        csvEscape(p.category || ""),
        csvEscape(p.searchQuery || ""),
        csvEscape(p.url || ""),
        p.capturedAt || "",
        p.source || "",
        csvEscape(p.sku || ""),
      ]);

      const csv =
        headers.join(",") + "\n" + rows.map((r) => r.join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = `safeway-prices-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setSyncStatus("ok", `Exported ${products.length} products`);
    });
  });

  // ---- Clear (removes from both Supabase and local) ----
  btnClear.addEventListener("click", () => {
    if (!confirm("Clear all captured prices? This will also delete data from Supabase.")) return;
    setSyncStatus("syncing", "Clearing…");
    chrome.runtime.sendMessage({ type: "CLEAR_PRODUCTS" }, () => {
      allProducts = [];
      render();
      setSyncStatus("ok", "All data cleared");
    });
  });

  // ---- Event listeners ----
  searchInput.addEventListener("input", render);
  sortSelect.addEventListener("change", render);

  // ---- Listen for live updates from content script ----
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "PRODUCTS_CAPTURED" && msg.products) {
      mergeProducts(msg.products);
      render();
      refreshSyncStatus();
    }
  });

  // ---- Helpers ----
  function escapeHTML(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function escapeAttr(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function csvEscape(str) {
    if (!str) return "";
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  // ---- Init ----
  loadProducts();
  fetchLiveProducts();
  setInterval(refreshSyncStatus, 5000);
});
