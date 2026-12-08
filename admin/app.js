(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const catalogPreview = document.body.dataset.catalogPreview === "true";
  const demo = document.body.dataset.adminDemo === "true";
  byId("orders-tab").hidden = catalogPreview;
  const statuses = { new: "Новый", in_progress: "В работе", completed: "Выполнен", cancelled: "Отменён" };
  const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0 });
  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" });
  const clockTime = new Intl.DateTimeFormat("ru-RU", { timeStyle: "medium", timeZone: "Europe/Moscow" });
  const normalize = text => String(text ?? "").toLowerCase().replaceAll("ё", "е").trim();
  const pageSize = 25;
  let products = [];
  let categories = new Map();
  let page = 0;
  const selected = new Set();
  let editingProduct;
  let photoUrl;
  let currentView = "products";
  let nextOrders;
  let orderLoad = 0;
  let latestOrderId = null;
  let orderWatchSession = 0;
  let checkingOrders = false;
  let lastOrderListRefresh = 0;
  let orderAudio;
  let orderSoundEnabled = false;
  let noticeTimer;
  let publicationTimer;
  let catalogRevision = 0;
  let stockSyncedAt;
  let checkingStock = false;
  const stockAmount = new Intl.NumberFormat("ru-RU");
  const availableStock = product => product.availableQuantity ?? product.stockQuantity;
  const isUnavailable = product => Boolean(product.outOfStock) || (Number.isFinite(availableStock(product)) && availableStock(product) < 1);
  const usesKonturPrice = product => Boolean(product?.konturId);

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function message(id, text = "") {
    const element = byId(id);
    element.textContent = text;
    element.hidden = !text;
  }

  function notify(text, error = false) {
    clearTimeout(noticeTimer);
    byId("notice").classList.toggle("error", error);
    message("notice", text);
    noticeTimer = setTimeout(() => message("notice"), error ? 8000 : 3600);
  }

  function revealLogin() {
    clearTimeout(publicationTimer);
    orderWatchSession++;
    latestOrderId = null;
    byId("order-alert").hidden = true;
    byId("order-announcement").textContent = "";
    catalogRevision++;
    for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
    products = [];
    selected.clear();
    byId("product-rows").replaceChildren();
    byId("order-list").replaceChildren();
    byId("dashboard").hidden = true;
    byId("login").hidden = false;
    byId("admin-password").focus();
  }

  async function api(path, method = "GET", body) {
    if (demo) return window.adminDemoApi(path, method, body);
    const options = { method, signal: AbortSignal.timeout(15000) };
    if (method !== "GET") {
      options.headers = { "Content-Type": "application/json" };
      options.body = JSON.stringify(body ?? {});
    }
    const response = await fetch(`/api/admin/${path}`, options);
    const result = await response.json();
    if (response.status === 401 && path !== "login") revealLogin();
    if (!response.ok) throw new Error(result.message || "Не удалось выполнить действие. Повторите попытку.");
    return result;
  }

  function fillOptions(select, values, placeholder) {
    select.replaceChildren();
    if (placeholder) select.add(new Option(placeholder[1], placeholder[0]));
    for (const [value, label] of values) select.add(new Option(label, value));
  }

  function parsePrice(value, allowEmpty = true) {
    const clean = value.trim().replaceAll(/\s/gu, "").replace(",", ".");
    if (allowEmpty && !clean) return null;
    if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(clean)) throw new Error("Укажите число с точностью до двух знаков после запятой.");
    const kopecks = Math.round(Number(clean) * 100);
    if (!Number.isSafeInteger(kopecks)) throw new Error("Укажите меньшую сумму.");
    return kopecks;
  }

  function priceText(price) {
    return price === null ? "" : String(price).replace(".", ",");
  }

  function displayedAmount(kopecks) {
    return currency.format(kopecks / 100);
  }

  function updateNewCount(count) {
    message("new-order-count", count ? String(count) : "");
  }

  function playOrderSound() {
    if (!orderSoundEnabled || orderAudio?.state !== "running") return;
    const start = orderAudio.currentTime + 0.02;
    for (const [index, frequency] of [660, 880].entries()) {
      const time = start + index * 0.18;
      const tone = orderAudio.createOscillator();
      const volume = orderAudio.createGain();
      tone.frequency.value = frequency;
      tone.connect(volume).connect(orderAudio.destination);
      volume.gain.setValueAtTime(0.001, time);
      volume.gain.exponentialRampToValueAtTime(0.23, time + 0.018);
      volume.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
      tone.start(time);
      tone.stop(time + 0.17);
      tone.onended = () => { tone.disconnect(); volume.disconnect(); };
    }
  }

  async function checkOrders(refreshList = false) {
    if (checkingOrders || byId("dashboard").hidden) return;
    const session = orderWatchSession;
    checkingOrders = true;
    try {
      const { newOrders, latestOrder } = await api("orders/count");
      if (session !== orderWatchSession) return;
      updateNewCount(newOrders);
      const arrived = latestOrder && latestOrder.id !== latestOrderId;
      latestOrderId = latestOrder?.id ?? null;
      if (arrived) {
        const label = `Заказ № ${latestOrder.number ?? latestOrder.id}`;
        byId("order-alert-number").textContent = label;
        byId("order-alert").hidden = false;
        byId("order-announcement").textContent = `Поступил новый заказ. ${label}`;
        playOrderSound();
      }
      const list = byId("order-list");
      if (currentView === "orders" && !document.hidden && !list.querySelector("details[open]") && list.children.length <= 50 &&
          (arrived || refreshList || Date.now() - lastOrderListRefresh >= 15000)) {
        await loadOrders({ quiet: true });
      }
    } catch { /* Retry on the next poll. */ }
    finally { checkingOrders = false; }
  }

  function filteredProducts() {
    const filter = byId("category-filter").value;
    const visibility = byId("visibility-filter").value;
    const terms = normalize(byId("product-search").value).split(/\s+/).filter(Boolean);
    return products.filter(product => {
      const text = normalize(`${product.name} ${product.id} ${product.barcode ?? ""}`);
      const matchesStatus = {
        shown: !product.hidden, hidden: product.hidden, "in-stock": !product.hidden && !isUnavailable(product),
        "out-of-stock": isUnavailable(product), all: true,
      }[visibility];
      return (!filter || product.category === filter) &&
        matchesStatus && terms.every(term => text.includes(term));
    });
  }

  function updateSelection(filtered = filteredProducts()) {
    const count = filtered.filter(product => selected.has(product.id)).length;
    const toggle = byId("select-filtered");
    toggle.checked = filtered.length > 0 && count === filtered.length;
    toggle.indeterminate = count > 0 && count < filtered.length;
    toggle.disabled = filtered.length === 0;
    byId("selection-count").textContent = selected.size ? `Выбрано ${selected.size}` : "";
    byId("bulk-prices").disabled = selected.size === 0;
  }

  function applyProducts(changes) {
    catalogRevision++;
    const modified = new Map(changes.map(product => [product.id, product]));
    const known = new Set(products.map(product => product.id));
    products = [...changes.filter(product => !known.has(product.id)), ...products.map(product => modified.get(product.id) ?? product)];
    renderProducts();
  }

  async function savePrices(items) {
    const { products: changed, publication } = await api("prices", "PATCH", { items });
    applyProducts(changed);
    showPublication(publication);
  }

  function showPublication(publication) {
    clearTimeout(publicationTimer);
    const panel = byId("catalog-publication");
    const phase = publication?.phase;
    panel.hidden = !phase || phase === "disabled";
    if (panel.hidden) return;
    panel.dataset.phase = phase;
    const text = {
      waiting: "Изменения ждут публикации на витрине…",
      publishing: "Обновляем витрину…",
      published: "Каталог опубликован на GitHub",
      failed: "Не удалось обновить витрину. Повторим автоматически.",
    };
    const status = byId("catalog-publication-status");
    if (status.textContent !== text[phase]) status.textContent = text[phase];
    byId("retry-publication").hidden = phase !== "failed";
    if (phase !== "published") schedulePublicationCheck(phase === "failed" ? 5000 : 1000);
  }

  function schedulePublicationCheck(delay) {
    publicationTimer = setTimeout(async () => {
      try { showPublication(await api("catalog-publication")); }
      catch { if (!byId("dashboard").hidden) schedulePublicationCheck(5000); }
    }, delay);
  }

  function showKontur(sync) {
    if (!sync || sync.phase === "disabled") { message("kontur-status"); return; }
    const result = sync.phase === "failed" ? sync.message : sync.lastSuccessAt ?
      `Остатки сверены ${date.format(new Date(sync.lastSuccessAt))}${sync.conflicts ? ` · Не сопоставлено ${sync.conflicts}` : ""}` :
      "Получаем товары и остатки…";
    const nextPriceCheck = sync.nextPriceSyncAt && sync.phase !== "failed" ? ` · Сверка цен около ${clockTime.format(new Date(sync.nextPriceSyncAt))}` : "";
    const label = `${demo ? "Витрина" : "Контур.Маркет"} · ${result}${nextPriceCheck}`;
    if (byId("kontur-status").textContent !== label) message("kontur-status", label);
  }

  function editingCatalog() {
    return Boolean(document.querySelector('dialog[open], .price-editor input:focus, .price-editor input[readonly], .price-editor button:enabled'));
  }

  async function refreshStock() {
    if (checkingStock || catalogPreview || document.hidden || byId("dashboard").hidden || currentView !== "products") return;
    checkingStock = true;
    try {
      const sync = await api("kontur");
      showKontur(sync);
      const version = sync.stockVersion ?? sync.lastSuccessAt;
      if (!version || version === stockSyncedAt || editingCatalog()) return;
      const revision = catalogRevision;
      const data = await api("catalog");
      if (catalogRevision !== revision || byId("dashboard").hidden || currentView !== "products" || editingCatalog()) return;
      products = data.products;
      stockSyncedAt = data.kontur?.stockVersion ?? data.kontur?.lastSuccessAt;
      showKontur(data.kontur);
      renderProducts();
    } catch {
      // Keep the last received catalog. The next check retries automatically.
    } finally {
      checkingStock = false;
    }
  }

  function updatePhoto(image, product) {
    image.removeAttribute("style");
    image.classList.remove("cutout");
    image.hidden = !product?.photo;
    if (!product?.photo) { image.removeAttribute("src"); return; }
    if (demo) image.src = product.photo;
    else {
      const url = new URL(product.photo, location.origin);
      image.src = url.pathname + url.search;
    }
    if (product.photoCrop && CSS.supports("object-view-box", product.photoCrop)) image.style.objectViewBox = product.photoCrop;
    else if (product.photoOutline) {
      image.style.clipPath = product.photoOutline;
      image.classList.add("cutout");
    }
  }

  function priceForm(product) {
    const form = node("form", "price-editor");
    const input = node("input");
    input.inputMode = "decimal";
    input.value = priceText(product.price);
    input.placeholder = "По запросу";
    input.setAttribute("aria-label", `Цена: ${product.name}`);
    const save = node("button", "", "✓");
    save.disabled = true;
    save.setAttribute("aria-label", `Сохранить цену: ${product.name}`);
    input.addEventListener("input", () => { save.disabled = input.value === priceText(product.price); });
    form.append(input, save);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      save.disabled = true;
      input.readOnly = true;
      try {
        await savePrices([{ id: product.id, revision: product.revision, priceKopecks: parsePrice(input.value) }]);
        notify("Цена сохранена");
      } catch (error) {
        notify(error.message, true);
      } finally {
        save.disabled = false;
        input.readOnly = false;
      }
    });
    if (!usesKonturPrice(product)) return form;
    const displayed = node("div");
    displayed.append(form, node("small", "product-id", "Сверяется с Контуром"));
    return displayed;
  }

  function createProductRow(product) {
    const row = node("tr");
    const toggle = node("input");
    toggle.type = "checkbox";
    toggle.checked = selected.has(product.id);
    toggle.setAttribute("aria-label", `Выбрать: ${product.name}`);
    toggle.addEventListener("change", () => {
      if (toggle.checked) selected.add(product.id);
      else selected.delete(product.id);
      updateSelection();
    });
    row.insertCell().append(toggle);
    const description = node("div", "product-cell");
    const thumb = node("div", "thumb");
    if (product.photo) {
      const image = node("img");
      image.alt = "";
      image.loading = "lazy";
      updatePhoto(image, product);
      thumb.append(image);
    } else thumb.textContent = "—";
    const copy = node("div");
    const productCode = /^\d+$/.test(product.id) ? `Код ${product.id}` : "Добавлен вручную";
    copy.append(node("div", "product-title", product.name), node("small", "product-id", product.hidden ? `${productCode} · скрыт` : productCode));
    description.append(thumb, copy);
    row.insertCell().append(description);
    row.insertCell().textContent = categories.get(product.category);
    const stock = row.insertCell();
    stock.className = "inventory-cell";
    const quantity = availableStock(product);
    if (Number.isFinite(quantity)) stock.append(node("span", "inventory-count", `${stockAmount.format(quantity)} шт.`));
    if (isUnavailable(product)) stock.append(node("span", "product-stock", "Нет в наличии"));
    else if (!Number.isFinite(quantity)) stock.textContent = "—";
    if (product.reservedQuantity > 0) stock.append(node("small", "product-id", `В резерве ${stockAmount.format(product.reservedQuantity)} шт.`));
    row.insertCell().append(priceForm(product));
    const edit = node("button", "edit-product", "Править");
    edit.type = "button";
    edit.setAttribute("aria-label", `Править товар: ${product.name}`);
    edit.addEventListener("click", () => showProductEditor(product));
    row.insertCell().append(edit);
    return row;
  }

  function renderProducts() {
    const filtered = filteredProducts();
    page = Math.max(0, Math.min(page, Math.ceil(filtered.length / pageSize) - 1));
    const start = page * pageSize;
    byId("product-rows").replaceChildren(...filtered.slice(start, start + pageSize).map(createProductRow));
    byId("no-products").hidden = Boolean(filtered.length);
    byId("product-range").textContent = filtered.length ? `${start + 1}–${Math.min(start + pageSize, filtered.length)} из ${filtered.length}` : "0 товаров";
    byId("prev-products").disabled = page === 0;
    byId("next-products").disabled = start + pageSize >= filtered.length;
    const shown = products.filter(product => !product.hidden);
    const availableCount = products.some(product => Number.isFinite(product.stockQuantity))
      ? ` · В наличии ${shown.filter(product => !isUnavailable(product)).length}` : "";
    byId("catalog-summary").textContent = `На витрине ${shown.length} из ${products.length}${availableCount}`;
    updateSelection(filtered);
  }

  async function loadCatalog() {
    const data = await api("catalog");
    catalogRevision++;
    products = data.products;
    stockSyncedAt = data.kontur?.stockVersion ?? data.kontur?.lastSuccessAt;
    categories = new Map(data.categories.map(category => [category.id, category.name]));
    fillOptions(byId("category-filter"), categories, ["", "Все разделы"]);
    fillOptions(byId("product-category"), categories, ["", "Выберите раздел"]);
    updateNewCount(data.newOrders);
    latestOrderId = data.latestOrder?.id ?? null;
    showPublication(data.publication);
    showKontur(data.kontur);
    if (!demo) byId("login").hidden = true;
    byId("dashboard").hidden = false;
    renderProducts();
  }

  function showProductEditor(product) {
    editingProduct = product;
    byId("product-form").reset();
    byId("editor-title").textContent = product ? "Редактировать товар" : "Добавить товар";
    byId("product-name").value = product?.name ?? "";
    byId("product-category").value = product?.category ?? byId("category-filter").value;
    byId("product-price").value = priceText(product?.price ?? null);
    updatePriceSource();
    byId("product-barcode").value = product?.barcode ?? "";
    byId("product-hidden").checked = product?.hidden === true;
    byId("product-out-of-stock").checked = product?.outOfStock === true;
    byId("product-out-of-stock").disabled = Boolean(product?.konturId);
    byId("availability-hint").textContent = product?.konturId ? "Наличие обновляется из Контур.Маркета." : "Товар виден покупателям, покупка отключена.";
    updatePhoto(byId("product-photo-preview"), product);
    byId("product-photo-placeholder").hidden = Boolean(product?.photo);
    message("product-error");
    byId("product-editor").showModal();
    byId("product-name").focus();
  }

  function updatePriceSource() {
    const linked = Boolean(editingProduct?.konturId);
    const konturPrice = editingProduct?.konturPrice;
    const sourcePrice = Number.isFinite(konturPrice) ? `В Контур.Маркете ${currency.format(konturPrice)}.` : "Цена берётся из Контур.Маркета.";
    message("price-source-hint", linked ? `${sourcePrice} Цена обновится при ближайшей сверке.` : "");
  }

  function releasePhoto() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = undefined;
  }

  function readPhoto(file) {
    if (!file) return Promise.resolve(null);
    if (file.size > 2 * 1024 * 1024) return Promise.reject(new Error("Выберите фото размером до 2 МБ."));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Фото не удалось прочитать. Выберите другой файл."));
      reader.readAsDataURL(file);
    });
  }

  function bulkChanges() {
    const mode = byId("bulk-mode").value;
    const change = parsePrice(byId("bulk-value").value, false);
    const changes = [];
    for (const product of products) {
      if (!selected.has(product.id) || (product.price === null && mode !== "set")) continue;
      const oldPrice = Math.round(product.price * 100);
      const priceKopecks = mode === "set" ? change : mode === "amount" ? oldPrice + change : Math.round(oldPrice * (1 + change / 10000));
      if (priceKopecks < 0 || priceKopecks > 100000000) throw new Error("После изменения цена должна быть от 0 до 1 000 000 ₽.");
      changes.push({ id: product.id, revision: product.revision, priceKopecks });
    }
    if (!changes.length) throw new Error("У выбранных товаров нет цен. Можно установить одинаковую цену.");
    return changes;
  }

  function previewBulk() {
    const mode = byId("bulk-mode").value;
    const value = byId("bulk-value").value;
    byId("bulk-value-label").textContent = { set: "Новая цена, ₽", amount: "Сумма, ₽. Например −50 или 100", percent: "Процент. Например −10 или 5" }[mode];
    byId("bulk-summary").textContent = `Выбрано товаров: ${selected.size}.`;
    message("bulk-preview");
    message("bulk-error");
    if (!value) return;
    try {
      const changes = bulkChanges();
      const prices = changes.map(change => change.priceKopecks);
      const min = displayedAmount(Math.min(...prices));
      const max = displayedAmount(Math.max(...prices));
      message("bulk-preview", `Будет обновлено: ${changes.length}. Новая цена ${min === max ? min : `от ${min} до ${max}`}.`);
    } catch (error) {
      message("bulk-error", error.message);
    }
  }

  function orderCard(order, open = false) {
    const card = node("details", "order");
    card.dataset.order = order.id;
    card.open = open;
    const summary = node("summary", "", `Заказ № ${order.number ?? order.id}`);
    summary.append(node("span", "muted", `${statuses[order.status]} · ${displayedAmount(order.total_kopecks)} · ${date.format(new Date(order.created_at))}`));
    const address = node("address");
    const name = [order.last_name, order.first_name, order.middle_name].filter(Boolean).join(" ");
    address.append(node("p", "", name || "Контакты не указаны"));
    if (order.phone) {
      const phone = node(demo ? "span" : "a", "", order.phone);
      if (!demo) phone.href = `tel:${order.phone}`;
      address.append(phone);
    }
    if (order.delivery_address) {
      address.append(node("p", "", [order.delivery_address, order.delivery_details].filter(Boolean).join(", ")));
      address.append(node("p", "muted", order.delivery_fee_kopecks ? `Доставка ${displayedAmount(order.delivery_fee_kopecks)}` : "Доставка бесплатная"));
    }
    const items = node("ul");
    for (const item of order.items) items.append(node("li", "", `${item.name} × ${item.quantity} · ${displayedAmount(item.unitPriceKopecks * item.quantity)}`));
    const status = node("fieldset");
    const label = node("label", "", "Статус заказа");
    const select = node("select");
    select.id = `order-${order.id}-status`;
    label.htmlFor = select.id;
    const activeOrder = order.status === "new" || order.status === "in_progress";
    const options = Object.entries(statuses).filter(([value]) =>
      !order.hasReservation || value === order.status || (activeOrder && value !== "new"));
    fillOptions(select, options.map(([value, name]) => [value,
      !demo && order.hasReservation && activeOrder && value === "completed" ? "Выполнен после списания" : name,
    ]));
    select.disabled = options.length === 1;
    select.value = order.status;
    select.addEventListener("change", async () => {
      select.disabled = true;
      try {
        const result = await api(`orders/${order.id}`, "PATCH", { status: select.value, previousStatus: order.status });
        updateNewCount(result.newOrders);
        await loadOrders();
        notify("Статус заказа сохранён");
      } catch (error) {
        select.value = order.status;
        notify(error.message, true);
      } finally {
        select.disabled = false;
      }
    });
    status.append(label, select);
    card.append(summary, address, items, status);
    if (order.hasReservation && activeOrder) {
      const hold = order.reservedUntil ? `Резерв до ${date.format(new Date(order.reservedUntil))}` : "Товары в резерве";
      const hint = demo ? `${hold}.` : `${hold}. Перед завершением проведите продажу в Контур.Маркете.`;
      card.append(node("p", "muted", hint));
    }
    return card;
  }

  async function loadOrders({ append = false, quiet = false } = {}) {
    if (!append) lastOrderListRefresh = Date.now();
    const generation = ++orderLoad;
    const list = byId("order-list");
    const params = new URLSearchParams({ status: byId("order-status-filter").value });
    if (append && nextOrders) params.set("before", nextOrders);
    try {
      const data = await api(`orders?${params}`);
      if (generation !== orderLoad || currentView !== "orders") return;
      updateNewCount(data.newOrders);
      const open = new Set([...list.querySelectorAll("details[open]")].map(card => card.dataset.order));
      const cards = data.orders.map(order => orderCard(order, open.has(String(order.id))));
      if (append) list.append(...cards);
      else list.replaceChildren(...cards);
      nextOrders = data.next;
      byId("more-orders").hidden = nextOrders === null;
      byId("no-orders").hidden = Boolean(list.children.length);
    } catch (error) {
      if (!quiet) notify(error.message, true);
    }
  }

  function openView(view) {
    currentView = view;
    for (const name of ["products", "orders"]) {
      byId(`${name}-panel`).hidden = name !== view;
      if (name === view) byId(`${name}-tab`).setAttribute("aria-current", "page");
      else byId(`${name}-tab`).removeAttribute("aria-current");
    }
    if (view === "orders") loadOrders();
    if (view === "products") refreshStock();
  }

  byId("login-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    try {
      await api("login", "POST", Object.fromEntries(new FormData(event.currentTarget)));
      byId("login-form").reset();
      message("login-error");
      await loadCatalog();
      openView("products");
    } catch (error) { message("login-error", error.message); }
  });
  byId("logout").addEventListener("click", async () => {
    if (demo) {
      try { await window.sladkoDemoOrders.clear(); }
      catch { notify("Браузер заблокировал очистку демо-заказов.", true); return; }
      location.reload();
      return;
    }
    try { await api("logout", "POST"); revealLogin(); }
    catch (error) { notify(error.message, true); }
  });
  byId("retry-publication").addEventListener("click", async () => {
    try { showPublication(await api("catalog-publication", "POST")); }
    catch (error) { notify(error.message, true); }
  });
  for (const name of ["products", "orders"]) byId(`${name}-tab`).addEventListener("click", () => openView(name));
  fillOptions(byId("order-status-filter"), Object.entries(statuses), ["all", "Все"]);
  byId("order-status-filter").addEventListener("change", () => loadOrders());
  byId("refresh-orders").addEventListener("click", () => loadOrders());
  byId("more-orders").addEventListener("click", () => loadOrders({ append: true }));
  if (!catalogPreview) {
    const soundButton = byId("order-sound");
    const Audio = window.AudioContext || window.webkitAudioContext;
    soundButton.hidden = !Audio;
    soundButton.addEventListener("click", async () => {
      soundButton.disabled = true;
      try {
        if (!orderSoundEnabled) {
          orderAudio ??= new Audio();
          await orderAudio.resume();
        }
        orderSoundEnabled = !orderSoundEnabled;
        soundButton.textContent = orderSoundEnabled ? "Выключить звук заказов" : "Включить звук заказов";
        playOrderSound();
      } catch { notify("Не удалось включить звук. Попробуйте ещё раз.", true); }
      finally { soundButton.disabled = false; }
    });
    byId("dismiss-order-alert").addEventListener("click", () => {
      byId("order-alert").hidden = true;
      byId("orders-tab").focus();
    });
    byId("open-order-alert").addEventListener("click", () => {
      byId("order-alert").hidden = true;
      byId("order-status-filter").value = "all";
      openView("orders");
      byId("orders-heading").focus();
    });
    setInterval(checkOrders, 5000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkOrders(); });
    setInterval(refreshStock, 5000);
    document.addEventListener("visibilitychange", refreshStock);
  }
  if (demo) {
    window.addEventListener("storage", event => {
      if (event.key !== null && !window.sladkoDemoOrders.isOrderKey(event.key)) return;
      checkOrders(true);
    });
  }
  for (const id of ["product-search", "category-filter", "visibility-filter"]) {
    byId(id).addEventListener("input", () => { page = 0; renderProducts(); });
  }
  byId("prev-products").addEventListener("click", () => { page--; renderProducts(); });
  byId("next-products").addEventListener("click", () => { page++; renderProducts(); });
  byId("select-filtered").addEventListener("change", event => {
    for (const product of filteredProducts()) {
      if (event.currentTarget.checked) selected.add(product.id);
      else selected.delete(product.id);
    }
    renderProducts();
  });
  for (const close of document.querySelectorAll("[data-close]")) close.addEventListener("click", () => byId(close.dataset.close).close());
  byId("add-product").addEventListener("click", () => showProductEditor());
  byId("product-editor").addEventListener("close", releasePhoto);
  byId("product-photo").addEventListener("change", event => {
    releasePhoto();
    const [file] = event.currentTarget.files;
    if (file) photoUrl = URL.createObjectURL(file);
    const preview = byId("product-photo-preview");
    updatePhoto(preview, editingProduct);
    if (photoUrl) {
      preview.removeAttribute("style");
      preview.src = photoUrl;
      preview.hidden = false;
    }
    byId("product-photo-placeholder").hidden = !preview.hidden;
  });
  byId("product-form").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.submitter || byId("product-form").querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    const input = Object.fromEntries(new FormData(event.currentTarget));
    const item = editingProduct;
    try {
      const image = await readPhoto(input.photo?.size ? input.photo : null);
      const body = {
        name: input.name, category: input.category, barcode: input.barcode, priceKopecks: parsePrice(input.price),
        hidden: input.hidden === "on", outOfStock: input.outOfStock === "on", image, revision: item?.revision,
      };
      const { product, publication } = await api(item ? `products/${item.id}` : "products", item ? "PATCH" : "POST", body);
      if (!item) {
        page = 0;
        byId("product-search").value = "";
        byId("category-filter").value = "";
        byId("visibility-filter").value = product.hidden ? "hidden" : "shown";
      }
      applyProducts([product]);
      showPublication(publication);
      byId("product-editor").close();
      notify(item ? "Товар обновлён" : "Товар добавлен");
    } catch (error) { message("product-error", error.message); }
    finally { submit.disabled = false; }
  });
  byId("bulk-prices").addEventListener("click", () => {
    byId("bulk-form").reset();
    previewBulk();
    byId("bulk-editor").showModal();
    byId("bulk-value").focus();
  });
  byId("bulk-mode").addEventListener("change", previewBulk);
  byId("bulk-value").addEventListener("input", previewBulk);
  byId("bulk-form").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.submitter || byId("bulk-form").querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const changes = bulkChanges();
      await savePrices(changes);
      selected.clear();
      renderProducts();
      byId("bulk-editor").close();
      notify(`Обновлено цен: ${changes.length}`);
    } catch (error) { message("bulk-error", error.message); }
    finally { submit.disabled = false; }
  });

  loadCatalog().then(() => {
    if (demo && location.hash === "#orders") openView("orders");
  }).catch(error => {
    if (demo) {
      message("demo-error", "Демо не загрузилось. Обновите страницу.");
      return;
    }
    if (byId("login").hidden) { revealLogin(); message("login-error", error.message); }
  });
})();
