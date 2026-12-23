"use strict";
/* Chega Mais — comunidades por tema pra fazer novas amizades.
   Site estático multipágina: index / comunidades / comunidade?id= / entrar / perfil / regras.
   Dois modos:
   - Demo: sem config do Supabase, usa dados de exemplo + localStorage (compartilhado entre páginas).
   - Real: com SUPABASE_URL/ANON_KEY em config.js, usa Supabase Auth + Postgres + Realtime.
   Este arquivo é page-aware: só liga elementos que existem na página atual. */

const cfg = window.CHEGA_MAIS_CONFIG || {};
const DEMO = !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
const sb = DEMO ? null : window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
const PAGE = document.body?.dataset.page || "inicio";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function on(id, event, fn) { const el = $(id); if (el) el.addEventListener(event, fn); }
function setStatus(id, text) { const el = $(id); if (el) el.textContent = text; }
function currentPath() { return location.pathname.split("/").pop() + location.search; }
function safeNext(raw) {
  // Só aceita páginas internas relativas (nada de URL externa / open redirect).
  return raw && /^[a-z-]+\.html(\?[a-zA-Z0-9=&_%-]*)?$/.test(raw) && !raw.startsWith("entrar.html") ? raw : null;
}
function nextParam() { return safeNext(new URLSearchParams(location.search).get("next")); }
function goWithFlash(url, message) {
  try { sessionStorage.setItem("chegaMaisFlash", message); } catch {}
  location.href = url;
}
function showFlash() {
  let msg = null;
  try { msg = sessionStorage.getItem("chegaMaisFlash"); sessionStorage.removeItem("chegaMaisFlash"); } catch {}
  if (msg) toast(msg);
}

/* ---------- Dados da demo ---------- */
const DEMO_COMMUNITIES = [
  { id: "games", icon: "🎮", name: "Games", description: "Jogos novos, clássicos, coop de fim de semana e aquela fase que ninguém passa sozinho." },
  { id: "musica", icon: "🎵", name: "Música", description: "Playlists, shows, instrumentos e descobertas musicais pra trocar com a galera." },
  { id: "livros", icon: "📚", name: "Livros", description: "Clube de leitura informal: indicações, resenhas sem spoiler e metas de leitura." },
  { id: "filmes-series", icon: "🍿", name: "Filmes e Séries", description: "O que assistir hoje? Comenta episódios, finais e teorias (com aviso de spoiler!)." },
  { id: "esportes", icon: "⚽", name: "Esportes", description: "Futebol, corrida, academia e qualquer esporte pra acompanhar ou praticar junto." },
  { id: "tecnologia", icon: "💻", name: "Tecnologia", description: "Apps, gadgets, programação e curiosidades tech, do básico ao nerd orgulhoso." }
];
const DEMO_MESSAGES = {
  games: [
    { id: "m1", author_id: "demo-lu", author: "Lu", body: "Alguém topa um coop leve no fim de semana? Sem compromisso de ser pro player 😄", created_at: Date.now() - 36e5 },
    { id: "m2", author_id: "demo-rafa", author: "Rafa", body: "Eu topo! Também aceito indicações de jogo curtinho pra zerar em uma tarde.", created_at: Date.now() - 18e5 },
    { id: "m8", author_id: "demo-lu", author: "Lu", body: "Fechado então! Sábado de tarde tá bom pra você?", created_at: Date.now() - 17e5, reply: { id: "m2", author: "Rafa", excerpt: "Eu topo! Também aceito indicações de jogo curtinho pra zerar em uma tarde." } }
  ],
  musica: [{ id: "m3", author_id: "demo-bia", author: "Bia", body: "Qual música vocês colocam pra animar a segunda-feira?", created_at: Date.now() - 72e5 }],
  livros: [{ id: "m4", author_id: "demo-caio", author: "Caio", body: "Terminei um livro ontem e preciso comentar o final com alguém (sem spoiler aqui!).", created_at: Date.now() - 54e5 }],
  "filmes-series": [{ id: "m5", author_id: "demo-lu", author: "Lu", body: "Indicação de série curta pra maratonar no domingo?", created_at: Date.now() - 9e5 }],
  esportes: [{ id: "m6", author_id: "demo-rafa", author: "Rafa", body: "Comecei a correr de manhã, alguém mais nessa vida?", created_at: Date.now() - 27e5 }],
  tecnologia: [{ id: "m7", author_id: "demo-bia", author: "Bia", body: "Qual app vocês descobriram recentemente e virou indispensável?", created_at: Date.now() - 45e5 }]
};
const DEMO_REPLIES = [
  "Boa! Conta mais 👀",
  "Também curto isso! Alguém mais?",
  "Aí sim 😄 Bem-vindo(a) à conversa!",
  "Isso rende assunto. O que vocês acham?"
];

function loadDemo() {
  try { return JSON.parse(localStorage.getItem("chegaMaisDemo")) || null; } catch { return null; }
}
function saveDemo() { localStorage.setItem("chegaMaisDemo", JSON.stringify(demo)); }
let demo = loadDemo() || {
  user: null, profile: null, joined: [], messages: structuredClone(DEMO_MESSAGES), reports: [], blocks: []
};

/* ---------- Estado ---------- */
let currentUser = null;      // {id, email}
let currentProfile = null;   // {display_name, bio, interests[], city}
let communities = [];
let joinedIds = new Set();
let blockedIds = new Set();
let openCommunity = null;
let realtimeChannel = null;
let reportTarget = null;     // {messageId, authorId}
let communityStats = {};     // id -> {members, messages} (quando dá pra saber)
let communityFilter = "";
let replyToMsg = null;       // {id, author, excerpt} sendo respondida no composer
let pendingNewCount = 0;     // mensagens novas abaixo da dobra (pill)
let renderedMsgCount = 0;
let messageSearchQuery = ""; // busca dentro da conversa (só no navegador)
let lastRawMessages = [];    // últimas mensagens carregadas, pra filtrar sem refetch
let searchRerender = false;  // re-render veio da busca: sem pill nem pulo de leitura
let forceScrollBottom = false;
let replyColumn = null;      // null=desconhecido, true/false conforme o banco responde

