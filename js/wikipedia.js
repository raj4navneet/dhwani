const summaryCache = new Map();
let activeWikiReqId = 0;

export function getWikipediaUrl(slug) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(slug).replace(/%2F/g, "/")}`;
}

export async function fetchWikipediaSummary(slug) {
  if (!slug) return null;
  if (summaryCache.has(slug)) return summaryCache.get(slug);

  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  const data = await res.json();
  const entry = {
    title: data.title || slug.replace(/_/g, " "),
    extract: (data.extract || "").trim(),
    url: data.content_urls?.desktop?.page || getWikipediaUrl(slug)
  };
  summaryCache.set(slug, entry);
  return entry;
}

export function hydrateWikipediaBox({ slug, fallbackText, textEl, linkEl, titleEl, statusEl }) {
  const reqId = ++activeWikiReqId;
  const fallbackUrl = slug ? getWikipediaUrl(slug) : "https://en.wikipedia.org/wiki/Scale_(music)";

  if (linkEl) {
    linkEl.href = fallbackUrl;
    linkEl.style.display = "inline-flex";
  }
  if (titleEl) {
    titleEl.textContent = slug ? `Wikipedia · ${slug.replace(/_/g, " ")}` : "Wikipedia History";
  }
  if (textEl) {
    textEl.textContent = fallbackText || "";
    textEl.scrollTop = 0;
  }

  if (!slug) {
    if (statusEl) statusEl.textContent = "Local";
    return;
  }

  if (summaryCache.has(slug)) {
    const cached = summaryCache.get(slug);
    if (textEl && cached.extract) textEl.textContent = cached.extract;
    if (linkEl && cached.url) linkEl.href = cached.url;
    if (titleEl && cached.title) titleEl.textContent = `Wikipedia · ${cached.title}`;
    if (statusEl) statusEl.textContent = "Live";
    return;
  }

  if (statusEl) statusEl.textContent = "Loading…";

  fetchWikipediaSummary(slug)
    .then(entry => {
      if (reqId !== activeWikiReqId || !entry) return;
      if (textEl && entry.extract) textEl.textContent = entry.extract;
      if (linkEl && entry.url) linkEl.href = entry.url;
      if (titleEl && entry.title) titleEl.textContent = `Wikipedia · ${entry.title}`;
      if (statusEl) statusEl.textContent = "Live";
    })
    .catch(() => {
      if (reqId !== activeWikiReqId) return;
      if (statusEl) statusEl.textContent = "Fallback";
    });
}
