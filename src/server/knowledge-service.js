function tokenize(value) {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/i)
    .filter(Boolean);
}

export function scoreKnowledgeMatch(query, content) {
  const queryTerms = tokenize(query);
  const contentTerms = new Set(tokenize(content));
  let score = 0;

  for (const term of queryTerms) {
    if (contentTerms.has(term)) {
      score += 1;
    }
  }

  return score;
}

function isTimeSensitiveQuery(query) {
  return /\b(aujourd'hui|today|maintenant|horaire|horaires|ouvert|ouverte|actuel|actuelle|cette semaine)\b/i.test(
    query ?? "",
  );
}

export function createKnowledgeService({ localEntries = [], getLocalEntries, webSearch }) {
  return {
    async answer(query) {
      const entries = typeof getLocalEntries === "function" ? await getLocalEntries(query) : localEntries;
      const rankedEntries = entries
        .map((entry) => ({
          ...entry,
          score: scoreKnowledgeMatch(query, `${entry.title} ${entry.content}`),
        }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score);

      if (rankedEntries.length > 0 && !isTimeSensitiveQuery(query)) {
        return {
          source: "local",
          query,
          results: rankedEntries.slice(0, 3).map(({ id, title, content }) => ({
            id,
            title,
            snippet: content,
          })),
        };
      }

      const webPayload = await webSearch(query);
      return {
        source: "web",
        query,
        results: webPayload.results ?? [],
      };
    },
  };
}