const ICEBREAKERS = {
  games: ["Oi! O que vocês estão jogando essa semana? 🎮", "Alguém indica um jogo curtinho pra zerar no fim de semana?", "Qual jogo marcou vocês e por quê?"],
  musica: ["Oi! Qual música não sai da cabeça de vocês ultimamente? 🎵", "Me indiquem um álbum pra ouvir hoje?", "Vocês tocam algum instrumento ou só curtem ouvir?"],
  livros: ["Oi! O que vocês estão lendo no momento? 📚", "Qual livro vocês recomendam pra quem quer voltar a ler?", "Alguém topa comentar um final de livro (sem spoiler)?"],
  "filmes-series": ["Oi! O que vocês assistiram de bom ultimamente? 🍿", "Indicação de série curta pra maratonar no domingo?", "Qual filme vocês reassistem sempre?"],
  esportes: ["Oi! Como vocês estão se mexendo essa semana? ⚽", "Alguém mais começando a correr/caminhar?", "Qual esporte vocês acompanham de perto?"],
  tecnologia: ["Oi! Qual app virou indispensável pra vocês? 💻", "Alguém testando alguma novidade tech?", "Qual gadget vocês queriam ter?"]
};
const ICEBREAKERS_GENERIC = ["Oi, cheguei agora! 👋 Sobre o que vocês têm conversado?", "Oi! Sou novo(a) por aqui, por onde começo?"];

/* ---------- Tema (claro/escuro) ---------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const btn = $("themeToggle");
  if (btn) { btn.textContent = theme === "dark" ? "☀️" : "🌙"; btn.setAttribute("aria-pressed", String(theme === "dark")); }
  try { localStorage.setItem("chegaMaisTheme", theme); } catch {}
}
function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem("chegaMaisTheme"); } catch {}
  applyTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
}

/* ---------- Cabeçalho / rodapé compartilhados ---------- */
function renderChrome() {
  const links = [
    { page: "inicio", href: "index.html", label: "Início" },
    { page: "comunidades", href: "comunidades.html", label: "Comunidades" },
    { page: "regras", href: "regras.html", label: "Regras" }
  ];
  if (currentUser) links.push({ page: "perfil", href: "perfil.html", label: "Perfil" });
  const isActive = (l) => PAGE === l.page || (PAGE === "comunidade" && l.page === "comunidades");
  const nav = links.map((l) =>
    `<a class="nav-link${isActive(l) ? " active" : ""}" href="${l.href}"${isActive(l) ? ' aria-current="page"' : ""}>${l.label}</a>`
  ).join("");
  const bottomItems = [
    { page: "inicio", href: "index.html", icon: "🏠", label: "Início" },
    { page: "comunidades", href: "comunidades.html", icon: "🧭", label: "Comunidades" },
    currentUser
      ? { page: "perfil", href: "perfil.html", icon: "👤", label: "Perfil" }
      : { page: "entrar", href: "entrar.html", icon: "👋", label: "Entrar" },
    { page: "regras", href: "regras.html", icon: "💛", label: "Regras" }
  ];
  const bottomNav = `<nav class="bottom-nav" aria-label="Navegação rápida">${bottomItems.map((l) =>
    `<a href="${l.href}"${isActive(l) || PAGE === l.page ? ' class="active" aria-current="page"' : ""}><span class="bn-icon" aria-hidden="true">${l.icon}</span>${l.label}</a>`
  ).join("")}</nav>`;
  const header = $("siteHeader");
  if (header) header.innerHTML = `
    <header class="topbar">
      <a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true">👋</span><span class="brand-name">Chega Mais</span></a>
      <nav aria-label="Navegação principal">
        ${nav}
        <button id="themeToggle" class="icon-btn" type="button" aria-label="Alternar modo escuro" aria-pressed="false">🌙</button>
        <a id="authLink" class="btn btn-ghost" href="entrar.html"${PAGE === "entrar" ? ' aria-current="page"' : ""}>${currentUser ? "Minha conta" : "Entrar"}</a>
        ${currentUser ? '<button id="headerSignOut" class="btn btn-ghost btn-small" type="button">Sair</button>' : ""}
      </nav>
    </header>
    <div id="demoBanner" class="demo-banner" ${DEMO ? "" : "hidden"}>
      🧪 <strong>Modo demo:</strong> você está testando com dados de exemplo, salvos só neste navegador. Nada aqui é público ainda.
    </div>`;
  const footer = $("siteFooter");
  if (footer) footer.innerHTML = `
    <footer>
      <nav class="footer-nav" aria-label="Links do rodapé">
        <a href="index.html">Início</a>
        <a href="comunidades.html">Comunidades</a>
        <a href="regras.html">Regras da casa</a>
        <a href="termos.html">Termos de Uso</a>
        <a href="privacidade.html">Privacidade</a>
        <a href="entrar.html">${currentUser ? "Minha conta" : "Entrar"}</a>
      </nav>
      <p>Chega Mais — feito para conhecer pessoas com calma, pelo interesse em comum. 👋</p>
    </footer>
    <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
    ${bottomNav}`;
  on("headerSignOut", "click", doSignOut);
  on("themeToggle", "click", () =>
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  applyTheme(document.documentElement.dataset.theme || "light");
}

/* ---------- Toast (substitui alert) ---------- */
let toastTimer = null;
function toast(text) {
  const el = $("toast");
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ---------- UI helpers ---------- */
function fmtTime(ts) {
  return new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
// "Última mensagem há 2 h" no cartão: ajuda a ver onde a conversa está viva.
function relativeActivity(ts, now = Date.now()) {
  const t = new Date(ts).getTime();
  if (!t || Number.isNaN(t)) return "";
  const mins = Math.floor((now - t) / 6e4);
  if (mins < 1) return "última mensagem agora há pouco";
  if (mins < 60) return `última mensagem há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `última mensagem há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "última mensagem ontem";
  if (days < 7) return `última mensagem há ${days} dias`;
  if (days < 30) { const w = Math.floor(days / 7); return `última mensagem há ${w} ${w === 1 ? "semana" : "semanas"}`; }
  return "última mensagem em " + new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
function lastActivityOf(messages) {
  let last = null;
  for (const m of messages || []) {
    const t = new Date(m.created_at).getTime();
    if (!Number.isNaN(t) && (last == null || t > last)) last = t;
  }
  return last;
}
function refreshAuthUI() {
  renderChrome(); // nav reflete login (Perfil / Minha conta)
  const authPanel = $("authPanel"), accountPanel = $("accountPanel");
  if (authPanel && accountPanel) {
    authPanel.hidden = !!currentUser;
    accountPanel.hidden = !currentUser;
    if (currentUser) {
      $("accountEmail").textContent = currentUser.email || "";
      const next = nextParam();
      $("accountNextWrap").hidden = !next;
      if (next) $("accountNext").href = next;
    }
  }
  const profilePanel = $("profilePanel"), profileGate = $("profileGate");
  if (profilePanel && profileGate) {
    profilePanel.hidden = !currentUser;
    profileGate.hidden = !!currentUser;
  }
  if (currentProfile && $("profileName")) {
    $("profileName").value = currentProfile.display_name || "";
    $("profileBio").value = currentProfile.bio || "";
    $("profileInterests").value = (currentProfile.interests || []).join(", ");
    $("profileCity").value = currentProfile.city || "";
  }
  const startBtn = $("startDemo");
  if (startBtn && !DEMO) startBtn.textContent = currentUser ? "Ver comunidades" : "Criar minha conta";
  updateProfilePreview();
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}
function updateProfilePreview() {
  if (!$("profileName")) return;
  const name = $("profileName").value.trim();
  const fields = [name, $("profileBio").value.trim(), $("profileInterests").value.trim(), $("profileCity").value.trim()];
  const done = fields.filter(Boolean).length;
  const pct = Math.round((done / fields.length) * 100);
  $("profileAvatar").textContent = initials(name || currentProfile?.display_name);
  $("profileProgress").style.width = pct + "%";
  $("profileCompleteness").textContent = pct === 100
    ? "Perfil completo 🎉 É assim que a galera te conhece por aqui."
    : `Perfil ${pct}% completo — ${done === 0 ? "começa pelo nome de exibição" : "bio, interesses e cidade ajudam a puxar assunto (só o que você quiser mostrar)"}.`;
}

function communityCard(c, preview) {
  const joined = joinedIds.has(c.id);
  const st = communityStats[c.id];
  const newBadge = joined && st?.newMessages > 0
    ? `<div class="new-badge">✨ ${st.newMessages} ${st.newMessages === 1 ? "mensagem nova" : "mensagens novas"} desde sua última visita</div>`
    : "";
  const activity = st?.lastActivity ? relativeActivity(st.lastActivity) : "";
  const statsParts = st ? [
    st.members != null ? `👥 ${st.members} ${st.members === 1 ? "pessoa" : "pessoas"}` : "",
    st.messages != null ? `💬 ${st.messages} ${st.messages === 1 ? "mensagem" : "mensagens"}` : "",
    activity ? `🕐 ${activity}` : ""
  ].filter(Boolean) : [];
  const stats = statsParts.length ? `<div class="stats">${statsParts.join(" · ")}</div>` : "";
  const shareBtn = `<button class="btn btn-ghost btn-small" data-share="${esc(c.id)}" aria-label="Convidar alguém para a comunidade ${esc(c.name)}">🔗 Convidar</button>`;
  const actions = preview
    ? `<div class="row"><a class="btn btn-primary btn-small" href="comunidades.html">Conhecer comunidades</a>${shareBtn}</div>`
    : `<div class="row">
        <button class="btn btn-primary btn-small" data-open="${esc(c.id)}">Abrir conversa</button>
        <button class="btn ${joined ? "btn-danger" : "btn-secondary"} btn-small" data-toggle="${esc(c.id)}">${joined ? "Sair" : "Entrar"}</button>
        ${shareBtn}
      </div>`;
  return `<article class="community ${joined ? "joined" : ""}" data-slug="${esc(c.slug || c.id)}">
    <div class="cover" aria-hidden="true"></div>
    <div class="card-body">
      <div class="icon" aria-hidden="true">${esc(c.icon || "💬")}</div>
      <h3>${esc(c.name)}</h3>
      <p>${esc(c.description)}</p>
      ${stats}
      ${newBadge}
      <div class="meta">${joined ? "✅ Você participa" : "Aberta pra novos amigos"}</div>
      ${actions}
    </div>
  </article>`;
}
function sortedCommunities() {
  return [...communities].sort((a, b) =>
    (joinedIds.has(b.id) - joinedIds.has(a.id)) || a.name.localeCompare(b.name, "pt-BR"));
}
function renderCommunities() {
  const grid = $("communityGrid");
  if (grid) {
    const q = communityFilter.trim().toLowerCase();
    const visible = sortedCommunities()
      .filter((c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q));
    grid.innerHTML = visible.length
      ? visible.map((c) => communityCard(c, false)).join("")
      : `<p class="muted">Nenhuma comunidade com “${esc(communityFilter)}” por aqui ainda. Tenta outro tema? 🔎</p>`;
    grid.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => openChat(b.dataset.open)));
    grid.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => toggleJoin(b.dataset.toggle)));
  }
  const featured = $("featuredGrid");
  if (featured) {
    featured.innerHTML = sortedCommunities().slice(0, 3).map((c) => communityCard(c, true)).join("");
  }
  document.querySelectorAll("[data-share]").forEach((b) => b.addEventListener("click", () =>
    shareCommunity(communities.find((c) => String(c.id) === b.dataset.share))));
}

