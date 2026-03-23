import express from "express";
import cors from "cors";

const app = express();
const PORT = Number(process.env.PORT) || 3001;

const DEEPSEEK_API_BASE = (
  process.env.DEEPSEEK_API_BASE || "https://api.deepseek.com"
).replace(/\/$/, "");
const DEEPSEEK_CHAT_PATH =
  process.env.DEEPSEEK_CHAT_PATH || "/chat/completions";
const DEEPSEEK_CHAT_URL = `${DEEPSEEK_API_BASE}${DEEPSEEK_CHAT_PATH}`;

const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

const SYSTEM_PROMPT =
  "Eres un asistente útil, claro y breve. Si el usuario indica que no tiene más preguntas o que desea terminar la conversación, respóndele de forma cordial y invítalo a cerrar el chat cuando lo desee.";

/** Orígenes permitidos (CORS). Varias URLs separadas por coma. Si no se define, se permite cualquier origen (útil en desarrollo). */
function corsOriginOption() {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw) return true;
  const list = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return true;
  return (origin, cb) => {
    if (!origin) return cb(null, true);
    if (list.includes(origin)) return cb(null, true);
    cb(null, false);
  };
}

app.use(cors({ origin: corsOriginOption() }));
app.use(express.json({ limit: "512kb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

function toChatMessages(history) {
  if (!Array.isArray(history)) return [];
  const mapped = history
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "model") &&
        typeof m.text === "string" &&
        m.text.trim().length > 0
    )
    .map((m) => ({
      role: m.role === "model" ? "assistant" : "user",
      content: m.text,
    }));
  return [{ role: "system", content: SYSTEM_PROMPT }, ...mapped];
}

function extractAssistantText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string" && content.trim()) return content;
  return null;
}

function deepseekErrorMessage(data, status) {
  const err = data?.error;
  if (typeof err?.message === "string") return err.message;
  if (typeof err === "string") return err;
  return `Error del servicio de DeepSeek (${status}). Compruebe la clave y el modelo.`;
}

app.post("/api/chat", async (req, res) => {
  const apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
  const history = req.body?.history;

  if (!apiKey) {
    return res.status(400).json({ error: "Falta la clave de API." });
  }

  const messages = toChatMessages(history);
  if (messages.length <= 1) {
    return res.status(400).json({ error: "El historial de mensajes no es válido." });
  }

  const body = {
    model: DEEPSEEK_MODEL,
    messages,
    temperature: 0.7,
    max_tokens: 2048,
    stream: false,
  };

  try {
    const r = await fetch(DEEPSEEK_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    const data = await r.json().catch(() => ({}));

    if (!r.ok) {
      return res.status(r.status >= 400 && r.status < 600 ? r.status : 502).json({
        error: deepseekErrorMessage(data, r.status),
      });
    }

    const text = extractAssistantText(data);
    if (!text) {
      return res.status(502).json({
        error: "No se pudo leer la respuesta del modelo.",
      });
    }

    return res.json({ text });
  } catch {
    return res.status(502).json({
      error: "No se pudo contactar con el servicio de DeepSeek.",
    });
  }
});

app.listen(PORT, () => {
  console.log(`API backend en http://localhost:${PORT}`);
});
