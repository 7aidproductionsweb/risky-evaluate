export async function loadRuntimeConfig() {
  const envConfig = {
    vapiPublicKey: import.meta.env.VITE_VAPI_PUBLIC_KEY || "",
    vapiAssistantId: import.meta.env.VITE_VAPI_ASSISTANT_ID || "",
    backendBaseUrl: import.meta.env.VITE_BACKEND_BASE_URL || "",
  };

  if (envConfig.vapiPublicKey && envConfig.vapiAssistantId) {
    return envConfig;
  }

  const response = await fetch("/api/config");
  if (!response.ok) {
    throw new Error("Impossible de charger la configuration publique.");
  }

  const payload = await response.json();
  return {
    vapiPublicKey: payload.vapiPublicKey || envConfig.vapiPublicKey,
    vapiAssistantId: payload.vapiAssistantId || envConfig.vapiAssistantId,
    backendBaseUrl: payload.backendBaseUrl || envConfig.backendBaseUrl,
  };
}
