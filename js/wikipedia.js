const summaryCache = new Map();
let activeWikiReqId = 0;

export function getWikipediaUrl(slug) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(slug).replace(/%2F/g, "/")}`;
}

function formatWikiParagraph(rawExtract, fallbackText = "") {
  const clean = (rawExtract || "")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!clean) return fallbackText || "";
  if (clean.length < 160 && fallbackText && !clean.toLowerCase().includes(fallbackText.slice(0, 28).toLowerCase())) {
    return `${clean} ${fallbackText}`;
  }
  return clean;
}

export async function fetchWikipediaSummary(slug) {
  if (!slug) return null;
  if (summaryCache.has(slug)) return summaryCache.get(slug);

  // Use MediaWiki extracts API (exsentences=5) for a full readable paragraph instead of 1-line REST stubs
  const apiUrl =
    `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url` +
    `&exintro=1&explaintext=1&exsentences=5&redirects=1&format=json&formatversion=2&origin=*` +
    `&titles=${encodeURIComponent(slug)}`;

  let entry = null;
  try {
    const res = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = await res.json();
      const page = data?.query?.pages?.[0];
      if (page && !page.missing && page.extract) {
        entry = {
          title: page.title || slug.replace(/_/g, " "),
          extract: page.extract.trim(),
          url: page.canonicalurl || page.fullurl || getWikipediaUrl(slug)
        };
      }
    }
  } catch {
    // Fall through to REST summary endpoint
  }

  if (!entry) {
    const restUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`;
    const res = await fetch(restUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    const data = await res.json();
    entry = {
      title: data.title || slug.replace(/_/g, " "),
      extract: (data.extract || "").trim(),
      url: data.content_urls?.desktop?.page || getWikipediaUrl(slug)
    };
  }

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
    if (textEl) textEl.textContent = formatWikiParagraph(cached.extract, fallbackText);
    if (linkEl && cached.url) linkEl.href = cached.url;
    if (titleEl && cached.title) titleEl.textContent = `Wikipedia · ${cached.title}`;
    if (statusEl) statusEl.textContent = "Live";
    return;
  }

  if (statusEl) statusEl.textContent = "Loading…";

  fetchWikipediaSummary(slug)
    .then(entry => {
      if (reqId !== activeWikiReqId || !entry) return;
      if (textEl) textEl.textContent = formatWikiParagraph(entry.extract, fallbackText);
      if (linkEl && entry.url) linkEl.href = entry.url;
      if (titleEl && entry.title) titleEl.textContent = `Wikipedia · ${entry.title}`;
      if (statusEl) statusEl.textContent = "Live";
    })
    .catch(() => {
      if (reqId !== activeWikiReqId) return;
      if (statusEl) statusEl.textContent = "Fallback";
    });
}
