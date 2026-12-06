(() => {
  "use strict";
  const gitHubSource = "https://raw.githubusercontent.com/Forres-creator/sladko-i-tochka-preview/refs/heads/main/";
  const pagesSource = new URL("./", document.currentScript.src);
  const base = window.catalogProducts;
  if (!Array.isArray(base)) return;
  const knownCategories = new Set(window.catalogCategories.map(category => category.id));
  let version;
  let publishedAt = "";
  let checking = false;
  let resolveInitialCatalog;
  window.catalogReady = new Promise(resolve => { resolveInitialCatalog = resolve; });

  async function fetchState(url) {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error("Catalog is temporarily unavailable");
    const state = await response.json();
    if (!Array.isArray(state.products) || typeof state.version !== "string" ||
        typeof state.publishedAt !== "string" || !Number.isFinite(Date.parse(state.publishedAt))) {
      throw new Error("Invalid catalog state");
    }
    return state;
  }

  async function refresh() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const statePath = `catalog-state.json?t=${Date.now()}`;
      const responses = await Promise.allSettled([fetchState(`${gitHubSource}${statePath}`), fetchState(new URL(statePath, pagesSource))]);
      const state = responses.reduce((latest, result) => {
        if (result.status !== "fulfilled") return latest;
        return !latest || result.value.publishedAt > latest.publishedAt ? result.value : latest;
      }, null);
      if (!state || state.publishedAt < publishedAt) return;
      publishedAt = state.publishedAt;
      if (state.version === version) return;

      const products = new Map(base.map(product => [product.id, product]));
      for (const update of state.products) {
        if (!update || typeof update.id !== "string" || !knownCategories.has(update.category)) continue;
        if (update.hidden) {
          products.delete(update.id);
          continue;
        }
        const product = { ...products.get(update.id), ...update };
        if (typeof update.photo === "string" && update.photo.startsWith("assets/managed/")) {
          product.photo = new URL(update.photo, gitHubSource).href;
          delete product.photoCrop;
          delete product.photoOutline;
        }
        products.set(update.id, product);
      }
      version = state.version;
      const currentProducts = [...products.values()];
      if (resolveInitialCatalog) {
        resolveInitialCatalog(currentProducts);
        resolveInitialCatalog = undefined;
      } else {
        window.dispatchEvent(new CustomEvent("sladko-catalog-updated", { detail: currentProducts }));
      }
    } catch {
      // Keep the last available catalog until the next successful refresh.
    } finally {
      checking = false;
    }
  }

  setInterval(refresh, 4000);
  document.addEventListener("visibilitychange", refresh);
  refresh();
})();
