import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendBaseUrl = env.VITE_BACKEND_BASE_URL || "http://127.0.0.1:8787";

  return {
    base: mode === "production" ? "/risky-evaluate/" : "/",
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: {
        "/api": backendBaseUrl,
      },
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
    },
  };
});
