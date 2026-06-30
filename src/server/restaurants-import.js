import { parseSimpleCsv } from "./lieux-decouverte-import.js";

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

export function buildRestaurantRow(row) {
  return {
    id: `restaurant-${slugify(row.nom)}`,
    categorie: compactSpaces(row.categorie),
    nom: compactSpaces(row.nom),
    restaurant_associe: compactSpaces(row.restaurant_associe),
    specialite: compactSpaces(row.specialite),
    infos_pratiques: compactSpaces(row.infos_pratiques),
    telephone: compactSpaces(row.telephone),
    adresse: compactSpaces(row.adresse),
    ville: compactSpaces(row.ville),
  };
}

export function buildRestaurantRowsFromCsv(text) {
  return parseSimpleCsv(text)
    .filter((row) => compactSpaces(row.categorie).toLowerCase() === "restaurant")
    .map(buildRestaurantRow)
    .filter((row) => row.id && row.nom);
}
