(() => {
  "use strict";

  const regionPrefix = /^(?:\d{6}[\s,]+)?(?:(?:респ(?:ублика)?\.?\s*)?татарстан|рт)(?=$|[\s,])[\s,]*/iu;
  const previewLocality = /(?:^|,)\s*(?:\d{6}\s+)?(?:(?:г(?:ород)?|с(?:ело)?|д(?:еревня)?|п(?:ос(?:[её]лок)?|гт)?)\.?\s*)?(казань|осиново|высокая\s+гора|столбище|усады|куюки)(?=$|[\s,])/iu;
  const houseNumber = /(?:^|[\s,])(?:д(?:ом)?\.?\s*)?\d{1,5}[а-яa-z]?(?:[/-]\d{1,5}[а-яa-z]?)?(?=$|\s*,|\s+(?:к(?:орпус)?|стр(?:оение)?)\.?\s*\d)/iu;
  const addressKey = value => value.replace(regionPrefix, "").toLowerCase().replace(/ё/g, "е").replace(/[\s,.]+/g, "");

  window.createDeliveryCheckout = ({ demo, backend, formatPrice, onChange }) => {
    const byId = id => document.getElementById(id);
    const fields = byId("delivery-fields");
    const address = byId("delivery-address");
    const details = byId("delivery-details");
    const list = byId("delivery-suggestions");
    const status = byId("delivery-status");
    const url = path => backend ? new URL(path, backend) : path;
    const outsideAreaMessage = "По этому адресу доставка недоступна.";
    const deliveryMessages = { city: "Доставка по Казани", suburb: "Доставка в ближайший пригород" };
    let options;
    let selected;
    let outsideArea = false;
    let timer;
    let pending;

    function showStatus(text = "") {
      status.textContent = text;
      status.hidden = !text;
    }

    function updatePreviewAddress() {
      const value = address.value.trim();
      // GitHub Pages checks locality names without sending the address to another service.
      const locality = previewLocality.exec(value.replace(regionPrefix, ""))?.[1];
      const hasHouseNumber = houseNumber.test(value);
      const zone = locality?.toLowerCase() === "казань" ? "city" : "suburb";
      outsideArea = hasHouseNumber && !locality;
      selected = hasHouseNumber && locality ? { address: value, zone } : undefined;
      showStatus(outsideArea ? "Не удалось определить зону доставки. Проверьте название города или посёлка." : selected ? deliveryMessages[zone] : "");
      onChange();
    }

    function selectAddress(item) {
      outsideArea = !item.zone;
      selected = item.zone ? item : undefined;
      showSuggestions([]);
      showStatus(deliveryMessages[item.zone] || outsideAreaMessage);
      onChange();
    }

    function showSuggestions(items) {
      list.replaceChildren(...items.map(item => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = item.address;
        button.addEventListener("click", () => {
          address.value = item.address;
          selectAddress(item);
          address.focus({ preventScroll: true });
        });
        row.append(button);
        return row;
      }));
      list.hidden = items.length === 0;
    }

    async function lookup(query) {
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch(url("/api/delivery/suggest"), {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8500)]),
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(data.message);
        const key = addressKey(query);
        const exactMatches = data.suggestions.filter(item => addressKey(item.address) === key);
        if (exactMatches.length === 1) {
          selectAddress(exactMatches[0]);
          return;
        }
        showSuggestions(data.suggestions);
        showStatus(data.suggestions.length ? "Выберите дом из списка." : "Дом не найден. Проверьте город, улицу и номер дома.");
      } catch (error) {
        if (!controller.signal.aborted) showStatus(error.message && error.name === "Error" ? error.message : "Подсказки пока недоступны. Попробуйте ещё раз.");
      } finally {
        if (pending === controller) pending = undefined;
      }
    }

    address.addEventListener("input", () => {
      if (demo) { updatePreviewAddress(); return; }
      outsideArea = false;
      selected = undefined;
      pending?.abort();
      clearTimeout(timer);
      showSuggestions([]);
      showStatus();
      onChange();
      const query = address.value.trim();
      if (options?.enabled && query.length >= 3) timer = setTimeout(() => lookup(query), 350);
    });
    address.addEventListener("keydown", event => {
      if (event.key === "Enter" && !selected) event.preventDefault();
      if (event.key === "ArrowDown" && !list.hidden) {
        event.preventDefault();
        list.querySelector("button")?.focus();
      }
    });

    async function open() {
      if (!options) {
        const response = await fetch(demo ? "delivery-rates.json" : url("/api/delivery/options"), { signal: AbortSignal.timeout(7000) });
        if (!response.ok) throw new Error("Условия доставки пока недоступны.");
        const data = await response.json();
        options = demo ? { enabled: true, rates: data } : data;
        fields.hidden = !options.enabled;
        address.required = options.enabled;
        if (options.enabled) {
          const { rates } = options;
          byId("delivery-tariffs").textContent = `По Казани ${formatPrice(rates.city)}. Пригород ${formatPrice(rates.suburb)}. Бесплатно от ${formatPrice(rates.freeFrom)}.`;
        }
        if (demo) {
          address.type = "text";
          address.autocomplete = "street-address";
        }
      }
      if (demo) updatePreviewAddress();
    }

    function total(subtotal) {
      byId("delivery-summary").hidden = !options?.enabled;
      if (!selected) { byId("delivery-fee").textContent = outsideArea ? "Недоступна" : "Укажите адрес"; return subtotal; }
      const fee = subtotal >= options.rates.freeFrom ? 0 : options.rates[selected.zone];
      byId("delivery-fee").textContent = fee ? formatPrice(fee) : "Бесплатно";
      return subtotal + fee;
    }

    function order(subtotal) {
      if (!options?.enabled) return undefined;
      if (!selected) {
        address.focus();
        if (outsideArea) throw new Error(outsideAreaMessage);
        throw new Error(demo ? "Введите город, улицу и номер дома." : "Выберите адрес доставки из списка.");
      }
      if (demo) return { address: selected.address, details: details.value.trim(), fee: total(subtotal) - subtotal };
      return { houseId: selected.id, details: details.value.trim() };
    }

    function reset() {
      outsideArea = false;
      selected = undefined;
      pending?.abort();
      clearTimeout(timer);
      address.value = "";
      details.value = "";
      showSuggestions([]);
      showStatus();
    }

    return { open, total, order, reset };
  };
})();
