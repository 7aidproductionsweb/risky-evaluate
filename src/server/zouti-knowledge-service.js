import { scoreKnowledgeMatch } from "./knowledge-service.js";

export function createZoutiKnowledgeService({ getEntries }) {
  return {
    async search(query) {
      const entries = typeof getEntries === "function" ? await getEntries(query) : [];
      const rankedEntries = entries
        .map((entry) => ({
          ...entry,
          score: scoreKnowledgeMatch(query, `${entry.title} ${entry.content}`),
        }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score);

      return {
        source: "supabase",
        query,
        results: rankedEntries.slice(0, 5).map(({ id, sourceTable, title, content, metadata }) => ({
          id,
          sourceTable,
          title,
          snippet: content,
          metadata,
        })),
      };
    },
  };
}
