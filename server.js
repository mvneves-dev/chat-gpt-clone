require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/chat", async (req, res) => {
  const apiKey = (process.env.OPENAI_API_KEY || "").trim();

  if (!apiKey || apiKey === "cole_sua_chave_aqui") {
    return res
      .status(500)
      .json({ error: "Chave da API não configurada. Abra o arquivo .env e cole sua OPENAI_API_KEY." });
  }

  const { messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Mensagens inválidas." });
  }

  const controller = new AbortController();
  res.on("close", () => controller.abort());

  try {
    const apiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        stream: true,
        messages: [
          {
            role: "system",
            content: "Você é um assistente útil. Responda no mesmo idioma do usuário, de forma clara e direta. Use Markdown quando ajudar.",
          },
          ...messages,
        ],
      }),
      signal: controller.signal,
    });

    if (!apiRes.ok) {
      const raw = await apiRes.text();
      let msg = raw;
      try {
        msg = JSON.parse(raw).error.message;
      } catch {}
      return res.status(apiRes.status).json({ error: msg || "Erro na API." });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    for await (const chunk of apiRes.body) {
      res.write(chunk);
    }
    res.end();
  } catch (err) {
    if (err.name === "AbortError") return;
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || "Erro interno." });
    } else {
      res.end();
    }
  }
});

app.listen(PORT, () => {
  console.log(`Rodando em http://localhost:${PORT}`);
});
