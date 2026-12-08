(() => {
  "use strict";

  const categories = window.catalogCategories;
  const demoOrders = window.sladkoDemoOrders;
  const categoryIds = new Set(categories.map(category => category.id));
  const storefront = new URL("../", location.href);
  const demoProduct = product => ({
    ...product,
    photo: product.photo ? new URL(product.photo, storefront).href : null,
    revision: 1,
  });
  const products = new Map(window.catalogProducts.map(product => [product.id, demoProduct(product)]));
  const demoStockEdits = new Set();
  const publishedPrices = new Map();
  const demoPriceEdits = new Map();
  const priceHoldMs = 30_000;
  let stockSyncedAt;
  let priceRevision = 0;
  function applyPublicStock(catalog) {
    const now = Date.now();
    for (const product of catalog) {
      const current = products.get(product.id) ?? demoProduct(product);
      const stock = demoStockEdits.has(product.id) ? current : product;
      publishedPrices.set(product.id, product.price);
      const price = (demoPriceEdits.get(product.id) ?? 0) > now ? current.price : product.price;
      products.set(product.id, { ...current, stockQuantity: stock.stockQuantity, outOfStock: stock.outOfStock, price });
    }
    stockSyncedAt = new Date().toISOString();
  }
  window.catalogReady?.then(applyPublicStock);
  window.addEventListener("sladko-catalog-updated", event => applyPublicStock(event.detail));
  function stockStatus() {
    if (!stockSyncedAt) return { phase: "syncing" };
    const now = Date.now();
    for (const [id, expires] of demoPriceEdits) {
      if (expires > now) continue;
      demoPriceEdits.delete(id);
      if (!publishedPrices.has(id)) continue;
      products.set(id, { ...products.get(id), price: publishedPrices.get(id) });
      priceRevision++;
    }
    return { phase: "synced", lastSuccessAt: stockSyncedAt, stockVersion: JSON.stringify([stockSyncedAt, priceRevision, [...demoOrders.quantities()]]) };
  }
  function inventoryDetails(items) {
    const reserved = demoOrders.quantities();
    return items.map(product => {
      const reservedQuantity = reserved.get(product.id) ?? 0;
      const availableQuantity = Number.isFinite(product.stockQuantity) ? Math.max(0, product.stockQuantity - reservedQuantity) : undefined;
      return { ...product, reservedQuantity, availableQuantity };
    });
  }
  const catalogOrder = new Intl.Collator("ru", { numeric: true });
  function orderSummary(orders = demoOrders.list()) {
    const latest = orders[0];
    return {
      newOrders: orders.filter(order => order.status === "new").length,
      latestOrder: latest ? { id: latest.id, number: latest.number } : null,
    };
  }

  function verifyPrice(kopecks) {
    if (kopecks !== null && (!Number.isInteger(kopecks) || kopecks < 0 || kopecks > 100000000)) {
      throw new Error("Укажите цену от 0 до 1 000 000 ₽.");
    }
    return kopecks === null ? null : kopecks / 100;
  }

  window.adminDemoApi = async (route, method, body) => {
    const { pathname, searchParams } = new URL(route, "https://demo.invalid/");
    if (method === "GET") {
      if (pathname === "/catalog") {
        const kontur = stockStatus();
        const catalog = [...products.values()].sort((a, b) => catalogOrder.compare(a.name, b.name));
        return { categories, products: inventoryDetails(catalog), kontur, ...orderSummary() };
      }
      if (pathname === "/kontur") return stockStatus();
      if (pathname === "/orders/count") return orderSummary();
      if (pathname === "/orders") {
        const status = searchParams.get("status");
        const orders = demoOrders.list();
        return { orders: orders.filter(order => status === "all" || order.status === status), next: null, ...orderSummary(orders) };
      }
    }
    if (method === "PATCH" && pathname === "/prices") {
      const changed = body.items.map(({ id, priceKopecks }) => {
        const product = products.get(id);
        return { ...product, price: verifyPrice(priceKopecks), revision: product.revision + 1 };
      });
      for (const product of changed) {
        demoPriceEdits.set(product.id, Date.now() + priceHoldMs);
        products.set(product.id, product);
      }
      return { products: inventoryDetails(changed) };
    }
    if ((method === "POST" && pathname === "/products") || (method === "PATCH" && pathname.startsWith("/products/"))) {
      const id = method === "POST" ? crypto.randomUUID() : pathname.slice("/products/".length);
      const existing = products.get(id);
      const { name, category, barcode, outOfStock, hidden, priceKopecks, image } = body;
      if (!name.trim() || !categoryIds.has(category)) throw new Error("Укажите название и раздел товара.");
      if (barcode && !/^\d{8,14}$/.test(barcode.trim())) throw new Error("Укажите штрихкод из 8–14 цифр.");
      if (image && !/^data:image\/(?:jpeg|png|webp);base64,/.test(image)) throw new Error("Выберите фото JPG, PNG или WebP.");
      const product = { ...existing, id, name: name.trim(), category, barcode: barcode.trim(), outOfStock, hidden,
        price: verifyPrice(priceKopecks), revision: (existing?.revision ?? 0) + 1 };
      if (existing?.price !== product.price) demoPriceEdits.set(id, Date.now() + priceHoldMs);
      if (Boolean(existing?.outOfStock) !== outOfStock) {
        demoStockEdits.add(id);
        if (outOfStock) product.stockQuantity = 0;
        else if (existing?.stockQuantity === 0) delete product.stockQuantity;
      }
      if (image) {
        product.photo = image;
        delete product.photoCrop;
        delete product.photoOutline;
      }
      products.set(id, product);
      return { product: inventoryDetails([product])[0] };
    }
    if (method === "PATCH" && pathname.startsWith("/orders/")) {
      const id = pathname.slice("/orders/".length);
      if (await demoOrders.updateStatus(id, body.status, body.previousStatus)) return orderSummary();
    }
    throw new Error("Это действие недоступно в демоверсии.");
  };
})();
