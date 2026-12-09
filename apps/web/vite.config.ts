import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const sourceDirectory = fileURLToPath(new URL("./src", import.meta.url));
const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, repositoryRoot, "");
  const publicSiteOrigin = environment.PUBLIC_SITE_ORIGIN?.trim() || environment.CORS_ORIGIN?.trim() || "";
  if (publicSiteOrigin) {
    let parsedOrigin: URL;
    try { parsedOrigin = new URL(publicSiteOrigin); }
    catch { throw new Error("PUBLIC_SITE_ORIGIN must be a valid absolute HTTP(S) origin."); }
    if ((parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") || parsedOrigin.origin !== publicSiteOrigin) {
      throw new Error("PUBLIC_SITE_ORIGIN must contain only an HTTP(S) origin, without a path.");
    }
  }
  return {
    base: "/",
    envDir: repositoryRoot,
    define: {
      "import.meta.env.PUBLIC_SITE_ORIGIN": JSON.stringify(publicSiteOrigin),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": sourceDirectory,
      },
    },
    server: {
      proxy: {
        "/api": {
          target: "http://127.0.0.1:3001",
          changeOrigin: false,
        },
        "/site": {
          target: "http://127.0.0.1:3001",
          changeOrigin: false,
        },
        "/media": {
          target: "http://127.0.0.1:3001",
          changeOrigin: false,
        },
      },
    },
    build: {
      assetsDir: "assets",
      outDir: "dist/client",
    },
  };
});
