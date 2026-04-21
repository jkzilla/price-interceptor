(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // Config – selector strategies (ordered by specificity). Safeway's React app
  // uses dynamically-generated class names, so we layer several approaches.
  // ---------------------------------------------------------------------------
  const SELECTOR_STRATEGIES = [
    // Strategy 1: data-testid based (most stable across deploys)
    {
      card: '[data-testid="product-card"], [data-testid="ItemCard"]',
      name: '[data-testid="product-title"], [data-testid="item-title"]',
      price: '[data-testid="product-price"], [data-testid="item-price"]',
      salePrice: '[data-testid="sale-price"], [data-testid="member-price"]',
      image: '[data-testid="product-image"] img, [data-testid="item-image"] img',
      unit: '[data-testid="unit-price"], [data-testid="price-per"]',
    },
    // Strategy 2: common Safeway class fragments
    {
      card: '.product-card-container, .product-item-container, .ProductCard, [class*="ProductCard"], [class*="product-card"]',
      name: '.product-title, [class*="ProductTitle"], [class*="product-name"], [class*="ProductName"]',
      price: '.product-price, [class*="ProductPrice"], [class*="product-price"]',
      salePrice: '[class*="SalePrice"], [class*="sale-price"], [class*="MemberPrice"], [class*="member-price"]',
      image: '.product-card-container img, [class*="ProductCard"] img',
      unit: '[class*="UnitPrice"], [class*="unit-price"], [class*="PricePer"], [class*="price-per"]',
    },
    // Strategy 3: ARIA & semantic fallback
    {
      card: 'article[role="group"], li[role="listitem"] > div, .grid > div > div',
      name: 'a[class*="product"], h2, h3, [aria-label]',
      price: 'span[class*="rice"], div[class*="rice"]',
      salePrice: 'span[class*="ale"], span[class*="ember"]',
      image: 'img[loading="lazy"], img[src*="product"]',
      unit: 'span[class*="nit"], div[class*="nit"]',
    },
  ];

  // Safeway also loads product data through XHR / fetch as JSON. We intercept
  // those network calls to capture structured data directly from the API.
  const API_PATTERNS = [
    /\/api\/v\d+\/products/i,
    /\/abs\/pub\/xapi\/search/i,
    /\/abs\/pub\/xapi\/pgmsearch/i,
    /\/abs\/pub\/xapi\/product/i,
  ];

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const capturedProducts = new Map(); // keyed by product name (normalised)
  let lastSendTimestamp = 0;
  const DEBOUNCE_MS = 1500;

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function normaliseKey(name) {
    return name.trim().toLowerCase().replace(/\s+/g, " ");
  }

  function parsePrice(text) {
    if (!text) return null;
    const cleaned = text.replace(/[^0-9.,]/g, "");
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  function extractTextContent(el, selector) {
    if (!el || !selector) return "";
    const target = el.querySelector(selector);
    return target ? target.textContent.trim() : "";
  }

  function extractImageSrc(el, selector) {
    if (!el || !selector) return "";
    const img = el.querySelector(selector);
    return img ? img.src || img.getAttribute("data-src") || "" : "";
  }

  function getCurrentSearchQuery() {
    const params = new URLSearchParams(window.location.search);
    return params.get("q") || params.get("query") || params.get("searchTerm") || "";
  }

  function getCurrentCategory() {
    const path = window.location.pathname;
    const match = path.match(/\/shop\/aisles\/([^/?#]+)/);
    return match ? match[1].replace(/-/g, " ") : "";
  }

  // ---------------------------------------------------------------------------
  // DOM Scraping
  // ---------------------------------------------------------------------------
  function scrapeProductCards() {
    let found = 0;

    for (const strategy of SELECTOR_STRATEGIES) {
      const cards = document.querySelectorAll(strategy.card);
      if (cards.length === 0) continue;

      cards.forEach((card) => {
        const rawName = extractTextContent(card, strategy.name);
        if (!rawName) return;

        const key = normaliseKey(rawName);
        if (capturedProducts.has(key)) return; // already captured

        const priceText = extractTextContent(card, strategy.price);
        const salePriceText = extractTextContent(card, strategy.salePrice);
        const unitText = extractTextContent(card, strategy.unit);
        const imageUrl = extractImageSrc(card, strategy.image);

        const regularPrice = parsePrice(priceText);
        const salePrice = parsePrice(salePriceText);

        if (regularPrice === null && salePrice === null) return; // skip if no price

        const product = {
          name: rawName,
          regularPrice,
          salePrice: salePrice !== regularPrice ? salePrice : null,
          unitPrice: unitText || null,
          image: imageUrl || null,
          url: window.location.href,
          searchQuery: getCurrentSearchQuery(),
          category: getCurrentCategory(),
          capturedAt: new Date().toISOString(),
          source: "dom",
        };

        capturedProducts.set(key, product);
        found++;
      });

      if (found > 0) break; // first working strategy wins
    }

    if (found > 0) debouncedSendToBackground();
    return found;
  }

  // ---------------------------------------------------------------------------
  // API / Fetch interception
  // ---------------------------------------------------------------------------
  function processApiProducts(data) {
    if (!data) return;

    // Safeway API responses nest products in various shapes
    const lists = [
      data?.products,
      data?.searchResult?.products,
      data?.items,
      data?.response?.docs,
      data?.primaryProducts?.items,
    ].filter(Boolean);

    let found = 0;

    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const rawName =
          item.name ||
          item.productName ||
          item.displayName ||
          item.description ||
          "";
        if (!rawName) continue;

        const key = normaliseKey(rawName);
        if (capturedProducts.has(key)) continue;

        const regularPrice =
          item.price ?? item.regularPrice ?? item.basePrice ?? null;
        const salePrice =
          item.salePrice ?? item.memberPrice ?? item.promoPrice ?? null;

        if (regularPrice === null && salePrice === null) continue;

        const product = {
          name: rawName,
          regularPrice: typeof regularPrice === "number" ? regularPrice : parsePrice(String(regularPrice)),
          salePrice:
            salePrice != null && salePrice !== regularPrice
              ? typeof salePrice === "number"
                ? salePrice
                : parsePrice(String(salePrice))
              : null,
          unitPrice: item.unitPrice || item.pricePer || null,
          image:
            item.imageUrl ||
            item.image ||
            item.thumbnailUrl ||
            item.mediumImageUrl ||
            null,
          url: window.location.href,
          searchQuery: getCurrentSearchQuery(),
          category:
            item.category || item.departmentName || getCurrentCategory(),
          capturedAt: new Date().toISOString(),
          source: "api",
          sku: item.sku || item.upc || item.productId || null,
        };

        capturedProducts.set(key, product);
        found++;
      }
    }

    if (found > 0) debouncedSendToBackground();
  }

  // Monkey-patch fetch
  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);

    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (API_PATTERNS.some((re) => re.test(url))) {
        const cloned = response.clone();
        cloned.json().then(processApiProducts).catch(() => {});
      }
    } catch (_) {
      // non-critical
    }

    return response;
  };

  // Monkey-patch XMLHttpRequest
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._interceptUrl = url;
    return originalXHROpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (
      this._interceptUrl &&
      API_PATTERNS.some((re) => re.test(this._interceptUrl))
    ) {
      this.addEventListener("load", function () {
        try {
          const data = JSON.parse(this.responseText);
          processApiProducts(data);
        } catch (_) {}
      });
    }
    return originalXHRSend.apply(this, args);
  };

  // ---------------------------------------------------------------------------
  // Communication with background / popup
  // ---------------------------------------------------------------------------
  function debouncedSendToBackground() {
    const now = Date.now();
    if (now - lastSendTimestamp < DEBOUNCE_MS) return;
    lastSendTimestamp = now;

    const products = Array.from(capturedProducts.values());

    chrome.runtime.sendMessage(
      { type: "PRODUCTS_CAPTURED", products },
      () => {
        if (chrome.runtime.lastError) {
          // popup / background not ready – that's fine, data is also in storage
        }
      }
    );

    // Persist to chrome.storage so the popup can read even after page nav
    chrome.storage.local.get({ safewayProducts: [] }, (result) => {
      const existing = result.safewayProducts || [];
      const existingKeys = new Set(existing.map((p) => normaliseKey(p.name)));
      const newItems = products.filter(
        (p) => !existingKeys.has(normaliseKey(p.name))
      );
      if (newItems.length > 0) {
        const merged = [...existing, ...newItems];
        // Keep most recent 5000 items
        const trimmed = merged.slice(-5000);
        chrome.storage.local.set({ safewayProducts: trimmed });
      }
    });
  }

  // Listen for messages from popup requesting current data
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "GET_CURRENT_PRODUCTS") {
      sendResponse({
        products: Array.from(capturedProducts.values()),
        url: window.location.href,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // MutationObserver — watches for dynamically loaded product cards
  // ---------------------------------------------------------------------------
  let scrapeTimer = null;

  function scheduleScrape() {
    if (scrapeTimer) clearTimeout(scrapeTimer);
    scrapeTimer = setTimeout(() => {
      scrapeProductCards();
    }, 500);
  }

  const observer = new MutationObserver((mutations) => {
    let dominated = false;
    for (const m of mutations) {
      if (m.addedNodes.length > 0) {
        dominated = true;
        break;
      }
    }
    if (dominated) scheduleScrape();
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Also scrape on scroll (infinite scroll pages)
  let scrollTimer = null;
  window.addEventListener(
    "scroll",
    () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(scrapeProductCards, 800);
    },
    { passive: true }
  );

  // Initial scrape
  scrapeProductCards();

  // Badge: tell background how many products we've found
  setInterval(() => {
    const count = capturedProducts.size;
    if (count > 0) {
      chrome.runtime.sendMessage({ type: "UPDATE_BADGE", count });
    }
  }, 3000);

  console.log("[Price Interceptor] Content script loaded.");
})();
