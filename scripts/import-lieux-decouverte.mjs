import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

import { normalizeSupabaseUrl } from "../src/server/env.js";
import { buildLieuxDecouverteRowsFromCsv } from "../src/server/lieux-decouverte-import.js";

function parseArgs(argv) {
  const options = {
    mode: "preview",
    input: "",
    output: "",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--input" && next) {
      options.input = next;
      index += 1;
      continue;
    }

    if (arg === "--mode" && next) {
      options.mode = next;
      index += 1;
      continue;
    }

    if (arg === "--output" && next) {
      options.output = next;
      index += 1;
    }
  }

  if (!options.input) {
    throw new Error("Missing required --input path.");
  }

  return options;
}

async function upsertRows(rows) {
  dotenv.config({ path: ".env.local" });

  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || "");
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing in .env.local.");
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.from("lieux_decouverte_guyane").upsert(rows, {
    onConflict: "id",
  });

  if (error) {
    throw new Error(`Supabase upsert failed: ${error.message}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const inputPath = resolve(options.input);
  const csv = await readFile(inputPath, "utf8");
  const rows = buildLieuxDecouverteRowsFromCsv(csv);

  if (options.output) {
    await writeFile(resolve(options.output), `${JSON.stringify(rows, null, 2)}\n`, "utf8");
  }

  if (options.mode === "upsert") {
    await upsertRows(rows);
    console.log(`Upserted ${rows.length} lieux_decouverte_guyane rows into Supabase.`);
    return;
  }

  console.log(JSON.stringify(rows.slice(0, 5), null, 2));
  console.log(`Prepared ${rows.length} lieux_decouverte_guyane rows.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
