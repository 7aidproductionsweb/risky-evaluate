import { DEFAULT_KNOWLEDGE_ENTRIES } from "./seed-knowledge.js";

export function createKnowledgeEntriesProvider(supabaseClient, options = {}) {
  const timeoutMs = options.timeoutMs ?? 1500;
  const logger = options.logger ?? console;

  if (!supabaseClient) {
    return async function getLocalEntries() {
      return DEFAULT_KNOWLEDGE_ENTRIES;
    };
  }

  return async function getLocalEntries() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let query = supabaseClient
        .from("knowledge_entries")
        .select("id,title,content")
        .limit(100);

      if (typeof query.abortSignal === "function") {
        query = query.abortSignal(controller.signal);
      }

      const { data, error } = await query;

      if (error) {
        logger.warn?.(`Supabase knowledge lookup failed, using defaults: ${error.message}`);
        return DEFAULT_KNOWLEDGE_ENTRIES;
      }

      return data?.length ? data : DEFAULT_KNOWLEDGE_ENTRIES;
    } catch (error) {
      logger.warn?.(
        `Supabase knowledge lookup failed, using defaults: ${error?.message ?? "Unknown error"}`,
      );
      return DEFAULT_KNOWLEDGE_ENTRIES;
    } finally {
      clearTimeout(timeout);
    }
  };
}
