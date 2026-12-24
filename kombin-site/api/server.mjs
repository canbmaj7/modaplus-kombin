import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createApi } from "./app.mjs";

const at = (p) => new URL(p, import.meta.url);
const { PORT = 8080, DB_PATH = ":memory:" } = process.env;
const products = JSON.parse(readFileSync(existsSync(at("../site/products.json")) ? at("../site/products.json") : at("../site/public/products.json")));
const version = existsSync(at("../surum.txt")) ? readFileSync(at("../surum.txt"), "utf8").trim() : "yerel";

createServer(createApi({ products, dbPath: DB_PATH, version }))
  .listen(PORT, "127.0.0.1", () => console.log(`modaplus API ${version} :${PORT}`));
