import dotenv from "dotenv";

dotenv.config({ path: ".env.local", override: false });
dotenv.config({ path: ".env", override: false });

export function normalizeSupabaseUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  return raw.replace(/\/rest\/v1\/?$/i, "");
}

export function loadServerEnv() {
  return {
    port: Number(process.env.BACKEND_PORT || 8787),
    vapiPrivateKey: process.env.VAPI_PRIVATE_KEY || "",
    vapiServerSecret: process.env.VAPI_SERVER_SECRET || "",
    supabaseUrl: normalizeSupabaseUrl(process.env.SUPABASE_URL || ""),
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
    searchTimeoutMs: Number(process.env.SEARCH_TIMEOUT_MS || 4500),
    searchProvider: process.env.SEARCH_PROVIDER || "auto",
    tavilyApiKey: process.env.TAVILY_API_KEY || "",
    braveSearchApiKey: process.env.BRAVE_SEARCH_API_KEY || "",
    serperApiKey: process.env.SERPER_API_KEY || "",
    allowedOrigin: process.env.ALLOWED_ORIGIN || "",
    publicConfig: {
      vapiPublicKey: process.env.VITE_VAPI_PUBLIC_KEY || "",
      vapiAssistantId: process.env.VITE_VAPI_ASSISTANT_ID || "",
      backendBaseUrl: process.env.VITE_BACKEND_BASE_URL || "",
    },
  };
}
