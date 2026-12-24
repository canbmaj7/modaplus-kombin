// Repoya girecek dosyaların tam ve anahtarsız olduğunu denetler.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1e8 }).split("\0").filter(Boolean);
test("her ürünün görseli var", () => {
  const products = JSON.parse(readFileSync(new URL("site/public/products.json", root)));
  assert.ok(products.length >= 20_000);
  const have = new Set(readdirSync(new URL("site/public/urunler/", root)));
  assert.deepEqual(products.filter((p) => !have.has(p.image.split("/").pop())).map((p) => p.code), []);
});
test("21 system rule yerinde", () => assert.equal(readdirSync(new URL("site/insider/system-rules/", root)).length, 21));
test("anahtar ve .env repoda değil", () => {
  assert.ok(!files.some((f) => /(^|\/)\.env$/.test(f)));
  for (const f of files.filter((f) => /\.(m?js|json|md|html|css|example)$/.test(f) && existsSync(new URL(f, root)) && !f.endsWith("package-lock.json")))
    assert.doesNotMatch(readFileSync(new URL(f, root), "utf8"), /\b(sk-[\w-]{20,}|xai-\w{20,}|AKIA\w{16})/, f);
});
