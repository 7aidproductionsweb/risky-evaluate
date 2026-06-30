import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { readFile } from "node:fs/promises";

import { createApp } from "./create-app.js";
import { loadServerEnv } from "./env.js";
import { createFeedbackRepository } from "./supabase-feedback-repository.js";
import { createKnowledgeService } from "./knowledge-service.js";
import { createKnowledgeEntriesProvider } from "./supabase-knowledge-repository.js";
import { createZoutiKnowledgeEntriesProvider } from "./supabase-zouti-knowledge-repository.js";
import { createWebSearchService } from "./web-search-service.js";
import { createZoutiKnowledgeService } from "./zouti-knowledge-service.js";

const env = loadServerEnv();

const supabaseClient =
  env.supabaseUrl && env.supabaseServiceRoleKey
    ? createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;

const feedbackRepository = createFeedbackRepository(supabaseClient);
const knowledgeEntriesProvider = createKnowledgeEntriesProvider(supabaseClient, {
  timeoutMs: env.searchTimeoutMs,
});
const zoutiKnowledgeEntriesProvider = createZoutiKnowledgeEntriesProvider(supabaseClient, {
  timeoutMs: env.searchTimeoutMs,
});
const webSearchService = createWebSearchService({
  timeoutMs: env.searchTimeoutMs,
  provider: env.searchProvider,
  tavilyApiKey: env.tavilyApiKey,
  braveApiKey: env.braveSearchApiKey,
  serperApiKey: env.serperApiKey,
});
const knowledgeService = createKnowledgeService({
  getLocalEntries: knowledgeEntriesProvider,
  webSearch: (query) => webSearchService.search(query),
});
const zoutiKnowledgeService = createZoutiKnowledgeService({
  getEntries: zoutiKnowledgeEntriesProvider,
});

const apiHandler = createApp({
  publicConfig: env.publicConfig,
  authConfig: {
    serverAuthToken: env.vapiServerSecret,
    allowedOrigin: env.allowedOrigin,
  },
  feedbackRepository,
  knowledgeService,
  zoutiKnowledgeService,
  webSearchService,
});

const distRoot = resolve(process.cwd(), "dist");
const staticMimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".glb": "model/gltf-binary",
};

async function serveStatic(request, response) {
  try {
    const requestedPath = request.url === "/" ? "/index.html" : request.url;
    const filePath = join(distRoot, requestedPath);
    const body = await readFile(filePath);
    const mimeType = staticMimeTypes[extname(filePath)] || "application/octet-stream";
    response.writeHead(200, { "content-type": mimeType });
    response.end(body);
    return true;
  } catch {
    return false;
  }
}

const server = createServer(async (request, response) => {
  if (request.url?.startsWith("/api")) {
    return apiHandler(request, response);
  }

  const served = await serveStatic(request, response);
  if (!served) {
    response.writeHead(404, { "content-type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        error: "Static asset not found. Build the frontend with `npm run build` before serving from Fly.",
      }),
    );
  }
});

server.listen(env.port, "0.0.0.0", () => {
  console.log(`ZOUTI backend listening on http://0.0.0.0:${env.port}`);
});
