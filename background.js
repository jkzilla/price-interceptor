// ---------------------------------------------------------------------------
// Price Interceptor — Background Service Worker (Manifest V3)
// ---------------------------------------------------------------------------
importScripts("config.js", "supabase.js");

// Pending queue for products waiting to be synced to Supabase
let syncQueue = [];
let isSyncing = false;

// Listen for messages from the content script and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "PRODUCTS_CAPTURED") {
    const products = message.products || [];
    const count = products.length;
    updateBadge(count, sender.tab?.id);

    // Queue new products for Supabase sync
    queueForSync(products);

    sendResponse({ ok: true });
  }

  if (message.type === "UPDATE_BADGE") {
    updateBadge(message.count, sender.tab?.id);
  }

  if (message.type === "CLEAR_PRODUCTS") {
    handleClearProducts().then(() => sendResponse({ ok: true }));
    return true; // async response
  }

  if (message.type === "GET_SUPABASE_PRODUCTS") {
    Supabase.getProducts(message.options || {})
      .then((products) => sendResponse({ ok: true, products }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "GET_SYNC_STATUS") {
    chrome.storage.local.get(
      { syncStatus: { synced: 0, pending: 0, lastSync: null, error: null } },
      (result) => sendResponse(result.syncStatus)
    );
    return true;
  }

  if (message.type === "EXPORT_CSV") {
    Supabase.getProducts({ limit: 10000 })
      .then((products) => sendResponse({ products: products || [] }))
      .catch(() => {
        // Fallback to local storage
        chrome.storage.local.get({ safewayProducts: [] }, (result) => {
          sendResponse({ products: result.safewayProducts });
        });
      });
    return true;
  }
});

// ---------------------------------------------------------------------------
// Supabase sync logic
// ---------------------------------------------------------------------------
function queueForSync(products) {
  if (!products || products.length === 0) return;

  // Also persist locally as a fallback
  chrome.storage.local.get({ safewayProducts: [] }, (result) => {
    const existing = result.safewayProducts || [];
    const existingKeys = new Set(
      existing.map((p) => p.name.trim().toLowerCase())
    );
    const newItems = products.filter(
      (p) => !existingKeys.has(p.name.trim().toLowerCase())
    );
    if (newItems.length > 0) {
      const merged = [...existing, ...newItems].slice(-5000);
      chrome.storage.local.set({ safewayProducts: merged });

      // Add new items to the sync queue
      syncQueue.push(...newItems);
      updateSyncStatus({ pending: syncQueue.length });
      debouncedSync();
    }
  });
}

let syncTimer = null;
function debouncedSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(flushSyncQueue, 2000);
}

async function flushSyncQueue() {
  if (isSyncing || syncQueue.length === 0) return;
  isSyncing = true;

  const batch = syncQueue.splice(0, syncQueue.length);

  try {
    await Supabase.upsertProducts(batch);
    const count = await Supabase.getProductCount();
    updateSyncStatus({
      synced: count,
      pending: syncQueue.length,
      lastSync: new Date().toISOString(),
      error: null,
    });
    console.log(`[Price Interceptor] Synced ${batch.length} products to Supabase (${count} total)`);
  } catch (err) {
    console.error("[Price Interceptor] Supabase sync failed:", err.message);
    // Put failed items back in the queue for retry
    syncQueue.unshift(...batch);
    updateSyncStatus({
      pending: syncQueue.length,
      error: err.message,
    });
    // Retry after 10 seconds
    setTimeout(flushSyncQueue, 10000);
  } finally {
    isSyncing = false;
  }
}

async function handleClearProducts() {
  // Clear Supabase
  try {
    await Supabase.clearProducts();
  } catch (err) {
    console.error("[Price Interceptor] Failed to clear Supabase:", err.message);
  }

  // Clear local storage
  chrome.storage.local.set({ safewayProducts: [] });
  syncQueue = [];
  updateSyncStatus({ synced: 0, pending: 0, lastSync: null, error: null });

  // Clear badge on all Safeway tabs
  chrome.tabs.query({ url: "*://*.safeway.com/*" }, (tabs) => {
    for (const tab of tabs) {
      chrome.action.setBadgeText({ text: "", tabId: tab.id });
    }
  });
}

function updateSyncStatus(partial) {
  chrome.storage.local.get(
    { syncStatus: { synced: 0, pending: 0, lastSync: null, error: null } },
    (result) => {
      const status = { ...result.syncStatus, ...partial };
      chrome.storage.local.set({ syncStatus: status });
    }
  );
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------
function updateBadge(count, tabId) {
  const text = count > 0 ? String(count) : "";
  const opts = { text };
  if (tabId) opts.tabId = tabId;

  chrome.action.setBadgeText(opts);
  chrome.action.setBadgeBackgroundColor({ color: "#e53935" });
}

// On install / update, set initial state
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get({ safewayProducts: [] }, (result) => {
    if (!result.safewayProducts) {
      chrome.storage.local.set({ safewayProducts: [] });
    }
  });
});
