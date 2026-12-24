import { defineConfig } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

// `npm run dev` sırasında API aynı adreste çalışır; siparişler yalnızca bellekte tutulur.
const api = {
  name: "modaplus-api",
  async configureServer(server) {
    const { createApi } = await import("../api/app.mjs");
    const products = JSON.parse(readFileSync(resolve(import.meta.dirname, "public/products.json")));
    const handler = createApi({ products });
    server.middlewares.use((req, res, next) => (req.url.startsWith("/api/") ? handler(req, res) : next()));
  },
};

export default defineConfig({
  plugins: [api],
  server: { watch: { ignored: ["**/public/urunler/**"] } },
  build: {
    target: "es2022",
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, "index.html"), admin: resolve(import.meta.dirname, "admin.html") },
    },
  },
});
