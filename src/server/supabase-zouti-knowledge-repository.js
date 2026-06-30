function compactSpaces(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function entryFromRow(sourceTable, row) {
  const title = compactSpaces(row.nom || row.title || "");

  if (sourceTable === "restaurants_guyane") {
    return {
      id: row.id,
      sourceTable,
      title,
      content: [
        `Catégorie : ${row.categorie}.`,
        row.specialite ? `Spécialité : ${row.specialite}.` : "",
        row.infos_pratiques,
        row.ville ? `Ville : ${row.ville}.` : "",
        row.adresse ? `Adresse : ${row.adresse}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      metadata: { ville: row.ville, categorie: row.categorie, type: "restaurant" },
    };
  }

  if (sourceTable === "hebergements_guyane") {
    return {
      id: row.id,
      sourceTable,
      title,
      content: [
        `Catégorie : ${row.categorie}.`,
        row.specialite ? `Restauration : ${row.specialite}.` : "",
        row.infos_pratiques,
        row.ville ? `Ville : ${row.ville}.` : "",
        row.adresse ? `Adresse : ${row.adresse}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      metadata: { ville: row.ville, categorie: row.categorie, type: "hebergement" },
    };
  }

  return {
    id: row.id,
    sourceTable,
    title,
    content: [
      `Catégorie : ${row.categorie}.`,
      row.description,
      row.ville ? `Ville : ${row.ville}.` : "",
      row.type ? `Type : ${row.type}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
    metadata: { ville: row.ville, categorie: row.categorie, type: row.type ?? "" },
  };
}

export function createZoutiKnowledgeEntriesProvider(supabaseClient, options = {}) {
  const timeoutMs = options.timeoutMs ?? 1500;
  const logger = options.logger ?? console;
  const tables = [
    "lieux_decouverte_guyane",
    "restaurants_guyane",
    "hebergements_guyane",
    "activites_guyane",
  ];

  if (!supabaseClient) {
    return async function getEntries() {
      return [];
    };
  }

  return async function getEntries() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const tableQueries = tables.map(async (tableName) => {
        let query = supabaseClient.from(tableName).select("*").limit(200);

        if (typeof query.abortSignal === "function") {
          query = query.abortSignal(controller.signal);
        }

        const { data, error } = await query;
        if (error) {
          throw new Error(`${tableName}: ${error.message}`);
        }

        return (data ?? []).map((row) => entryFromRow(tableName, row));
      });

      const tableResults = await Promise.all(tableQueries);
      return tableResults.flat();
    } catch (error) {
      logger.warn?.(`Supabase ZOUTI knowledge lookup failed: ${error?.message ?? "Unknown error"}`);
      return [];
    } finally {
      clearTimeout(timeout);
    }
  };
}
