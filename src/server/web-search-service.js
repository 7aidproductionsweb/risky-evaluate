function pruneCache(cache, maxEntries) {
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }

  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

function normalizeBraveResults(payload = {}) {
  return (payload?.web?.results ?? []).slice(0, 5).map((entry) => ({
    title: entry.title ?? "",
    snippet: entry.description ?? "",
    url: entry.url ?? "",
  }));
}

function normalizeTavilyResults(payload = {}) {
  return (payload?.results ?? []).slice(0, 5).map((entry) => ({
    title: entry.title ?? "",
    snippet: entry.content ?? entry.snippet ?? "",
    url: entry.url ?? "",
  }));
}

function normalizeSerperResults(payload = {}) {
  return (payload?.organic ?? []).slice(0, 5).map((entry) => ({
    title: entry.title ?? "",
    snippet: entry.snippet ?? "",
    url: entry.link ?? "",
  }));
}

async function fetchJson(url, { fetchImpl, signal, headers = {}, method = "GET", body } = {}) {
  const response = await fetchImpl(url, {
    method,
    signal,
    headers,
    ...(body ? { body } : {}),
  });

  if (!response.ok) {
    throw new Error(`Web search failed with ${response.status}`);
  }

  return response.json();
}

export function createWebSearchService({
  timeoutMs = 4500,
  provider = "auto",
  tavilyApiKey = "",
  braveApiKey = "",
  serperApiKey = "",
  fetchImpl = fetch,
  maxCacheEntries = 64,
} = {}) {
  const cache = new Map();

  function getProvider() {
    if (provider !== "auto") {
      return provider;
    }

    if (tavilyApiKey) {
      return "tavily";
    }

    if (braveApiKey) {
      return "brave";
    }

    if (serperApiKey) {
      return "serper";
    }

    return "none";
  }

  return {
    async search(query) {
      const normalizedQuery = String(query || "").trim();
      if (!normalizedQuery) {
        return { query: normalizedQuery, results: [] };
      }

      const cached = cache.get(normalizedQuery);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.payload;
      }

      pruneCache(cache, maxCacheEntries);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      try {
        let results = [];
        const selectedProvider = getProvider();

        if (selectedProvider === "tavily") {
          const payload = await fetchJson("https://api.tavily.com/search", {
            fetchImpl,
            signal: controller.signal,
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
              authorization: `Bearer ${tavilyApiKey}`,
            },
            body: JSON.stringify({
              query: normalizedQuery,
              topic: "general",
              search_depth: "basic",
              max_results: 5,
              include_answer: false,
            }),
          });
          results = normalizeTavilyResults(payload);
        } else if (selectedProvider === "brave") {
          const url = new URL("https://api.search.brave.com/res/v1/web/search");
          url.searchParams.set("q", normalizedQuery);
          url.searchParams.set("count", "5");
          url.searchParams.set("country", "fr");
          url.searchParams.set("search_lang", "fr");
          const payload = await fetchJson(url, {
            fetchImpl,
            signal: controller.signal,
            headers: {
              accept: "application/json",
              "x-subscription-token": braveApiKey,
            },
          });
          results = normalizeBraveResults(payload);
        } else if (selectedProvider === "serper") {
          const payload = await fetchJson("https://google.serper.dev/search", {
            fetchImpl,
            signal: controller.signal,
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
              "x-api-key": serperApiKey,
            },
            body: JSON.stringify({
              q: normalizedQuery,
              gl: "fr",
              hl: "fr",
              num: 5,
            }),
          });
          results = normalizeSerperResults(payload);
        } else if (selectedProvider === "none") {
          return {
            query: normalizedQuery,
            results: [],
            warning: "No web search provider configured.",
          };
        } else {
          throw new Error(`Unsupported web search provider: ${selectedProvider}`);
        }

        const finalPayload = { query: normalizedQuery, results };
        cache.set(normalizedQuery, {
          payload: finalPayload,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });

        return finalPayload;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