/* ---------- Respostas (reply) ----------
   Com a coluna messages.reply_to (schema.sql), a referência vai nela.
   Sem a coluna, cai pra um marcador codificado no início do corpo:
   [[reply:<id>|<autor>|<trecho>]] — o frontend lê os dois formatos. */
const REPLY_MARKER = /^\[\[reply:([^|\]]+)\|([^|\]]*)\|([^\]]*)\]\]\n?/;
function excerptOf(text, max = 90) {
  const clean = String(text || "").replace(REPLY_MARKER, "").replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}
function normalizeMessage(m) {
  const match = String(m.body || "").match(REPLY_MARKER);
  if (match) {
    return { ...m, body: m.body.slice(match[0].length),
      reply: { id: match[1], author: match[2], excerpt: match[3] } };
  }
  return m;
}
function encodeReplyBody(body, reply) {
  const author = String(reply.author || "Alguém").replace(/[|\]\n]/g, " ").slice(0, 40);
  let excerpt = excerptOf(reply.excerpt, 80).replace(/[|\]\n]/g, " ");
  let encoded = `[[reply:${reply.id}|${author}|${excerpt}]]\n${body}`;
  if (encoded.length > 500) { // respeita o check de 500 chars do banco
    excerpt = excerpt.slice(0, Math.max(0, excerpt.length - (encoded.length - 500)));
    encoded = `[[reply:${reply.id}|${author}|${excerpt}]]\n${body}`;
  }
  return encoded.slice(0, 500);
}
function setReplyTo(msg) {
  replyToMsg = msg ? { id: msg.id, author: msg.author || "Alguém", excerpt: excerptOf(msg.body) } : null;
  const box = $("replyPreview");
  if (box) {
    box.hidden = !replyToMsg;
    if (replyToMsg) {
      $("replyPreviewAuthor").textContent = replyToMsg.author;
      $("replyPreviewExcerpt").textContent = replyToMsg.excerpt;
    }
  }
  if (replyToMsg) $("messageInput")?.focus();
}
function jumpToMessage(id) {
  let el = document.getElementById("msg-" + id);
  if (!el && messageSearchQuery) { // original fora do filtro: limpa a busca e tenta de novo
    messageSearchQuery = "";
    const input = $("messageSearch");
    if (input) input.value = "";
    searchRerender = true;
    renderMessages(lastRawMessages);
    el = document.getElementById("msg-" + id);
  }
  if (!el) return toast("A mensagem original não está nesta conversa carregada 😅");
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("highlight");
  setTimeout(() => el.classList.remove("highlight"), 1800);
}
function scrollMessagesToBottom(smooth = true) {
  const list = $("messageList");
  if (!list) return;
  list.scrollTo({ top: list.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  pendingNewCount = 0;
  const pill = $("newMessagesBtn");
  if (pill) pill.hidden = true;
}
function dayLabel(ts) {
  const d = new Date(ts), now = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 864e5);
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
function timeLabel(ts) {
  return new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
// Links nas mensagens viram clicáveis (abrem em outra aba). O texto é
// escapado ANTES, então nada do que a pessoa escreveu vira HTML — só
// http(s):// e www. viram <a>, com rel de segurança.
function linkify(text) {
  return esc(text).replace(/\b(https?:\/\/|www\.)[^\s<]+/gi, (match) => {
    let url = match, tail = "";
    const entity = url.match(/&(quot|#39|lt|gt);$/);
    if (entity) { tail = entity[0]; url = url.slice(0, -entity[0].length); }
    while (/[.,!?;:]$/.test(url)) { tail = url.slice(-1) + tail; url = url.slice(0, -1); }
    while (url.endsWith(")") && !url.includes("(")) { tail = ")" + tail; url = url.slice(0, -1); }
    while (url.endsWith("]") && !url.includes("[")) { tail = "]" + tail; url = url.slice(0, -1); }
    if (!/^https?:\/\/[^/]+\.[^/]+/i.test(url) && !/^www\.[^/]+\.[^/]+/i.test(url)) return match;
    const href = /^www\./i.test(url) ? "https://" + url : url;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow ugc">${url}</a>${tail}`;
  });
}

// Busca na conversa: ignora acentos e maiúsculas ("musica" acha "Música").
const foldText = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function messageMatchesSearch(m, foldedQuery) {
  return foldText(m.body).includes(foldedQuery) || foldText(m.author).includes(foldedQuery);
}
function updateMessageSearchUI(resultCount) {
  const count = $("messageSearchCount"), clear = $("messageSearchClear");
  if (clear) clear.hidden = !messageSearchQuery;
  if (count) count.textContent = messageSearchQuery
    ? `${resultCount} ${resultCount === 1 ? "resultado" : "resultados"}` : "";
}

function renderMessages(rawMessages) {
  const list = $("messageList");
  if (!list) return;
  lastRawMessages = rawMessages;
  const messages = rawMessages.map(normalizeMessage);
  const byId = new Map(messages.map((m) => [String(m.id), m]));
  const foldedQuery = foldText(messageSearchQuery.trim());
  const visible = messages.filter((m) => !blockedIds.has(m.author_id) &&
    (!foldedQuery || messageMatchesSearch(m, foldedQuery)));
  updateMessageSearchUI(visible.length);

  // Posição de leitura: só rola sozinho se a pessoa já está perto do fim.
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
  const prevScrollTop = list.scrollTop;
  const isFirstRender = renderedMsgCount === 0;
  const added = Math.max(0, visible.length - renderedMsgCount);
  renderedMsgCount = visible.length;

  let html = "";
  let prev = null;
  for (const m of visible) {
    const mine = !!(currentUser && m.author_id === currentUser.id);
    const sameDay = prev && dayLabel(prev.created_at) === dayLabel(m.created_at);
    if (!sameDay) html += `<div class="date-sep" role="separator"><span>${esc(dayLabel(m.created_at))}</span></div>`;
    const grouped = sameDay && prev.author_id === m.author_id &&
      new Date(m.created_at) - new Date(prev.created_at) < 5 * 60 * 1000;
    const reply = m.reply || (m.reply_to ? (() => {
      const orig = byId.get(String(m.reply_to));
      return { id: m.reply_to, author: orig?.author || "mensagem original", excerpt: orig ? excerptOf(orig.body) : "" };
    })() : null);
    const quote = reply ? `<button type="button" class="quote" data-jump="${esc(reply.id)}" aria-label="Ir para a mensagem de ${esc(reply.author)}">
        <span class="quote-author">↩️ ${esc(reply.author)}</span>
        ${reply.excerpt ? `<span class="quote-excerpt">${esc(reply.excerpt)}</span>` : ""}
      </button>` : "";
    const avatar = mine ? "" : (grouped
      ? `<span class="msg-avatar spacer" aria-hidden="true"></span>`
      : `<span class="msg-avatar" aria-hidden="true">${esc(initials(m.author || "Alguém"))}</span>`);
    html += `<div class="msg-row ${mine ? "mine" : ""} ${grouped ? "grouped" : ""}" id="msg-${esc(m.id)}">
      ${avatar}
      <div class="message ${mine ? "mine" : ""}">
        ${grouped ? "" : `<span class="who">${esc(mine ? "Você" : (m.author || "Alguém"))}</span>`}
        ${quote}
        <p>${linkify(m.body)} <span class="when">${timeLabel(m.created_at)}</span></p>
        <div class="actions">
          <button data-reply="${esc(m.id)}" aria-label="Responder a ${esc(m.author || "esta mensagem")}">Responder</button>
          ${mine ? "" : `<button data-report="${esc(m.id)}" data-author="${esc(m.author_id)}" aria-label="Denunciar mensagem de ${esc(m.author || "outra pessoa")}">Denunciar</button>
          <button data-block="${esc(m.author_id)}" aria-label="Bloquear ${esc(m.author || "esta pessoa")}">Bloquear</button>`}
        </div>
      </div>
    </div>`;
    prev = m;
  }
  list.innerHTML = visible.length ? html
    : foldedQuery
      ? `<p class="muted">Nenhuma mensagem com “${esc(messageSearchQuery.trim())}” por aqui. Tenta outra palavra ou limpa a busca pra ver a conversa toda 🔎</p>`
      : `<p class="muted">Ainda sem mensagens por aqui. Que tal ser a primeira pessoa a puxar o assunto? 👋</p>`;

  list.querySelectorAll("[data-reply]").forEach((b) => b.addEventListener("click", () => {
    const m = byId.get(b.dataset.reply);
    if (m) setReplyTo(m);
  }));
  list.querySelectorAll("[data-jump]").forEach((b) => b.addEventListener("click", () => jumpToMessage(b.dataset.jump)));
  list.querySelectorAll("[data-report]").forEach((b) => b.addEventListener("click", () => {
    reportTarget = { messageId: b.dataset.report, authorId: b.dataset.author };
    setStatus("reportStatus", "");
    $("reportDialog")?.showModal();
  }));
  list.querySelectorAll("[data-block]").forEach((b) => b.addEventListener("click", () => blockUser(b.dataset.block)));

  if (searchRerender) {
    // Filtrando: resultados desde o topo; limpou a busca, volta pro fim.
    searchRerender = false;
    if (foldedQuery) list.scrollTop = 0;
    else scrollMessagesToBottom(false);
  } else if (isFirstRender || forceScrollBottom || nearBottom) {
    scrollMessagesToBottom(!isFirstRender);
    forceScrollBottom = false;
  } else {
    list.scrollTop = prevScrollTop; // mantém onde a pessoa estava lendo
    if (added > 0) {
      pendingNewCount += added;
      const pill = $("newMessagesBtn");
      if (pill) {
        pill.textContent = `↓ ${pendingNewCount} ${pendingNewCount === 1 ? "mensagem nova" : "mensagens novas"}`;
        pill.hidden = false;
      }
    }
  }
}

/* ---------- Ações (demo + real) ---------- */
// Redireciona pra página certa quando falta login/perfil. Retorna true se pode continuar.
function requireLogin(next) {
  if (currentUser) return true;
  goWithFlash(`entrar.html?next=${encodeURIComponent(next || currentPath())}`,
    DEMO ? "Na demo, entre com qualquer e-mail pra testar 😄" : "Entre ou crie sua conta pra continuar 👋");
  return false;
}
function requireProfile(next) {
  if (DEMO || currentProfile) return true;
  goWithFlash(`perfil.html?next=${encodeURIComponent(next || currentPath())}`,
    "Antes de entrar numa comunidade, salva seu perfil rapidinho aqui 👇");
  return false;
}

function communityUrl(communityId) {
  const c = communities.find((x) => x.id === communityId);
  return `comunidade.html?id=${encodeURIComponent(c?.slug || communityId)}`;
}

// Convidar alguém pra comunidade: menu de compartilhar do celular quando
// existe; senão copia o convite (texto + link) pra colar onde quiser.
async function shareCommunity(c) {
  if (!c) return;
  const url = new URL(communityUrl(c.id), location.href).href;
  const text = `Vem conversar na comunidade ${c.icon || "💬"} ${c.name} no Chega Mais — grupo por tema pra fazer novas amizades 👋`;
  if (navigator.share) {
    try { await navigator.share({ title: "Chega Mais", text, url }); return; }
    catch (e) { if (e?.name === "AbortError") return; /* senão cai pra cópia */ }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast("Convite copiado! Cola onde quiser chamar a galera 🔗");
  } catch {
    toast("Não consegui copiar 😅 O link da comunidade é: " + url);
  }
}

async function toggleJoin(communityId) {
  if (!requireLogin()) return false;
  if (!requireProfile(communityUrl(communityId))) return false;
  const joined = joinedIds.has(communityId);
  if (DEMO) {
    demo.joined = joined ? demo.joined.filter((id) => id !== communityId) : [...demo.joined, communityId];
    joinedIds = new Set(demo.joined); saveDemo();
  } else if (joined) {
    const { error } = await sb.from("memberships").delete().eq("user_id", currentUser.id).eq("community_id", communityId);
    if (error) { toast("Não consegui sair da comunidade: " + error.message); return false; }
    joinedIds.delete(communityId);
  } else {
    const { error } = await sb.from("memberships").insert({ user_id: currentUser.id, community_id: communityId });
    if (error) { toast("Não consegui entrar na comunidade: " + error.message); return false; }
    joinedIds.add(communityId);
  }
  await loadCommunityStats();
  renderCommunities();
  return true;
}

async function openChat(communityId) {
  const target = communityUrl(communityId);
  if (!requireLogin(target)) return;
  if (!requireProfile(target)) return;
  if (!joinedIds.has(communityId) && !(await toggleJoin(communityId))) return;
  location.href = target;
}

/* Emojis rápidos: um toque insere o emoji onde o cursor está,
   sem passar do limite de 500 caracteres. Salva no rascunho também. */
function insertEmoji(emoji) {
  const input = $("messageInput");
  if (!input || !emoji) return;
  if (input.value.length + emoji.length > 500) {
    return toast("Mensagem no limite de 500 caracteres 😅");
  }
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
  const cursor = start + emoji.length;
  input.focus();
  try { input.setSelectionRange(cursor, cursor); } catch {}
  updateCharCounter();
  saveDraft();
}
function updateCharCounter() {
  const input = $("messageInput"), el = $("charCounter");
  if (!input || !el) return;
  const n = input.value.length;
  el.textContent = `${n}/500`;
  el.classList.toggle("near", n >= 450);
}

/* Rascunho automático: o texto em andamento fica salvo neste navegador,
   separado por comunidade. Saiu da página no meio de escrever? Ao voltar,
   o rascunho reaparece. Enviou (ou apagou tudo), o rascunho some. */
function draftKey() {
  return openCommunity ? "chegaMaisDraft:" + openCommunity.id : null;
}
function saveDraft() {
  const key = draftKey(), input = $("messageInput");
  if (!key || !input) return;
  try {
    if (input.value.trim()) localStorage.setItem(key, input.value);
    else localStorage.removeItem(key);
  } catch {}
}
function restoreDraft() {
  const key = draftKey(), input = $("messageInput");
  if (!key || !input || input.value) return;
  let saved = null;
  try { saved = localStorage.getItem(key); } catch {}
  if (saved) {
    input.value = saved.slice(0, 500);
    updateCharCounter();
    toast("Recuperei seu rascunho desta comunidade ✍️ Continua de onde parou.");
  }
}
function clearDraft() {
  const key = draftKey();
  if (!key) return;
  try { localStorage.removeItem(key); } catch {}
}

async function loadMessages() {
  if (!openCommunity || !$("messageList")) return;
  if (DEMO) {
    const list = demo.messages[openCommunity.id] || [];
    renderMessages(list);
    markVisited(openCommunity.id, Math.max(Date.now(), ...list.map((m) => new Date(m.created_at).getTime())));
    return;
  }
  if (renderedMsgCount === 0) $("messageList").innerHTML = `<p class="muted">Carregando a conversa… 💬</p>`;
  const query = (cols) => sb.from("messages").select(cols)
    .eq("community_id", openCommunity.id)
    .order("created_at", { ascending: true })
    .limit(200);
  let { data, error } = replyColumn === false
    ? await query("id, author_id, body, created_at, profiles(display_name)")
    : await query("id, author_id, body, created_at, reply_to, profiles(display_name)");
  if (error && replyColumn !== false) { // banco ainda sem a coluna reply_to
    replyColumn = false;
    ({ data, error } = await query("id, author_id, body, created_at, profiles(display_name)"));
  } else if (!error) replyColumn = true;
  if (error) return renderMessages([]);
  renderMessages(data.map((m) => ({ ...m, author: m.profiles?.display_name })));
  // Visitou a conversa: o selo de mensagens novas zera pra esta comunidade.
  markVisited(openCommunity.id,
    Math.max(Date.now(), ...data.map((m) => new Date(m.created_at).getTime())));
}

function subscribeRealtime(communityId) {
  if (realtimeChannel) sb.removeChannel(realtimeChannel);
  realtimeChannel = sb
    .channel("community-" + communityId)
    .on("postgres_changes",
      { event: "INSERT", schema: "public", table: "messages", filter: `community_id=eq.${communityId}` },
      () => loadMessages())
    .subscribe();
}

async function sendMessage(body) {
  const reply = replyToMsg;
  setReplyTo(null);
  forceScrollBottom = true;
  if (DEMO) {
    const list = demo.messages[openCommunity.id] ||= [];
    list.push({ id: "m" + Date.now(), author_id: currentUser.id, author: currentProfile?.display_name || "Você", body, created_at: Date.now(), ...(reply ? { reply } : {}) });
    saveDemo(); renderMessages(list);
    setTimeout(() => {
      list.push({ id: "m" + (Date.now() + 1), author_id: "demo-lu", author: "Lu", body: DEMO_REPLIES[Math.floor(Math.random() * DEMO_REPLIES.length)], created_at: Date.now() });
      saveDemo(); if (openCommunity) renderMessages(list);
    }, 1200);
    return;
  }
  const base = { community_id: openCommunity.id, author_id: currentUser.id };
  let { error } = reply && replyColumn !== false
    ? await sb.from("messages").insert({ ...base, body, reply_to: reply.id })
    : await sb.from("messages").insert({ ...base, body: reply ? encodeReplyBody(body, reply) : body });
  if (error && reply && replyColumn !== false && /reply_to|column|schema/i.test(error.message || "")) {
    replyColumn = false; // banco ainda sem a coluna: codifica no corpo
    ({ error } = await sb.from("messages").insert({ ...base, body: encodeReplyBody(body, reply) }));
  } else if (!error && reply) replyColumn = true;
  if (error) { forceScrollBottom = false; toast("Não consegui enviar: " + error.message); }
  else loadMessages();
}

async function blockUser(userId) {
  if (!confirm("Bloquear esta pessoa? Você não verá mais as mensagens dela.")) return;
  if (DEMO) { demo.blocks = [...new Set([...demo.blocks, userId])]; blockedIds = new Set(demo.blocks); saveDemo(); }
  else {
    const { error } = await sb.from("blocks").insert({ blocker_id: currentUser.id, blocked_id: userId });
    if (error) return toast("Não consegui bloquear: " + error.message);
    blockedIds.add(userId);
  }
  loadMessages();
}

async function submitReport(reason) {
  if (DEMO) { demo.reports.push({ ...reportTarget, reason, at: Date.now() }); saveDemo(); return true; }
  const { error } = await sb.from("reports").insert({
    reporter_id: currentUser.id,
    reported_user_id: reportTarget.authorId,
    message_id: reportTarget.messageId,
    reason
  });
  if (error) { setStatus("reportStatus", "Erro ao denunciar: " + error.message); return false; }
  return true;
}

/* ---------- Auth + perfil ---------- */
function afterLoginTarget() {
  return nextParam() || (currentProfile ? "comunidades.html" : "perfil.html");
}
async function handleAuth(mode, email, password) {
  if (DEMO) {
    demo.user = { id: "demo-voce", email };
    demo.profile ||= { display_name: email.split("@")[0], bio: "", interests: [], city: "" };
    saveDemo();
    currentUser = demo.user; currentProfile = demo.profile;
    joinedIds = new Set(demo.joined); blockedIds = new Set(demo.blocks);
    goWithFlash(afterLoginTarget(), "Pronto! Você entrou na demo 🎉");
    return;
  }
  const fn = mode === "signup" ? "signUp" : "signInWithPassword";
  const { data, error } = await sb.auth[fn]({ email, password });
  if (error) return setStatus("authStatus", "Ops: " + error.message);
  if (mode === "signup" && !data.session) {
    return setStatus("authStatus", "Conta criada! Confirme pelo link que chegou no seu e-mail e depois entre aqui.");
  }
  await loadSession();
  goWithFlash(afterLoginTarget(), "Bem-vindo(a) ao Chega Mais! 👋");
}

async function loadSession() {
  if (DEMO) {
    currentUser = demo.user; currentProfile = demo.profile;
    joinedIds = new Set(demo.joined); blockedIds = new Set(demo.blocks);
    communities = DEMO_COMMUNITIES;
  } else {
    // getSession() também processa o hash do link de confirmação de e-mail
    // (detectSessionInUrl é o padrão do supabase-js), mesmo caindo na home.
    const { data: { session } } = await sb.auth.getSession();
    currentUser = session?.user ? { id: session.user.id, email: session.user.email } : null;
    if (location.hash.includes("access_token")) {
      history.replaceState(null, "", location.pathname + location.search);
      if (currentUser) setTimeout(() => toast("E-mail confirmado! Bem-vindo(a) ao Chega Mais 🎉"), 300);
    }
    const { data: comms, error: commsError } = await sb.from("communities").select("*").order("name");
    communities = comms || [];
    if (commsError || !communities.length) {
      setStatus("communityStatus", "Não consegui carregar as comunidades agora. Recarrega a página pra tentar de novo 🙏");
    } else setStatus("communityStatus", "");
    if (currentUser) {
      const [{ data: profile }, { data: memberships }, { data: blocks }] = await Promise.all([
        sb.from("profiles").select("*").eq("id", currentUser.id).maybeSingle(),
        sb.from("memberships").select("community_id").eq("user_id", currentUser.id),
        sb.from("blocks").select("blocked_id").eq("blocker_id", currentUser.id)
      ]);
      currentProfile = profile;
      joinedIds = new Set((memberships || []).map((m) => m.community_id));
      blockedIds = new Set((blocks || []).map((b) => b.blocked_id));
    } else {
      currentProfile = null; joinedIds = new Set(); blockedIds = new Set();
    }
  }
  await loadCommunityStats();
  refreshAuthUI(); renderCommunities();
}

/* Mensagens novas desde a última visita: a última visita a cada
   comunidade fica salva só neste navegador. O cartão mostra um selo
   "✨ N mensagens novas" pra pessoa saber onde a conversa andou.
   Na primeira vez (sem visita registrada), a base é o agora — nada
   antigo aparece como novo. Mensagem da própria pessoa não conta. */
function lastVisitOf(communityId) {
  try {
    const v = Number(localStorage.getItem("chegaMaisLastVisit:" + communityId));
    return v > 0 ? v : null;
  } catch { return null; }
}
function markVisited(communityId, ts) {
  try { localStorage.setItem("chegaMaisLastVisit:" + communityId, String(ts)); } catch {}
}
function countNewSince(messages, lastVisit, userId) {
  if (!lastVisit) return 0;
  return messages.filter((m) =>
    m.author_id !== userId && new Date(m.created_at).getTime() > lastVisit).length;
}
function newMessagesFor(communityId, messages) {
  if (!joinedIds.has(communityId) || !currentUser) return 0;
  const lastVisit = lastVisitOf(communityId);
  if (!lastVisit) { markVisited(communityId, Date.now()); return 0; }
  return countNewSince(messages, lastVisit, currentUser.id);
}

async function loadCommunityStats() {
  communityStats = {};
  if (DEMO) {
    const base = { games: 12, musica: 9, livros: 7, "filmes-series": 11, esportes: 6, tecnologia: 8 };
    for (const c of communities) {
      communityStats[c.id] = {
        members: (base[c.id] || 5) + (joinedIds.has(c.id) ? 1 : 0),
        messages: (demo.messages[c.id] || []).length,
        lastActivity: lastActivityOf(demo.messages[c.id] || []),
        newMessages: newMessagesFor(c.id, demo.messages[c.id] || [])
      };
    }
    return;
  }
  if (!currentUser) return; // contadores exigem login (RLS); visitante vê os cartões sem números
  const [{ data: mems }, { data: msgs }] = await Promise.all([
    sb.from("memberships").select("community_id"),
    sb.from("messages").select("community_id, author_id, created_at")
  ]);
  for (const c of communities) communityStats[c.id] = { members: 0, messages: null, newMessages: 0, lastActivity: null };
  for (const m of mems || []) if (communityStats[m.community_id]) communityStats[m.community_id].members++;
  // Mensagens só são visíveis nas comunidades das quais a pessoa participa (RLS).
  const byCommunity = {};
  for (const id of joinedIds) if (communityStats[id]) { communityStats[id].messages = 0; byCommunity[id] = []; }
  for (const m of msgs || []) {
    if (communityStats[m.community_id]?.messages != null) {
      communityStats[m.community_id].messages++;
      byCommunity[m.community_id].push(m);
    }
  }
  for (const id of Object.keys(byCommunity)) {
    communityStats[id].newMessages = newMessagesFor(id, byCommunity[id]);
    communityStats[id].lastActivity = lastActivityOf(byCommunity[id]);
  }
}

async function saveProfile(profile) {
  if (DEMO) { demo.profile = profile; currentProfile = profile; saveDemo(); }
  else {
    const { error } = await sb.from("profiles").upsert({ id: currentUser.id, ...profile });
    if (error) return setStatus("profileStatus", "Erro ao salvar: " + error.message);
    currentProfile = profile;
  }
  const next = nextParam();
  if (next) goWithFlash(next, "Perfil salvo ✅ Agora é só chegar mais.");
  else setStatus("profileStatus", "Perfil salvo ✅ Agora é só escolher uma comunidade e chegar mais.");
}

/* Quem participa da comunidade: iniciais + nome de exibição no topo da
   conversa (só dentro da comunidade, pra quem já entrou). Ajuda quem é
   tímido a ver que tem gente de verdade ali antes da primeira mensagem.
   Se a consulta falhar, a faixa simplesmente não aparece. */
async function loadCommunityMembers() {
  const box = $("communityMembers");
  if (!box || !openCommunity) return;
  let members = [];
  if (DEMO) {
    const seen = new Map();
    for (const m of demo.messages[openCommunity.id] || []) {
      if (!seen.has(m.author_id)) seen.set(m.author_id, m.author || "Alguém");
    }
    members = [...seen].map(([id, name]) => ({ id, name }));
    if (currentUser && !seen.has(currentUser.id)) {
      members.push({ id: currentUser.id, name: currentProfile?.display_name || "Você" });
    }
  } else {
    const { data, error } = await sb.from("memberships")
      .select("user_id, profiles(display_name)")
      .eq("community_id", openCommunity.id);
    if (error || !data) return;
    members = data.map((m) => ({ id: m.user_id, name: m.profiles?.display_name || "Alguém" }));
  }
  if (!members.length) return;
  members.sort((a, b) =>
    (b.id === currentUser?.id) - (a.id === currentUser?.id) ||
    a.name.localeCompare(b.name, "pt-BR"));
  const shown = members.slice(0, 10);
  const extra = members.length - shown.length;
  box.innerHTML = `<span class="members-label">👥 Quem participa (${members.length}):</span>` +
    shown.map((m) => {
      const you = m.id === currentUser?.id;
      return `<span class="member-chip${you ? " you" : ""}"><span class="msg-avatar" aria-hidden="true">${esc(initials(m.name))}</span>${esc(you ? "Você" : m.name)}</span>`;
    }).join("") +
    (extra > 0 ? `<span class="member-chip">+${extra} ${extra === 1 ? "pessoa" : "pessoas"}</span>` : "");
  box.hidden = false;
}

/* ---------- Página da comunidade (chat) ---------- */
async function initCommunityPage() {
  const id = new URLSearchParams(location.search).get("id");
  const gate = $("chatGate"), panel = $("chatPanel");
  const showGate = (title, text, actionLabel, actionHref) => {
    panel.hidden = true; gate.hidden = false;
    $("gateTitle").textContent = title;
    $("gateText").textContent = text;
    const a = $("gateAction");
    a.textContent = actionLabel; a.href = actionHref;
  };
  openCommunity = communities.find((c) => c.id === id || c.slug === id) || null;
  if (!openCommunity) {
    document.title = "Comunidade não encontrada — Chega Mais";
    return showGate("Ops, essa comunidade não existe 😅",
      "O link pode estar incompleto ou a comunidade mudou de nome. Dá uma olhada nas comunidades que estão rolando:",
      "Ver comunidades", "comunidades.html");
  }
  document.title = `${openCommunity.name} — Chega Mais`;
  const target = `comunidade.html?id=${encodeURIComponent(openCommunity.slug || openCommunity.id)}`;
  if (!currentUser) {
    return showGate(`Chega mais em ${openCommunity.icon || "💬"} ${openCommunity.name}!`,
      "Pra ver e participar da conversa, entra na sua conta (ou cria uma rapidinho).",
      "Entrar ou criar conta", `entrar.html?next=${encodeURIComponent(target)}`);
  }
  if (!DEMO && !currentProfile) {
    return showGate("Falta só seu perfil 👋",
      "Salva seu perfil rapidinho pra galera saber como te chamar, e aí a conversa abre.",
      "Montar meu perfil", `perfil.html?next=${encodeURIComponent(target)}`);
  }
  if (!joinedIds.has(openCommunity.id) && !(await toggleJoin(openCommunity.id))) {
    return showGate("Não consegui te colocar na comunidade 😅",
      "Algo falhou ao entrar. Tenta de novo pela lista de comunidades:",
      "Ver comunidades", "comunidades.html");
  }
  gate.hidden = true; panel.hidden = false;
  $("chatTitle").textContent = `${openCommunity.icon || "💬"} ${openCommunity.name}`;
  $("chatDescription").textContent = openCommunity.description;
  const chips = ICEBREAKERS[openCommunity.slug || openCommunity.id] || ICEBREAKERS_GENERIC;
  $("icebreakers").innerHTML = chips.map((t) => `<button type="button" class="chip">${esc(t)}</button>`).join("");
  document.querySelectorAll("#icebreakers .chip").forEach((b) => b.addEventListener("click", () => {
    $("messageInput").value = b.textContent;
    updateCharCounter();
    saveDraft();
    $("messageInput").focus();
  }));
  loadCommunityMembers(); // faixa de participantes, sem travar a conversa
  await loadMessages();
  restoreDraft();
  if (!DEMO) subscribeRealtime(openCommunity.id);
}

/* ---------- Ligação dos eventos (só o que existe na página) ---------- */
renderChrome();
initTheme();
if (!DEMO) setStatus("authHint", "Use e-mail e senha. Se for sua primeira vez, crie a conta e confirme pelo e-mail.");

on("startDemo", "click", async () => {
  if (DEMO && !currentUser) {
    await handleAuth("login", "voce@exemplo.com", "demo123"); // entra na demo e vai pras comunidades
    return;
  }
  location.href = currentUser ? "comunidades.html" : "entrar.html";
});
on("communitySearch", "input", (e) => { communityFilter = e.target.value; renderCommunities(); });
on("messageInput", "input", () => { updateCharCounter(); saveDraft(); });
document.querySelectorAll("[data-emoji]").forEach((b) =>
  b.addEventListener("click", () => insertEmoji(b.dataset.emoji)));
on("messageSearch", "input", (e) => {
  messageSearchQuery = e.target.value;
  searchRerender = true;
  renderMessages(lastRawMessages);
});
on("messageSearchClear", "click", () => {
  messageSearchQuery = "";
  const input = $("messageSearch");
  if (input) { input.value = ""; input.focus(); }
  searchRerender = true;
  renderMessages(lastRawMessages);
});
on("newMessagesBtn", "click", () => scrollMessagesToBottom(true));
on("replyCancel", "click", () => setReplyTo(null));
on("messageInput", "keydown", (e) => { if (e.key === "Escape" && replyToMsg) setReplyTo(null); });
["profileName", "profileBio", "profileInterests", "profileCity"].forEach((id) =>
  on(id, "input", updateProfilePreview));
on("authForm", "submit", (e) => {
  e.preventDefault();
  const mode = e.submitter?.dataset.mode || "login";
  if (mode === "signup" && !$("agreeTerms")?.checked) {
    setStatus("authStatus", "Pra criar conta, confirma ali em cima que você tem 18 anos ou mais e concorda com os Termos e a Privacidade 💛");
    $("agreeTerms")?.focus();
    return;
  }
  handleAuth(mode, $("authEmail").value.trim(), $("authPassword").value);
});
async function doSignOut() {
  if (DEMO) { demo.user = null; saveDemo(); } else await sb.auth.signOut();
  currentUser = null; currentProfile = null; joinedIds = new Set(); blockedIds = new Set();
  if (["perfil", "comunidade", "entrar"].includes(PAGE)) {
    goWithFlash("index.html", "Você saiu da conta. Até logo! 👋");
    return;
  }
  await loadCommunityStats();
  refreshAuthUI(); renderCommunities();
  toast("Você saiu da conta. Até logo! 👋");
}
on("signOut", "click", doSignOut);
on("profileForm", "submit", (e) => {
  e.preventDefault();
  saveProfile({
    display_name: $("profileName").value.trim(),
    bio: $("profileBio").value.trim(),
    interests: $("profileInterests").value.split(",").map((s) => s.trim()).filter(Boolean),
    city: $("profileCity").value.trim() || null
  });
});
on("messageForm", "submit", (e) => {
  e.preventDefault();
  const body = $("messageInput").value.trim();
  if (!body || !openCommunity) return;
  $("messageInput").value = "";
  clearDraft();
  updateCharCounter();
  sendMessage(body);
});
on("shareCommunity", "click", () => shareCommunity(openCommunity));
on("leaveCommunity", "click", async () => {
  if (!openCommunity) return;
  if (await toggleJoin(openCommunity.id)) {
    goWithFlash("comunidades.html", `Você saiu de ${openCommunity.name}. Pode voltar quando quiser 👋`);
  }
});
on("reportForm", "submit", async (e) => {
  if (e.submitter?.id === "reportCancel") return;
  e.preventDefault();
  if (await submitReport($("reportReason").value)) {
    setStatus("reportStatus", "Denúncia enviada. Obrigado por cuidar da comunidade 💛");
    setTimeout(() => $("reportDialog")?.close(), 900);
  }
});
addEventListener("pagehide", () => {
  if (realtimeChannel && sb) { sb.removeChannel(realtimeChannel); realtimeChannel = null; }
});

(async () => {
  await loadSession();
  showFlash();
  if (PAGE === "comunidade") await initCommunityPage();
})();
