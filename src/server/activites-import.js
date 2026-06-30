import { parseSimpleCsv, stripReferenceTags } from "./lieux-decouverte-import.js";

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

export function buildActiviteRow(row) {
  return {
    id: `activite-${slugify(row.Nom)}`,
    categorie: compactSpaces(row["Catégorie"]),
    nom: compactSpaces(row.Nom),
    description: stripReferenceTags(row.Description),
    ville: compactSpaces(row.Ville),
    type: compactSpaces(row.Type),
  };
}

export function buildActiviteRowsFromCsv(text) {
  return parseSimpleCsv(text)
    .map(buildActiviteRow)
    .filter((row) => row.id && row.nom);
}
