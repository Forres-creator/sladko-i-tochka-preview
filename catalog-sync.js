(() => {
  "use strict";
  const gitHubSource = "https://raw.githubusercontent.com/Forres-creator/sladko-i-tochka-preview/main/";
  const base = window.catalogProducts;
  if (!Array.isArray(base)) return;
  const knownCategories = new Set(window.catalogCategories.map(category => category.id));
  let version;
  let publishedAt = "";
  let checking = false;

  async function fetchState(url) {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error("Catalog is temporarily unavailable");
    return response.json();
  }

  async function refresh() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const state = await fetchState(`${gitHubSource}catalog-state.json?t=${Date.now()}`)
        .catch(() => fetchState("catalog-state.json"));
      if (!Array.isArray(state.products) || typeof state.publishedAt !== "string" ||
          state.version === version || state.publishedAt < publishedAt) return;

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
      publishedAt = state.publishedAt;
      window.dispatchEvent(new CustomEvent("sladko-catalog-updated", { detail: [...products.values()] }));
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
