(() => {
  "use strict";

  const prefix = "sladko-demo-order-v1:";
  const isOrderKey = key => typeof key === "string" && key.startsWith(prefix);
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
  };

  function create(items, { lastName, firstName, middleName, phone }) {
    const lines = items.map(({ name, quantity, unitPriceKopecks }) => ({ name, quantity, unitPriceKopecks }));
    const id = crypto.randomUUID();
    const order = {
      id, number: id.slice(0, 8).toUpperCase(), status: "new", created_at: new Date().toISOString(), items: lines,
      total_kopecks: lines.reduce((total, item) => total + item.quantity * item.unitPriceKopecks, 0),
      last_name: lastName.trim(), first_name: firstName.trim(), middle_name: middleName.trim(), phone: phone.trim(),
    };
    localStorage.setItem(prefix + id, JSON.stringify(order));
    return order;
  }

  function list() {
    try {
      return Object.keys(localStorage).filter(isOrderKey).map(read)
        .filter(order => order && Array.isArray(order.items) && typeof order.created_at === "string")
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    } catch { return []; }
  }

  function updateStatus(id, status) {
    const key = prefix + id;
    const order = read(key);
    if (!order) return false;
    localStorage.setItem(key, JSON.stringify({ ...order, status }));
    return true;
  }

  function clear() {
    for (const key of Object.keys(localStorage).filter(isOrderKey)) localStorage.removeItem(key);
  }

  window.sladkoDemoOrders = { create, list, updateStatus, clear, isOrderKey };
})();
