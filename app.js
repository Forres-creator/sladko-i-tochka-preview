(async () => {
  "use strict";

  const categories = window.catalogCategories;
  const categoryById = new Map(categories.map(category => [category.id, category]));
  const productById = new Map();
  const byId = id => document.getElementById(id);
  const grid = byId("products");
  const featuredGrid = byId("featured-products");
  const search = byId("search");
  const sort = byId("sort");
  const bag = byId("bag");
  const floatingBag = byId("bag-fab");
  const checkoutForm = byId("checkout-form");
  const demoCheckout = document.body.dataset.checkoutMode === "preview";
  const checkoutServer = document.body.dataset.checkoutServer;
  const publicCatalog = demoCheckout || Boolean(checkoutServer);
  const demoOrders = demoCheckout && window.sladkoDemoOrders;
  let products = window.catalogProducts;
  if (publicCatalog && window.catalogReady) {
    byId("result-count").textContent = "Загружаем цены и наличие…";
    byId("bag-open").disabled = true;
    products = await window.catalogReady;
    window.catalogProducts = products;
    byId("bag-open").disabled = false;
  }
  let catalogBeforeDemoReservations = products;
  let demoStockVersion;
  if (demoOrders) products = applyDemoReservations(catalogBeforeDemoReservations, demoOrders.quantities());
  const detail = byId("detail");
  const pageSize = 24;
  const cartKey = "sladko-i-tochka-basket-v1";
  const money = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0,
  });
  const delivery = window.createDeliveryCheckout?.({ demo: demoCheckout, backend: checkoutServer,
    formatPrice: kopecks => money.format(kopecks / 100), onChange: updateCheckoutTotal });
  const plural = new Intl.PluralRules("ru");
  const collator = new Intl.Collator("ru-RU", { numeric: true });
  const forms = { one: "товар", few: "товара", many: "товаров", other: "товара" };
  const formatCount = count => `${count.toLocaleString("ru-RU")} ${forms[plural.select(count)]}`;
  const formatPrice = price => price === null ? "Цена по запросу" : money.format(price);
  const outOfStockLabel = "Нет в наличии";
  const quantityLimit = product => product.outOfStock ? 0 : Math.min(99, Math.floor(product.stockQuantity ?? 99));
  const availableText = product => `Осталось ${product.stockQuantity.toLocaleString("ru-RU")} шт.`;
  const normalize = value => value.toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const searchText = new Map();
  const counts = new Map();
  function indexCatalog() {
    productById.clear();
    searchText.clear();
    counts.clear();
    for (const product of products) {
      productById.set(product.id, product);
      const category = categoryById.get(product.category);
      searchText.set(product.id, normalize(`${product.name} ${product.original || ""} ${product.barcode || ""} ${product.id} ${category.name}`));
      counts.set(category.id, (counts.get(category.id) || 0) + 1);
    }
  }
  indexCatalog();
  let activeCategory = "all";
  let limit = pageSize;
  let toastTimer;
  let cart = new Map();
  let orderAttempt;
  let sendingOrder = false;
  try {
    const storedCart = JSON.parse(localStorage.getItem(cartKey) || "[]");
    cart = new Map(storedCart.filter(([id, qty]) => {
      const product = productById.get(id);
      return product && (product.price !== null || product.outOfStock) && Number.isInteger(qty) && qty > 0 && qty <= 99;
    }));
  } catch {
    // The current page still supports a basket if storage is unavailable.
  }

  function node(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;
    return element;
  }

  function button(className, content, action) {
    const element = node("button", className, content);
    element.type = "button";
    element.addEventListener("click", action);
    return element;
  }

  function appendMedia(container, product, priority = false) {
    if (!product.photo) {
      container.append(node("span", "media-empty", "Фото пока нет"));
      return;
    }
    const image = node("img");
    image.src = product.photo;
    image.alt = product.name;
    image.loading = priority ? "eager" : "lazy";
    image.decoding = "async";
    if (product.photoCrop && CSS.supports("object-view-box", product.photoCrop)) {
      image.style.objectViewBox = product.photoCrop;
    } else if (product.photoOutline) {
      image.classList.add("photo-cutout");
      image.style.clipPath = product.photoOutline;
    }
    container.classList.add("has-photo");
    image.addEventListener("error", () => {
      container.classList.remove("has-photo");
      image.replaceWith(node("span", "media-empty", "Фото пока недоступно"));
    }, { once: true });
    container.append(image);
  }

  function makeDepartments() {
    const wrapper = byId("departments");
    const artwork = {
      bars: '<path fill="#f9739a" d="M8 16h31l4 4v15H8z"/><path fill="#a9633c" d="M15 7h24l3 4v15H15z"/><path d="M24 7v19m9-19v19M15 15h27"/><path fill="#ffe5ab" d="m8 16 10 5 5 7 11 2 4 5H8z"/>',
      drinks: '<path fill="#fad071" d="M13 14h25l-3 26H16z"/><path fill="#f8a75e" d="M14 20h23l-2 17H16z"/><path d="m26 20 2-15 7-2"/><path fill="#fff5df" d="M12 14c0-3 2-5 5-5h17c3 0 5 2 5 5z"/><path fill="#ffe9a7" d="M23 27c4-3 7 1 4 3l-2 2c-2-2-6-4-2-5z"/>',
      gummies: '<path fill="#fb719e" d="M16 17c-8-7 0-13 5-8 2-1 6-1 8 0 6-5 13 1 5 8 0 3-1 5-3 7 7 1 9 10 3 12l-2 5h-6l-2-5-3 5h-6l-1-5c-7-2-5-11 2-12-2-2-2-4 0-7z"/><path d="M21 15h.2m7 0h.2m-5 3c1 1 2 1 3 0"/><path fill="#ffd6e5" d="M19 30c0-4 3-6 6-6 4 0 6 3 6 6 0 2-2 4-6 4-3 0-6-2-6-4z"/>',
      kinder: '<path fill="#fff7df" d="M11 28C11 18 18 6 25 6s14 12 14 22c0 8-6 13-14 13s-14-5-14-13z"/><path fill="#f57861" d="M11 28c0-2 0-4 1-7l5 4 4-4 5 4 4-4 4 4 4-4c1 2 1 5 1 7 0 8-6 13-14 13s-14-5-14-13z"/><path fill="#ffda79" d="M26 29l1.5 2.8 3.2.5-2.4 2.2.5 3.1-2.8-1.5-2.8 1.5.5-3.1-2.3-2.2 3.2-.5z"/>',
      cookies: '<path fill="#f4b46f" d="M39 22c6 15-12 24-23 17C2 30 9 8 24 7c2 5 6 8 11 7-1 4 1 7 4 8z"/><path d="m15 19 2 1m5 7 2-2m-7 9 2 .3m9 2 2-2m3-11 1 1m-13-9 1 1"/><path fill="#ac6240" d="m30 30 3-2 2 3-4 1zM12 25l2-1 1 2-2 1z"/>',
      snacks: '<path fill="#ff9d47" d="M12 10h26l-2 5 2 24H12l2-24z"/><path d="M13 14h24M13 35h24"/><path fill="#ffda8b" d="M16 18h18v13H16z"/><path fill="#f59b3d" d="M23 26c-8-1-5-7 1-5 3 1 4 4-1 5zm5 3c-3-3 0-6 4-5 2 2-1 5-4 5z"/>',
    };
    for (const category of categories.slice(0, 6)) {
      const tile = button("department", undefined, () => chooseCategory(category.id, true));
      tile.style.setProperty("--tone", category.tone);
      const medallion = node("div", "department-medallion");
      medallion.innerHTML = `<svg viewBox="0 0 50 46" fill="none" aria-hidden="true">${artwork[category.id]}</svg>`;
      tile.append(medallion, node("strong", "", category.name));
      wrapper.append(tile);
    }
  }

  function makeShowcase() {
    featuredGrid.replaceChildren();
    const suggested = ["56", "563", "408", "831"];
    for (const id of suggested) {
      const product = productById.get(id);
      if (product?.photo) featuredGrid.append(card(product, true));
    }
  }

  function makeFilters() {
    byId("filters").replaceChildren();
    for (const category of [{ id: "all", name: "Все товары" }, ...categories]) {
      if (category.id !== "all" && !counts.get(category.id)) continue;
      const filter = button("filter", category.name, () => chooseCategory(category.id));
      filter.dataset.category = category.id;
      byId("filters").append(filter);
    }
  }

  function chooseCategory(id, move = false) {
    if (move) search.value = "";
    activeCategory = id;
    limit = pageSize;
    renderCatalog();
    const filters = byId("filters");
    const selectedFilter = filters.querySelector('[aria-pressed="true"]');
    if (selectedFilter && filters.scrollWidth > filters.clientWidth) {
      const bounds = filters.getBoundingClientRect();
      const selectedBounds = selectedFilter.getBoundingClientRect();
      const offset = selectedBounds.left < bounds.left
        ? selectedBounds.left - bounds.left - 4
        : Math.max(0, selectedBounds.right - bounds.right + 4);
      filters.scrollLeft += offset;
    }
    if (move) document.getElementById("catalog").scrollIntoView();
  }

  function filteredProducts() {
    const terms = normalize(search.value).split(" ").filter(Boolean);
    const results = products.filter(product => {
      const matchesCategory = activeCategory === "all" || product.category === activeCategory;
      return matchesCategory && terms.every(term => searchText.get(product.id).includes(term));
    });
    if (sort.value === "low") results.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort.value === "high") results.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
    if (sort.value === "name") results.sort((a, b) => collator.compare(a.name, b.name));
    if (sort.value === "default") {
      results.sort((a, b) => Number(Boolean(b.photo)) - Number(Boolean(a.photo)) || (b.featured || 0) - (a.featured || 0));
    }
    return results;
  }

  function card(product, eager) {
    const tile = node("article", "product");
    const open = () => openDetail(product);
    const media = button("product-media", undefined, open);
    media.setAttribute("aria-label", `Открыть карточку: ${product.name}`);
    appendMedia(media, product, eager);
    const content = node("div", "product-text");
    const heading = node("h3");
    heading.append(button("product-name", product.name, open));
    const bottom = node("div", "product-bottom");
    if (product.outOfStock) {
      bottom.append(node("span", "stock-label", outOfStockLabel));
    } else {
      bottom.append(node("span", product.price === null ? "price-request" : "price", formatPrice(product.price)));
    }
    if (!product.outOfStock && product.price !== null) {
      const add = button("add", "+", () => updateCart(product.id, 1, true));
      add.dataset.add = product.id;
      showQuantity(add, product);
      bottom.append(add);
    }
    content.append(node("p", "product-meta", categoryById.get(product.category).name), heading, bottom);
    if (!product.outOfStock && Number.isFinite(product.stockQuantity)) content.append(node("p", "product-meta", availableText(product)));
    tile.append(media, content);
    return tile;
  }

  function renderCatalog(appendFrom = 0) {
    const results = filteredProducts();
    const next = document.createDocumentFragment();
    for (const [index, product] of results.slice(appendFrom, limit).entries()) {
      next.append(card(product, appendFrom === 0 && index < 4));
    }
    if (appendFrom) grid.append(next);
    else grid.replaceChildren(next);
    const query = search.value.trim();
    byId("result-count").textContent = results.length
      ? `${query ? `«${query}» · ` : ""}Найдено ${formatCount(results.length)}`
      : "";
    byId("load-more").hidden = results.length <= limit;
    byId("no-results").hidden = results.length > 0;
    for (const filter of byId("filters").children) {
      filter.setAttribute("aria-pressed", String(filter.dataset.category === activeCategory));
    }
  }

  function openDetail(product) {
    const content = node("div", "detail-content");
    const photo = node("div", "detail-photo");
    appendMedia(photo, product, true);
    const copy = node("div", "detail-copy");
    const title = node("h2", "", product.name);
    title.id = "detail-title";
    const facts = node("dl");
    for (const [label, value] of [["Код товара", product.id], ["Штрихкод", product.barcode]]) {
      if (!value) continue;
      const fact = node("div");
      fact.append(node("dt", "", label), node("dd", "", value));
      facts.append(fact);
    }
    copy.append(node("p", "product-meta", categoryById.get(product.category).name), title, facts);
    if (product.outOfStock) {
      copy.append(node("span", "stock-label", outOfStockLabel));
    } else {
      copy.append(node("strong", "price", formatPrice(product.price)));
      if (Number.isFinite(product.stockQuantity)) copy.append(node("p", "product-meta", availableText(product)));
      if (product.price !== null) {
        const detailBagLabel = () => cart.has(product.id) ? `В корзине: ${cart.get(product.id)}` : "В корзину";
        const add = button("button button-dark", "В корзину", () => {
          updateCart(product.id, 1);
          add.textContent = detailBagLabel();
          add.disabled = (cart.get(product.id) ?? 0) >= quantityLimit(product);
        });
        add.textContent = detailBagLabel();
        add.disabled = (cart.get(product.id) ?? 0) >= quantityLimit(product);
        copy.append(add);
      }
    }
    content.append(photo, copy);
    byId("detail-body").replaceChildren(content);
    detail.dataset.productId = product.id;
    if (!detail.open) detail.showModal();
  }

  function showQuantity(element, product) {
    const quantity = cart.get(product.id) || 0;
    element.disabled = quantity >= quantityLimit(product);
    element.textContent = quantity ? `+ ${quantity}` : "+";
    element.classList.toggle("has-quantity", quantity > 0);
    element.setAttribute("aria-label", `Добавить в корзину: ${product.name}${quantity ? `, в корзине ${quantity}` : ""}`);
  }

  function updateCart(id, delta, showMessage = false) {
    const currentQuantity = cart.get(id) || 0;
    if (delta > 0 && currentQuantity + delta > quantityLimit(productById.get(id))) return;
    const quantity = Math.max(0, currentQuantity + delta);
    if (quantity) cart.set(id, quantity);
    else cart.delete(id);
    saveCart();
    for (const add of document.querySelectorAll("[data-add]")) {
      if (add.dataset.add === id) showQuantity(add, productById.get(id));
    }
    if (showMessage) toast("Товар добавлен в корзину");
  }

  function saveCart() {
    try {
      localStorage.setItem(cartKey, JSON.stringify([...cart]));
    } catch {
      // The basket stays available for this visit.
    }
    renderCartSummary();
  }

  function cartTotal() {
    return [...cart].reduce((sum, [id, quantity]) => {
      const product = productById.get(id);
      return product.outOfStock ? sum : sum + Math.round(product.price * 100) * quantity;
    }, 0) / 100;
  }

  function formatDeliveryFee(fee) {
    return fee === 0 ? "Бесплатно" : money.format(fee / 100);
  }

  function renderOrderTotals(prefix, deliveryPrefix, outsideArea = false) {
    const subtotal = Math.round(cartTotal() * 100);
    const fee = delivery ? delivery.fee(subtotal) : null;
    byId(`${prefix}-subtotal-row`).hidden = fee === null;
    byId(`${prefix}-subtotal`).textContent = money.format(subtotal / 100);
    byId(`${deliveryPrefix}-summary`).hidden = fee === null;
    byId(`${deliveryPrefix}-fee`).textContent = outsideArea ? "Недоступна" : fee == null ? "Уточняется" : formatDeliveryFee(fee);
    byId(`${prefix}-total`).textContent = fee === undefined || outsideArea ? "—" : money.format((subtotal + (fee ?? 0)) / 100);
  }

  function updateCheckoutTotal() {
    renderOrderTotals("checkout", "delivery", delivery?.isOutsideArea());
  }

  function cartHasUnavailableItems() {
    return [...cart].some(([id, quantity]) => quantity > quantityLimit(productById.get(id)));
  }

  function refreshCatalog(nextProducts) {
    const openProduct = detail.open ? productById.get(detail.dataset.productId) : null;
    products = nextProducts;
    window.catalogProducts = products;
    indexCatalog();
    for (const id of cart.keys()) {
      const product = productById.get(id);
      if (!product || product.price === null && !product.outOfStock) cart.delete(id);
    }
    saveCart();
    if (activeCategory !== "all" && !counts.get(activeCategory)) activeCategory = "all";
    byId("catalog-total").textContent = formatCount(products.length);
    makeShowcase();
    makeFilters();
    renderCatalog();
    if (openProduct) {
      const updated = productById.get(openProduct.id);
      if (!updated) detail.close();
      else if (JSON.stringify(openProduct) !== JSON.stringify(updated)) openDetail(updated);
    }
    if (bag.open && !byId("bag-items").hidden) renderBag();
    if (bag.open && !byId("checkout").hidden) {
      if (!cart.size || cartHasUnavailableItems()) showBagStep("basket");
      else updateCheckoutTotal();
    }
  }

  function applyDemoReservations(catalog, reserved) {
    return catalog.map(product => {
      const quantity = reserved.get(product.id);
      if (!quantity || !Number.isFinite(product.stockQuantity)) return product;
      const stockQuantity = Math.max(0, product.stockQuantity - quantity);
      return { ...product, stockQuantity, outOfStock: Boolean(product.outOfStock) || stockQuantity < 1 };
    });
  }

  function refreshDemoReservations() {
    const quantities = demoOrders.quantities();
    const version = JSON.stringify([...quantities]);
    if (version === demoStockVersion) return;
    demoStockVersion = version;
    refreshCatalog(applyDemoReservations(catalogBeforeDemoReservations, quantities));
  }

  function renderCartSummary() {
    const count = [...cart.values()].reduce((sum, quantity) => sum + quantity, 0);
    const amount = money.format(cartTotal());
    byId("bag-count").textContent = count;
    byId("bag-fab-count").textContent = count;
    byId("bag-fab-total").textContent = amount;
    byId("bag-open").setAttribute("aria-label", `Открыть корзину, ${formatCount(count)}`);
    floatingBag.setAttribute("aria-label", `Открыть корзину, ${formatCount(count)}, ${amount}`);
    floatingBag.hidden = count === 0;
  }

  function renderBag(focusedItem) {
    const items = byId("bag-items");
    const next = document.createDocumentFragment();
    let refocus;
    for (const [id, quantity] of cart) {
      const product = productById.get(id);
      const row = node("div", "bag-item");
      const photo = node("div", "bag-item-photo");
      appendMedia(photo, product, true);
      const copy = node("div");
      copy.append(node("p", "bag-item-name", product.name));
      if (product.outOfStock) copy.append(node("span", "stock-label", outOfStockLabel));
      else {
        copy.append(node("p", "bag-item-price", money.format(product.price)));
        if (quantity > quantityLimit(product)) copy.append(node("span", "stock-label", availableText(product)));
      }
      const stepper = node("div", "stepper");
      for (const [delta, label, symbol] of [[-1, "Уменьшить количество", "−"], [1, "Увеличить количество", "+"]]) {
        if (delta === 1) stepper.append(node("span", "", quantity));
        const step = button("", symbol, () => {
          updateCart(id, delta);
          renderBag({ id, delta });
        });
        step.disabled = delta > 0 && quantity >= quantityLimit(product);
        step.setAttribute("aria-label", `${label}: ${product.name}`);
        if (focusedItem?.id === id && focusedItem.delta === delta) refocus = step;
        stepper.append(step);
      }
      row.append(photo, copy, stepper);
      next.append(row);
    }
    if (!cart.size) next.append(node("p", "bag-empty", "Корзина пока пуста."));
    items.replaceChildren(next);
    byId("bag-footer").hidden = cart.size === 0;
    renderOrderTotals("bag", "bag-delivery");
    const unavailable = cartHasUnavailableItems();
    byId("bag-stock-message").hidden = !unavailable;
    byId("checkout-start").disabled = unavailable;
    if (focusedItem) (refocus || byId("bag-close")).focus();
  }

  function showBagStep(step) {
    byId("bag-title").textContent = {
      basket: "Корзина", checkout: "Оформление заказа", success: demoCheckout ? "Заказ сохранён" : "Заказ принят",
    }[step];
    for (const id of ["bag-items", "bag-footer"]) byId(id).hidden = step !== "basket";
    byId("checkout").hidden = step !== "checkout";
    byId("checkout-success").hidden = step !== "success";
    if (step === "basket") renderBag();
    if (step === "checkout") updateCheckoutTotal();
  }

  function showCheckoutError(message = "") {
    const error = byId("checkout-error");
    error.textContent = message;
    error.hidden = !message;
  }

  function setOrderPending(pending) {
    sendingOrder = pending;
    for (const element of checkoutForm.elements) element.disabled = pending;
    byId("checkout-back").disabled = pending;
    byId("bag-close").disabled = pending;
    byId("checkout-submit").textContent = pending ? "Оформляем заказ…" : checkoutLabel;
  }

  function showOrderConfirmation(message) {
    cart.clear();
    saveCart();
    for (const add of document.querySelectorAll("[data-add]")) showQuantity(add, productById.get(add.dataset.add));
    checkoutForm.reset();
    delivery?.reset();
    orderAttempt = undefined;
    byId("checkout-confirmation").textContent = message;
    showBagStep("success");
    byId("checkout-confirmation").focus();
  }

  function toast(message) {
    const notice = byId("toast");
    clearTimeout(toastTimer);
    notice.textContent = message;
    notice.classList.add("show");
    toastTimer = setTimeout(() => {
      notice.classList.remove("show");
      notice.textContent = "";
    }, 1900);
  }

  const copyButton = byId("copy-list");
  copyButton.addEventListener("click", async () => {
    const lines = [...cart].map(([id, quantity]) => {
      const product = productById.get(id);
      return `${product.name} × ${quantity} — ${product.outOfStock ? outOfStockLabel : money.format(product.price * quantity)}`;
    });
    const subtotal = Math.round(cartTotal() * 100);
    const fee = delivery?.fee(subtotal);
    if (fee != null) lines.push(`Доставка — ${formatDeliveryFee(fee)}`);
    lines.push(`Итого: ${money.format((subtotal + (fee ?? 0)) / 100)}`);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      copyButton.textContent = "Список скопирован";
    } catch {
      const file = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
      const download = node("a");
      download.href = file;
      download.download = "sladko-i-tochka-spisok.txt";
      download.click();
      setTimeout(() => URL.revokeObjectURL(file), 1000);
      copyButton.textContent = "Список сохранён";
    }
  });

  function openBag() {
    copyButton.textContent = "Скопировать список";
    showBagStep("basket");
    bag.showModal();
    if (cart.size && delivery) {
      delivery.open().then(() => renderOrderTotals("bag", "bag-delivery")).catch(() => {
        byId("bag-delivery-fee").textContent = "Уточним при оформлении";
      });
    }
  }

  byId("bag-open").addEventListener("click", openBag);
  floatingBag.addEventListener("click", openBag);
  byId("checkout-start").addEventListener("click", async () => {
    if (!cart.size || cartHasUnavailableItems()) return;
    showCheckoutError();
    showBagStep("checkout");
    const submit = byId("checkout-submit");
    if (delivery) {
      submit.disabled = true;
      try { await delivery.open(); }
      catch { showCheckoutError("Условия доставки пока недоступны. Вернитесь в корзину и попробуйте ещё раз."); return; }
      updateCheckoutTotal();
      submit.disabled = false;
    }
    byId(window.matchMedia("(pointer: coarse)").matches ? "checkout-back" : "order-last-name").focus({ preventScroll: true });
  });
  byId("checkout-back").addEventListener("click", () => {
    showBagStep("basket");
    byId("checkout-start").focus();
  });
  byId("checkout-done").addEventListener("click", () => bag.close());
  const checkoutLabel = "Оформить заказ";
  if (demoCheckout) {
    document.querySelector(".checkout-intro").textContent = demoOrders
      ? "Введите ФИО, телефон и адрес. Заказ сохранится в этом браузере."
      : "Укажите имя и телефон для оформления заказа.";
    byId("checkout-submit").textContent = checkoutLabel;
  }
  bag.addEventListener("cancel", event => {
    if (sendingOrder) event.preventDefault();
  });
  checkoutForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (sendingOrder || !cart.size || cartHasUnavailableItems() || !checkoutForm.reportValidity()) return;
    const { consentVersion, ...customer } = Object.fromEntries(new FormData(checkoutForm));
    const subtotal = Math.round(cartTotal() * 100);
    let deliveryInfo;
    try { deliveryInfo = delivery?.order(subtotal); }
    catch (error) { showCheckoutError(error.message); return; }
    if (demoCheckout) {
      if (!demoOrders) {
        showOrderConfirmation("Оформление завершено.");
        return;
      }
      if (!customer.lastName.trim() || !customer.firstName.trim() || !/^\d{10,15}$/.test(customer.phone.replace(/\D/g, ""))) {
        showCheckoutError("Укажите имя, фамилию и номер телефона.");
        return;
      }
      setOrderPending(true);
      try {
        const items = [...cart].map(([id, quantity]) => {
          const product = productById.get(id);
          return { id, name: product.name, quantity, unitPriceKopecks: Math.round(product.price * 100) };
        });
        const order = await demoOrders.create(items, customer, catalogBeforeDemoReservations, deliveryInfo);
        byId("checkout-admin").hidden = false;
        const hold = order.items.some(item => item.reserved) ? " Товары в резерве на 30 минут." : "";
        showOrderConfirmation(`Заказ № ${order.number} сохранён в этом браузере.${hold}`);
        refreshDemoReservations();
      } catch (error) {
        showCheckoutError(error instanceof DOMException ? "Разрешите хранение данных сайта в браузере, чтобы сохранить заказ." : error.message);
      } finally {
        setOrderPending(false);
      }
      return;
    }
    if (location.protocol === "file:") {
      showCheckoutError("Оформление доступно в версии витрины, открытой через сервер.");
      return;
    }
    const items = [...cart].map(([id, quantity]) => ({ id, quantity }));
    const quotedTotalKopecks = subtotal + (delivery?.fee(subtotal) ?? 0);
    const payload = JSON.stringify({ customer, items, quotedTotalKopecks, consentVersion, delivery: deliveryInfo });
    if (orderAttempt?.payload !== payload) orderAttempt = { payload, id: crypto.randomUUID() };
    showCheckoutError();
    setOrderPending(true);
    try {
      const endpoint = checkoutServer ? new URL("/api/orders", checkoutServer) : "/api/orders";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: orderAttempt.id, customer, items, quotedTotalKopecks, consentVersion, delivery: deliveryInfo }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok) {
        showCheckoutError(result.message || "Заказ не удалось отправить. Попробуйте ещё раз.");
        return;
      }
      if (!Number.isSafeInteger(result.orderNumber)) throw new Error("Missing order number");

      const hold = result.reservedUntil ? " Товары с указанным остатком в резерве на 30 минут." : "";
      showOrderConfirmation(`Заказ № ${result.orderNumber} сохранён.${hold} Магазин свяжется с вами по указанному телефону.`);
    } catch {
      showCheckoutError("Не получили ответ от сервера. Попробуйте отправить заказ ещё раз.");
    } finally {
      setOrderPending(false);
    }
  });
  for (const dialog of [bag, detail]) {
    dialog.addEventListener("click", event => {
      if (event.target !== dialog || (dialog === bag && sendingOrder)) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
  }
  byId("search-jump").addEventListener("click", () => {
    search.focus();
  });
  function submitSearch() {
    chooseCategory("all");
    byId("catalog").scrollIntoView();
  }
  byId("submit-search").addEventListener("click", submitSearch);
  search.addEventListener("keydown", event => {
    if (event.key === "Enter") submitSearch();
  });
  byId("see-gifts").addEventListener("click", () => chooseCategory("gifts", true));
  byId("see-all").addEventListener("click", () => {
    search.value = "";
    chooseCategory("all");
  });
  byId("clear-filters").addEventListener("click", () => {
    search.value = "";
    sort.value = "default";
    chooseCategory("all");
    search.focus();
  });
  for (const control of [search, sort]) {
    control.addEventListener(control === search ? "input" : "change", () => {
      limit = pageSize;
      renderCatalog();
    });
  }
  byId("load-more").addEventListener("click", () => {
    const previousLimit = limit;
    limit += pageSize;
    renderCatalog(previousLimit);
    grid.children[previousLimit]?.querySelector("button")?.focus({ preventScroll: true });
  });
  byId("catalog-total").textContent = formatCount(products.length);
  makeDepartments();
  makeShowcase();
  makeFilters();
  renderCatalog();
  renderCartSummary();
  if (publicCatalog) {
    window.addEventListener("sladko-catalog-updated", event => {
      catalogBeforeDemoReservations = event.detail;
      if (demoOrders) {
        demoStockVersion = undefined;
        refreshDemoReservations();
      } else refreshCatalog(event.detail);
    });
    if (demoOrders) {
      window.addEventListener("storage", event => {
        if (event.key === null || demoOrders.isOrderKey(event.key)) refreshDemoReservations();
      });
      setInterval(refreshDemoReservations, 5000);
    }
  } else if (location.protocol === "http:" || location.protocol === "https:") {
    let tag;
    let checking = false;
    async function checkCatalog() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const headers = tag ? { "If-None-Match": tag } : {};
        const response = await fetch("/api/catalog", { headers, cache: "no-store", signal: AbortSignal.timeout(3500) });
        if (!response.ok) return;
        const catalog = await response.json();
        if (JSON.stringify(catalog) !== JSON.stringify(products)) refreshCatalog(catalog);
        tag = response.headers.get("ETag");
      } catch {
        // Keep the last available catalog until the server responds again.
      } finally {
        checking = false;
      }
    }
    setInterval(checkCatalog, 4000);
    document.addEventListener("visibilitychange", checkCatalog);
  }
})();
