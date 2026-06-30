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

function compactSpaces(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function slugify(value) {
  return compactSpaces(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function stripReferenceTags(value) {
  return compactSpaces(value).replace(/\s*\[reference:\d+\]/gi, "");
}

export function parseSimpleCsv(text) {
  const records = parseCsvRecords(text);
  const [header, ...rows] = records;

  if (!header?.length) {
    return [];
  }

  return rows.map((row) =>
    Object.fromEntries(header.map((columnName, index) => [columnName, row[index] ?? ""])),
  );
}

export function buildLieuxDecouverteRow(row) {
  return {
    id: `lieu-${slugify(row.nom)}`,
    categorie: compactSpaces(row.categorie),
    nom: compactSpaces(row.nom),
    description: stripReferenceTags(row.description),
    ville: compactSpaces(row.ville),
    type: compactSpaces(row.type),
  };
}

export function buildLieuxDecouverteRowsFromCsv(text) {
  return parseSimpleCsv(text)
    .map(buildLieuxDecouverteRow)
    .filter((row) => row.id && row.nom);
}
