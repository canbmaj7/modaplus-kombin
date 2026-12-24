import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createApi, parseKeys } from "./src/api.mjs";
import { loadData } from "./src/veri.mjs";

const { PORT = 8080, HOST = "127.0.0.1", TEAM_KEYS = "", DATA_DIR } = process.env;
const data = loadData(DATA_DIR ? pathToFileURL(`${resolve(DATA_DIR)}/`) : new URL("../data/", import.meta.url));
const keys = parseKeys(TEAM_KEYS);

const server = createServer(createApi({ ...data, keys, log: keys.size ? console.log : null }));
server.on("error", (err) => {
  console.error(err.code === "EADDRINUSE" ? `${PORT} portu dolu. Başka bir portla açın: PORT=8090 npm start` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`modaplus API hazır: http://localhost:${PORT}/api/v1  (${data.products.length} ürün, ${data.users.length} kullanıcı, ${data.eventCount} event)`));
