export function createFeedbackRepository(supabaseClient, options = {}) {
  const logger = options.logger ?? console;

  if (!supabaseClient) {
    const records = [];
    return {
      async save(record) {
        const savedRecord = {
          id: crypto.randomUUID(),
          ...record,
          persisted: false,
          storage: "memory",
        };
        records.push(savedRecord);
        logger.warn?.("Feedback stored in volatile memory because Supabase is not configured.");
        return savedRecord;
      },
    };
  }

  const fallbackRecords = [];

  return {
    async save(record) {
      const { data, error } = await supabaseClient
        .from("tester_feedback")
        .insert(record)
        .select("*")
        .single();

      if (error) {
        const fallbackRecord = {
          id: crypto.randomUUID(),
          ...record,
          persisted: false,
          storage: "memory-fallback",
        };
        fallbackRecords.push(fallbackRecord);
        logger.error?.("Supabase feedback insert failed; stored fallback record in memory.", {
          error: error.message,
          fallbackRecord,
        });
        const repositoryError = new Error(`Supabase feedback insert failed: ${error.message}`);
        repositoryError.fallbackRecord = fallbackRecord;
        throw repositoryError;
      }

      return { ...data, persisted: true, storage: "supabase" };
    },
  };
}
