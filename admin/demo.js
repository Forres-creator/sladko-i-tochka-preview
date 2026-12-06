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
  let stockSyncedAt;
  function applyPublicStock(catalog) {
    for (const product of catalog) {
      if (demoStockEdits.has(product.id)) continue;
      const current = products.get(product.id) ?? demoProduct(product);
      products.set(product.id, { ...current, stockQuantity: product.stockQuantity, outOfStock: product.outOfStock });
    }
    stockSyncedAt = new Date().toISOString();
  }
  window.catalogReady?.then(applyPublicStock);
  window.addEventListener("sladko-catalog-updated", event => applyPublicStock(event.detail));
  const stockStatus = () => stockSyncedAt ? { phase: "synced", lastSuccessAt: stockSyncedAt } : { phase: "syncing" };
  const catalogOrder = new Intl.Collator("ru", { numeric: true });
  const exampleItem = (id, quantity) => {
    const product = products.get(id);
    return { name: product.name, quantity, unitPriceKopecks: Math.round(product.price * 100) };
  };
  const makeOrder = (id, status, items) => ({
    id, status, items,
    created_at: new Date(Date.now() - (104 - id) * 3600000).toISOString(),
    ...demoOrders.contact,
    total_kopecks: items.reduce((total, item) => total + item.quantity * item.unitPriceKopecks, 0),
  });
  const exampleOrders = [
    makeOrder(103, "new", [exampleItem("847", 1), exampleItem("475", 2)]),
    makeOrder(102, "in_progress", [exampleItem("476", 3)]),
  ];
  const orders = () => [...demoOrders.list(), ...exampleOrders];
  const newCount = () => ({ newOrders: orders().filter(order => order.status === "new").length });

  function verifyPrice(kopecks) {
    if (kopecks !== null && (!Number.isInteger(kopecks) || kopecks < 0 || kopecks > 100000000)) {
      throw new Error("Укажите цену от 0 до 1 000 000 ₽.");
    }
    return kopecks === null ? null : kopecks / 100;
  }

  window.adminDemoApi = (route, method, body) => {
    const { pathname, searchParams } = new URL(route, "https://demo.invalid/");
    if (method === "GET") {
      if (pathname === "/catalog") {
        return { categories, products: [...products.values()].sort((a, b) => catalogOrder.compare(a.name, b.name)), kontur: stockStatus(), ...newCount() };
      }
      if (pathname === "/kontur") return stockStatus();
      if (pathname === "/orders/count") return newCount();
      if (pathname === "/orders") {
        const status = searchParams.get("status");
        return { orders: orders().filter(order => status === "all" || order.status === status), next: null, ...newCount() };
      }
    }
    if (method === "PATCH" && pathname === "/prices") {
      const changed = body.items.map(({ id, priceKopecks }) => {
        const product = products.get(id);
        return { ...product, price: verifyPrice(priceKopecks), revision: product.revision + 1 };
      });
      for (const product of changed) products.set(product.id, product);
      return { products: changed };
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
      return { product };
    }
    if (method === "PATCH" && pathname.startsWith("/orders/")) {
      const id = pathname.slice("/orders/".length);
      if (demoOrders.updateStatus(id, body.status)) return newCount();
      const order = exampleOrders.find(item => String(item.id) === id);
      if (order) {
        order.status = body.status;
        return newCount();
      }
    }
    throw new Error("Это действие недоступно в демоверсии.");
  };
})();
