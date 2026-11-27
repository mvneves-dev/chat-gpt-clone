const $ = (s) => document.querySelector(s);
const chatEl = $("#chat");
const form = $("#form");
const input = $("#input");
const sendBtn = $("#send");
const historyEl = $("#history");
const sidebar = $("#sidebar");

const STORAGE_KEY = "chat-clone-v1";
const SUGGESTIONS = [
  "Explique o que é uma API de forma simples",
  "Crie um plano de estudos para JavaScript",
  "Escreva uma função que inverte uma string",
  "Me dê ideias de projetos para portfólio",
];

let state = loadState();
let controller = null;
let busy = false;

/* ---------- Estado ---------- */
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && Array.isArray(s.chats)) return s;
  } catch {}
  return { chats: [], current: null };
}
function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function currentChat() {
  return state.chats.find((c) => c.id === state.current) || null;
}

/* ---------- Conversas ---------- */
function newChat() {
  if (busy) return;
  const cur = currentChat();
  if (cur && cur.messages.length === 0) { input.focus(); return; }
  const chat = { id: uid(), title: "Nova conversa", messages: [] };
  state.chats.unshift(chat);
  state.current = chat.id;
  saveState();
  render();
  input.focus();
}
function openChat(id) {
  if (busy) return;
  state.current = id;
  saveState();
  render();
  sidebar.classList.remove("open");
}
function deleteChat(id) {
  if (busy) return;
  state.chats = state.chats.filter((c) => c.id !== id);
  if (state.current === id) state.current = state.chats[0] ? state.chats[0].id : null;
  saveState();
  render();
}

/* ---------- Render ---------- */
function render() {
  renderHistory();
  renderChat();
}
function renderHistory() {
  historyEl.innerHTML = "";
  state.chats.forEach((c) => {
    const item = document.createElement("div");
    item.className = "item" + (c.id === state.current ? " active" : "");
    const title = document.createElement("span");
    title.textContent = c.title;
    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "✕";
    del.title = "Apagar conversa";
    del.onclick = (e) => { e.stopPropagation(); deleteChat(c.id); };
    item.onclick = () => openChat(c.id);
    item.append(title, del);
    historyEl.append(item);
  });
}
function renderChat() {
  chatEl.innerHTML = "";
  const chat = currentChat();
  if (!chat || chat.messages.length === 0) {
    const box = document.createElement("div");
    box.className = "empty";
    box.innerHTML = "<h1>Como posso ajudar?</h1>";
    const chips = document.createElement("div");
    chips.className = "chips";
    SUGGESTIONS.forEach((s) => {
      const b = document.createElement("button");
      b.className = "chip";
      b.type = "button";
      b.textContent = s;
      b.onclick = () => send(s);
      chips.append(b);
    });
    box.append(chips);
    chatEl.append(box);
    return;
  }
  chat.messages.forEach((m) => addMessage(m.role, m.content));
  scrollDown();
}

function addMessage(role, text) {
  const empty = chatEl.querySelector(".empty");
  if (empty) empty.remove();
  const el = document.createElement("div");
  el.className = "msg " + role;
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = "AI";
  const content = document.createElement("div");
  content.className = "content";
  if (role === "assistant") paint(content, text);
  else content.textContent = text;
  el.append(avatar, content);
  chatEl.append(el);
  return { el, content };
}

function paint(el, text) {
  if (window.marked && window.DOMPurify) {
    el.innerHTML = DOMPurify.sanitize(marked.parse(text, { breaks: true }));
    el.querySelectorAll("pre").forEach((pre) => {
      const btn = document.createElement("button");
      btn.className = "copy";
      btn.type = "button";
      btn.textContent = "Copiar";
      btn.onclick = () => {
        const code = pre.querySelector("code");
        navigator.clipboard.writeText(code ? code.innerText : pre.innerText).then(() => {
          btn.textContent = "Copiado";
          setTimeout(() => (btn.textContent = "Copiar"), 1500);
        });
      };
      pre.append(btn);
    });
  } else {
    el.style.whiteSpace = "pre-wrap";
    el.textContent = text;
  }
}

function scrollDown() {
  chatEl.scrollTop = chatEl.scrollHeight;
}
function setBusy(value) {
  busy = value;
  sendBtn.classList.toggle("stop", value);
  sendBtn.textContent = value ? "■" : "↑";
  sendBtn.disabled = !value && input.value.trim() === "";
}

/* ---------- Envio ---------- */
async function send(text) {
  text = (text || "").trim();
  if (!text || busy) return;

  let chat = currentChat();
  if (!chat) { newChat(); chat = currentChat(); }

  chat.messages.push({ role: "user", content: text });
  if (chat.messages.length === 1) chat.title = text.slice(0, 40);
  saveState();
  renderHistory();

  input.value = "";
  resizeInput();
  addMessage("user", text);
  const bot = addMessage("assistant", "");
  bot.content.innerHTML = '<span class="cursor"></span>';
  scrollDown();

  setBusy(true);
  controller = new AbortController();
  let reply = "";
  let failed = false;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chat.messages }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let msg = "Erro " + res.status;
      try { msg = (await res.json()).error || msg; } catch {}
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const json = JSON.parse(data);
          const delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content;
          if (delta) {
            reply += delta;
            paint(bot.content, reply);
            scrollDown();
          }
        } catch {}
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      failed = true;
      bot.el.classList.add("error");
      bot.content.textContent = "Erro: " + err.message;
    }
  } finally {
    controller = null;
    if (reply) {
      chat.messages.push({ role: "assistant", content: reply });
    } else if (failed) {
      // remove a pergunta que falhou para poder tentar de novo
      chat.messages.pop();
      input.value = text;
      resizeInput();
    } else {
      bot.el.remove(); // parou antes de chegar qualquer resposta
      chat.messages.pop();
      input.value = text;
      resizeInput();
    }
    saveState();
    setBusy(false);
    input.focus();
  }
}

/* ---------- Eventos ---------- */
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy) { if (controller) controller.abort(); return; }
  send(input.value);
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!busy) send(input.value);
  }
});
input.addEventListener("input", () => {
  resizeInput();
  if (!busy) sendBtn.disabled = input.value.trim() === "";
});
function resizeInput() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 200) + "px";
}

$("#new-chat").onclick = newChat;
$("#clear-all").onclick = () => {
  if (busy) return;
  if (!state.chats.length) return;
  if (confirm("Apagar todas as conversas?")) {
    state = { chats: [], current: null };
    saveState();
    render();
  }
};
$("#menu").onclick = () => sidebar.classList.toggle("open");
chatEl.addEventListener("click", () => sidebar.classList.remove("open"));

/* ---------- Início ---------- */
if (!currentChat() && state.chats.length) state.current = state.chats[0].id;
render();
setBusy(false);
input.focus();
