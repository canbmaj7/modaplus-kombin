// Kendi chatbot sunucunuza bağlantı. Sözleşme: docs/chatbot.md
const isLangflow = (url) => /\/(?:flow|playground|run|a2a)\/[^/]+/.test(url.pathname);

/** Langflow adresi değilse { mode: "custom", url } döner, Langflow adresiyse null. */
export function customBot(input) {
  let url;
  try { url = new URL(input.trim()); } catch { throw new Error("Geçerli bir adres yazın, örneğin http://localhost:3000/chat"); }
  if (!/^https?:$/.test(url.protocol)) throw new Error("Adres http:// ya da https:// ile başlamalı.");
  return isLangflow(url) ? null : { mode: "custom", url: url.href, name: url.host };
}

/** İstek: { message, session_id, user_id, context }. Cevap: { reply } içeren JSON ya da düz metin (parça parça gelebilir). */
export async function sendCustom(bot, key, message, sessionId, onText, context = {}) {
  const { user_id = null, ...rest } = context;
  let res;
  try {
    res = await fetch(bot.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key && { Authorization: `Bearer ${key}` }) },
      body: JSON.stringify({ message, session_id: sessionId, user_id, context: rest }),
    });
  } catch { throw new Error("Chatbot sunucusuna ulaşılamadı. Sunucu açık mı, CORS izni var mı?"); }
  if (!res.ok) throw new Error(`Chatbot sunucusu HTTP ${res.status} döndü: ${(await res.text()).slice(0, 200)}`);
  if (/json/.test(res.headers.get("content-type") ?? "")) {
    const body = await res.json();
    if (typeof body?.reply !== "string") throw new Error('Cevapta "reply" metni yok. Beklenen: { "reply": "..." }');
    return body.reply;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    onText((text += value));
  }
}
