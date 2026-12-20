import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { buildOriginUrl, PORTS } from "@zay/config";
import { defineConfig, loadEnv } from "vite";
import { zayAdminPlugins } from "./zay-plugins.vite";

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, "../.."), "");
  const appEnv = loadEnv(mode, __dirname, "");

  const rawPort = process.env.ADMIN_PORT ?? appEnv.ADMIN_PORT ?? rootEnv.ADMIN_PORT;
  const adminPort = Number(rawPort ?? PORTS.admin);

  const defaultServerUrl = buildOriginUrl(PORTS.server);
  const rawServerUrl =
    process.env.ZAY_SERVER_URL ??
    appEnv.ZAY_SERVER_URL ??
    rootEnv.ZAY_SERVER_URL ??
    defaultServerUrl;
  const serverTarget = rawServerUrl.trim().replace(/\/+$/, "") || defaultServerUrl;

  return {
    envPrefix: ["VITE_"],
    plugins: [react(), tailwindcss(), zayAdminPlugins()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      host: true,
      port: Number.isInteger(adminPort) && adminPort > 0 ? adminPort : PORTS.admin,
      proxy: {
        "/api/zay": {
          target: serverTarget,
          changeOrigin: true,
          rewrite: (reqPath) => reqPath.replace(/^\/api\/zay/, ""),
        },
      },
    },
  };
});
