(() => {
  "use strict";

  window.createDeliveryCheckout = ({ demo, backend, formatPrice, onChange }) => {
    const byId = id => document.getElementById(id);
    const fields = byId("delivery-fields");
    const address = byId("delivery-address");
    const details = byId("delivery-details");
    const list = byId("delivery-suggestions");
    const status = byId("delivery-status");
    const url = path => backend ? new URL(path, backend) : path;
    const examples = [
      { id: "demo-city", address: "Казань, тестовый адрес 1", zone: "city" },
      { id: "demo-suburb", address: "Пригород, тестовый адрес 2", zone: "suburb" },
    ];
    let options;
    let selected;
    let timer;
    let pending;

    function showStatus(text = "") {
      status.textContent = text;
      status.hidden = !text;
    }

    function showSuggestions(items) {
      list.replaceChildren(...items.map(item => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = item.address;
        button.addEventListener("click", () => {
          selected = item.zone ? item : undefined;
          address.value = item.address;
          showSuggestions([]);
          showStatus(item.zone === "city" ? "Доставка по Казани" : item.zone === "suburb" ? "Доставка в пригород" : "По этому адресу доставка недоступна.");
          address.focus({ preventScroll: true });
          onChange();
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
        showSuggestions(data.suggestions);
        showStatus(data.suggestions.length ? "Выберите дом из списка." : "Дом не найден. Проверьте город, улицу и номер дома.");
      } catch (error) {
        if (!controller.signal.aborted) showStatus(error.message && error.name === "Error" ? error.message : "Подсказки пока недоступны. Попробуйте ещё раз.");
      } finally {
        if (pending === controller) pending = undefined;
      }
    }

    address.addEventListener("input", () => {
      selected = undefined;
      pending?.abort();
      clearTimeout(timer);
      showSuggestions([]);
      showStatus();
      onChange();
      if (demo) { showSuggestions(examples); return; }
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
          byId("delivery-tariffs").textContent = `По Казани ${formatPrice(rates.city)}. Пригород ${formatPrice(rates.suburb)}. Бесплатно от ${formatPrice(rates.freeFrom)}.${demo ? " Выберите тестовый адрес." : ""}`;
        }
      }
      if (demo && !selected) showSuggestions(examples);
    }

    function total(subtotal) {
      byId("delivery-summary").hidden = !options?.enabled;
      if (!selected) { byId("delivery-fee").textContent = "Укажите адрес"; return subtotal; }
      const fee = subtotal >= options.rates.freeFrom ? 0 : options.rates[selected.zone];
      byId("delivery-fee").textContent = fee ? formatPrice(fee) : "Бесплатно";
      return subtotal + fee;
    }

    function order(subtotal) {
      if (!options?.enabled) return undefined;
      if (!selected) {
        address.focus();
        throw new Error("Выберите адрес доставки из списка.");
      }
      if (demo) return { address: selected.address, details: details.value.trim(), fee: total(subtotal) - subtotal };
      return { houseId: selected.id, details: details.value.trim() };
    }

    function reset() {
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
