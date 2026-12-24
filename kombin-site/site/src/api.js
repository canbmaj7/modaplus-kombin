// Chatbot bağlantısı (Langflow ya da kendi sunucunuz) ve mağaza API'si. DOM'a dokunmaz.
import { sendCustom } from "./baglanti.js";

export function parseBotUrl(input) {
  const url = new URL(input.trim());
  const m = url.pathname.match(/\/(?:flow|playground|run|a2a)\/([^/]+)/);
  if (!m) throw new Error("URL'de flow bulunamadı (/flow/, /playground/, /run/ veya /a2a/ bekleniyor).");
  return { origin: url.origin, flowId: decodeURIComponent(m[1]) };
}

async function check(res) {
  if (res.ok) return res;
  const body = await res.text();
  let detail = body;
  try { detail = JSON.parse(body).detail ?? body; } catch {}
  throw new Error(`HTTP ${res.status}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

export async function createApiKey(origin, username, password) {
  const login = await check(await fetch(`${origin}/api/v1/login`, {
    method: "POST",
    body: new URLSearchParams({ username, password }),
  }));
  const { access_token } = await login.json();
  const res = await check(await fetch(`${origin}/api/v1/api_key/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "yerel-sohbet-ui" }),
  }));
  return (await res.json()).api_key;
}

// Agent card varsa A2A, 404 ise normal /run kullanılır.
export async function detectMode({ origin, flowId }, key) {
  const res = await fetch(`${origin}/api/v1/a2a/${encodeURIComponent(flowId)}/.well-known/agent-card.json`,
    { headers: { "x-api-key": key } });
  if (res.ok) return { mode: "a2a", name: (await res.json()).name };
  if (res.status !== 404 && res.status !== 422) await check(res);
  const flow = await fetch(`${origin}/api/v1/flows/${encodeURIComponent(flowId)}`, { headers: { "x-api-key": key } });
  if (flow.status === 401 || flow.status === 403) await check(flow);
  return { mode: "run", name: flow.ok ? (await flow.json()).name : flowId };
}

const textOf = (parts) => (parts ?? []).map((p) => p.text ?? "").join("");

async function sendA2A({ origin, flowId }, key, text, sessionId) {
  const res = await check(await fetch(`${origin}/api/v1/a2a/${encodeURIComponent(flowId)}/jsonrpc`, {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: crypto.randomUUID(), method: "message/send",
      params: { message: {
        kind: "message", role: "user", messageId: crypto.randomUUID(), contextId: sessionId,
        parts: [{ kind: "text", text }],
      } },
    }),
  }));
  const { result, error } = await res.json();
  if (error) throw new Error(error.message);
  const answer = (result.artifacts ?? []).map((a) => textOf(a.parts)).join("\n")
    || textOf(result.status?.message?.parts) || textOf(result.parts);
  if (result.status?.state === "failed") throw new Error(answer || "Agent çalışırken hata verdi.");
  return answer;
}

async function sendRun({ origin, flowId }, key, text, sessionId, onText) {
  return readStream(await check(await fetch(`${origin}/api/v1/run/${encodeURIComponent(flowId)}?stream=true`, {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ input_value: text, input_type: "chat", output_type: "chat", session_id: sessionId }),
  })), onText);
}

async function readStream(res, onText) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "", answer = "", final = "";

  const handle = (line) => {
    if (!line.trim()) return;
    const { event, data } = JSON.parse(line);
    if (event === "token") onText((answer += data.chunk ?? ""));
    if (event === "error") throw new Error(data.error || data.text || JSON.stringify(data));
    // Flow'da birden fazla Chat Output olabilir (asistan cevabı, kural cevabı); çalışanın metnini al.
    if (event === "end") {
      final = (data.result?.outputs ?? []).flatMap((o) => o.outputs ?? [])
        .map((o) => o?.results?.message?.text).find(Boolean) ?? "";
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (buffer + value).split("\n");
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer);
  return final || answer;
}

// Mağazanın kendi API'si.
export async function shopApi(path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("Sunucuya ulaşılamadı, bağlantınızı kontrol edip yeniden deneyin."); }
  if (res.ok) return res;
  throw new Error((await res.json().catch(() => null))?.error ?? "Sunucu şu an yanıt vermiyor, biraz sonra yeniden deneyin.");
}

export async function send(bot, key, text, sessionId, onText, context) {
  if (bot.mode === "custom") return sendCustom(bot, key, text, sessionId, onText, context);
  return bot.mode === "a2a" ? sendA2A(bot, key, text, sessionId) : sendRun(bot, key, text, sessionId, onText);
}
