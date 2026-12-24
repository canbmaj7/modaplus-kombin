import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { customBot, sendCustom } from "../src/baglanti.js";

let server, url, last;
before(async () => {
  server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    last = { headers: req.headers, body: JSON.parse(body) };
    const { message } = last.body;
    if (message === "hata") return res.writeHead(500).end("bozuk");
    if (message === "akış") { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }); res.write("Mer"); return setTimeout(() => res.end("haba"), 30); }
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(message === "eksik" ? { text: "x" } : { reply: "Tamam" }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/chat`;
});
after(() => server.close());

test("Langflow adresleri ayrılır, hatalı adres açıklanır", () => {
  assert.equal(customBot("https://langflow.example.com/flow/abc"), null);
  assert.equal(customBot(" http://localhost:3000/chat ").url, "http://localhost:3000/chat");
  for (const x of ["", "localhost", "javascript:alert(1)"]) assert.throws(() => customBot(x), /[Aa]dres/);
});
test("mesaj, oturum, kullanıcı ve sayfa bilgisi gider", async () => {
  assert.equal(await sendCustom(customBot(url), "anahtar", "selam", "s1", () => {}, { user_id: "u_1001", page: "ürün", product: "MP1" }), "Tamam");
  assert.deepEqual(last.body, { message: "selam", session_id: "s1", user_id: "u_1001", context: { page: "ürün", product: "MP1" } });
  assert.equal(last.headers.authorization, "Bearer anahtar");
  await sendCustom(customBot(url), "", "selam", "s1", () => {});
  assert.deepEqual([last.headers.authorization, last.body.user_id], [undefined, null]);
});
test("düz metin parça parça gelir", async () => {
  const parts = [];
  assert.equal(await sendCustom(customBot(url), "", "akış", "s1", (t) => parts.push(t)), "Merhaba");
  assert.equal(parts.at(-1), "Merhaba");
});
test("hatalar anlaşılır", async () => {
  await assert.rejects(sendCustom(customBot(url), "", "hata", "s1", () => {}), /HTTP 500.*bozuk/);
  await assert.rejects(sendCustom(customBot(url), "", "eksik", "s1", () => {}), /reply/);
  await assert.rejects(sendCustom(customBot("http://127.0.0.1:1/x"), "", "a", "s1", () => {}), /ulaşılamadı/);
});
