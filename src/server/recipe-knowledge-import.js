function parseCsvRecords(text) {
  const records = [];
  let currentField = "";
  let currentRecord = [];
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        currentField += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      currentRecord.push(currentField);
      currentField = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") {
        index += 1;
      }
      currentRecord.push(currentField);
      if (currentRecord.some((field) => field !== "")) {
        records.push(currentRecord);
      }
      currentField = "";
      currentRecord = [];
      continue;
    }

    currentField += char;
  }

  if (currentField !== "" || currentRecord.length > 0) {
    currentRecord.push(currentField);
    if (currentRecord.some((field) => field !== "")) {
      records.push(currentRecord);
    }
  }

  return records;
}

function slugify(value) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function compactSpaces(value) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function parseRecipeCsv(text) {
  const records = parseCsvRecords(text);
  const [header, ...rows] = records;

  if (!header?.length) {
    return [];
  }

  return rows.map((row) =>
    Object.fromEntries(header.map((columnName, index) => [columnName, row[index] ?? ""])),
  );
}

export function buildKnowledgeEntryFromRecipeRow(row) {
  const recipeId = compactSpaces(row.ID);
  const section = compactSpaces(row.Section);
  const category = compactSpaces(row["Catégorie"]);
  const title = compactSpaces(row["Nom de la recette"]);
  const description = compactSpaces(row["Description courte"]);
  const ingredients = compactSpaces(row["5 ingrédients clés"])
    .split(";")
    .map((item) => compactSpaces(item))
    .filter(Boolean)
    .join(", ");
  const source = compactSpaces(row["Source / repère public"]);

  const contentParts = [
    category ? `Catégorie : ${category}.` : "",
    section ? `Section : ${section}.` : "",
    description,
    ingredients ? `Ingrédients clés : ${ingredients}.` : "",
    source ? `Source : ${source}` : "",
  ].filter(Boolean);

  return {
    id: `recipe-${recipeId}-${slugify(title)}`,
    title,
    content: contentParts.join(" "),
  };
}

export function buildKnowledgeEntriesFromRecipeCsv(text) {
  return parseRecipeCsv(text)
    .map(buildKnowledgeEntryFromRecipeRow)
    .filter((entry) => entry.id && entry.title && entry.content);
}
