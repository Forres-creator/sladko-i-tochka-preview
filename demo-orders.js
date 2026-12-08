(() => {
  "use strict";

  const prefix = "sladko-demo-order-v1:";
  const reserveMs = 30 * 60 * 1000;
  const isOrderKey = key => typeof key === "string" && key.startsWith(prefix);
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
  };

  function withOrderLock(work) {
    if (!navigator.locks) throw new Error("Для проверки резерва откройте витрину в обновлённом браузере.");
    return navigator.locks.request(prefix, work);
  }

  function create(items, { lastName, firstName, middleName, phone }, rawProducts, delivery) {
    return withOrderLock(() => {
      const reserved = quantities();
      const lines = items.map(({ id, name, quantity, unitPriceKopecks }) => {
        const product = rawProducts.find(item => item.id === id);
        const tracked = Number.isFinite(product?.stockQuantity);
        const available = tracked ? Math.max(0, product.stockQuantity - (reserved.get(id) ?? 0)) : Infinity;
        if (!product || product.outOfStock || quantity > available) {
          throw new Error(`«${name}» сейчас недоступен в этом количестве. Проверьте остаток в корзине.`);
        }
        return { id, name, quantity, unitPriceKopecks, reserved: tracked };
      });
      return save(lines, { lastName, firstName, middleName, phone }, delivery);
    });
  }

  function save(lines, { lastName, firstName, middleName, phone }, delivery) {
    const id = crypto.randomUUID();
    const order = {
      id, number: id.slice(0, 8).toUpperCase(), status: "new", created_at: new Date().toISOString(), items: lines,
      total_kopecks: lines.reduce((total, item) => total + item.quantity * item.unitPriceKopecks, delivery?.fee ?? 0),
      last_name: lastName.trim(), first_name: firstName.trim(), middle_name: middleName.trim(), phone: phone.trim(),
    };
    if (delivery) Object.assign(order, { delivery_address: delivery.address, delivery_details: delivery.details, delivery_fee_kopecks: delivery.fee });
    localStorage.setItem(prefix + id, JSON.stringify(order));
    return order;
  }

  function list() {
    try {
      return Object.keys(localStorage).filter(isOrderKey).map(read)
        .filter(order => order && Array.isArray(order.items) && Number.isFinite(Date.parse(order.created_at)))
        .map(describeReservation)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    } catch { return []; }
  }

  function describeReservation(order) {
    const hasReservation = order.items.some(item => item.reserved);
    const deadline = Date.parse(order.created_at) + reserveMs;
    const status = hasReservation && order.status === "new" && deadline <= Date.now() ? "cancelled" : order.status;
    const reservedUntil = hasReservation && status === "new" ? new Date(deadline).toISOString() : null;
    return { ...order, status, hasReservation, reservedUntil };
  }

  function quantities() {
    const totals = new Map();
    for (const order of list()) {
      if (order.status !== "new" && order.status !== "in_progress") continue;
      for (const item of order.items) {
        if (item.reserved) totals.set(item.id, (totals.get(item.id) ?? 0) + item.quantity);
      }
    }
    return totals;
  }

  function updateStatus(id, status, previousStatus) {
    return withOrderLock(() => {
      const key = prefix + id;
      const order = read(key);
      if (!order) return false;
      const current = describeReservation(order);
      if (current.status !== previousStatus) throw new Error("Заказ уже изменился. Обновите список.");
      if (current.hasReservation && status !== previousStatus && (status === "new" || previousStatus === "completed" || previousStatus === "cancelled")) {
        throw new Error("Для повторного резервирования оформите новый заказ.");
      }
      localStorage.setItem(key, JSON.stringify({ ...order, status }));
      return true;
    });
  }

  function clear() {
    return withOrderLock(() => {
      for (const key of Object.keys(localStorage).filter(isOrderKey)) localStorage.removeItem(key);
    });
  }

  window.sladkoDemoOrders = { create, list, updateStatus, clear, isOrderKey, quantities };
})();
