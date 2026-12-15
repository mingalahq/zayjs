import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { PORTS } from "@zay/config";
import { defineConfig } from "vite";
import { zayAdminPlugins } from "./zay-plugins.vite";

const adminPort = Number(process.env.ADMIN_PORT ?? PORTS.admin);
const serverTarget =  process.env.ZAY_SERVER_URL?.trim().replace(/\/+$/, "");

export default defineConfig({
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
});
