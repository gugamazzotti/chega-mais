"use strict";
/* Chega Mais — amizade pelo interesse em comum (não é namoro).
   Dois modos:
   - Demo: sem config do Supabase, usa dados de exemplo + localStorage.
   - Real: com SUPABASE_URL/ANON_KEY em config.js, usa Supabase Auth + Postgres + Realtime. */

const cfg = window.CHEGA_MAIS_CONFIG || {};
const DEMO = !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
const sb = DEMO ? null : window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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
    { id: "m2", author_id: "demo-rafa", author: "Rafa", body: "Eu topo! Também aceito indicações de jogo curtinho pra zerar em uma tarde.", created_at: Date.now() - 18e5 }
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

/* ---------- Toast (substitui alert) ---------- */
let toastTimer = null;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ---------- UI helpers ---------- */
function setStatus(id, text) { $(id).textContent = text; }
function fmtTime(ts) {
  return new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function refreshAuthUI() {
  $("authToggle").textContent = currentUser ? "Minha conta" : "Entrar";
  $("signOut").hidden = !currentUser;
  $("profilePanel").hidden = !currentUser;
  if (currentProfile) {
    $("profileName").value = currentProfile.display_name || "";
    $("profileBio").value = currentProfile.bio || "";
    $("profileInterests").value = (currentProfile.interests || []).join(", ");
    $("profileCity").value = currentProfile.city || "";
  }
  updateProfilePreview();
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}
function updateProfilePreview() {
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

function renderCommunities() {
  const q = communityFilter.trim().toLowerCase();
  const visible = communities
    .filter((c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q))
    .sort((a, b) => (joinedIds.has(b.id) - joinedIds.has(a.id)) || a.name.localeCompare(b.name, "pt-BR"));
  if (!visible.length) {
    $("communityGrid").innerHTML = `<p class="muted">Nenhuma comunidade com “${esc(communityFilter)}” por aqui ainda. Tenta outro tema? 🔎</p>`;
    return;
  }
  $("communityGrid").innerHTML = visible.map((c) => {
    const joined = joinedIds.has(c.id);
    const st = communityStats[c.id];
    const stats = st ? `<div class="stats">${st.members != null ? `👥 ${st.members} ${st.members === 1 ? "pessoa" : "pessoas"}` : ""}${st.members != null && st.messages != null ? " · " : ""}${st.messages != null ? `💬 ${st.messages} ${st.messages === 1 ? "mensagem" : "mensagens"}` : ""}</div>` : "";
    return `<article class="community ${joined ? "joined" : ""}">
      <div class="icon" aria-hidden="true">${esc(c.icon || "💬")}</div>
      <h3>${esc(c.name)}</h3>
      <p>${esc(c.description)}</p>
      ${stats}
      <div class="meta">${joined ? "✅ Você participa" : "Aberta pra novos amigos"}</div>
      <div class="row">
        <button class="btn btn-primary btn-small" data-open="${esc(c.id)}">Abrir conversa</button>
        <button class="btn ${joined ? "btn-danger" : "btn-secondary"} btn-small" data-toggle="${esc(c.id)}">${joined ? "Sair" : "Entrar"}</button>
      </div>
    </article>`;
  }).join("");
  document.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => openChat(b.dataset.open)));
  document.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => toggleJoin(b.dataset.toggle)));
}

function renderMessages(messages) {
  const visible = messages.filter((m) => !blockedIds.has(m.author_id));
  $("messageList").innerHTML = visible.length ? visible.map((m) => {
    const mine = currentUser && m.author_id === currentUser.id;
    return `<div class="message ${mine ? "mine" : ""}">
      <span class="who">${esc(m.author || "Alguém")}</span><span class="when">${fmtTime(m.created_at)}</span>
      <p>${esc(m.body)}</p>
      ${mine ? "" : `<div class="actions">
        <button data-report="${esc(m.id)}" data-author="${esc(m.author_id)}" aria-label="Denunciar mensagem de ${esc(m.author || "outra pessoa")}">Denunciar</button>
        <button data-block="${esc(m.author_id)}" aria-label="Bloquear ${esc(m.author || "esta pessoa")}">Bloquear</button>
      </div>`}
    </div>`;
  }).join("") : `<p class="muted">Ainda sem mensagens por aqui. Que tal ser a primeira pessoa a puxar o assunto? 👋</p>`;
  $("messageList").scrollTop = $("messageList").scrollHeight;
  document.querySelectorAll("[data-report]").forEach((b) => b.addEventListener("click", () => {
    reportTarget = { messageId: b.dataset.report, authorId: b.dataset.author };
    setStatus("reportStatus", "");
    $("reportDialog").showModal();
  }));
  document.querySelectorAll("[data-block]").forEach((b) => b.addEventListener("click", () => blockUser(b.dataset.block)));
}

/* ---------- Ações (demo + real) ---------- */
async function requireLogin() {
  if (currentUser) return true;
  $("authPanel").hidden = false;
  $("authPanel").scrollIntoView({ behavior: "smooth" });
  setStatus("authStatus", DEMO ? "Na demo, entre com qualquer e-mail pra testar 😄" : "Entre ou crie sua conta pra continuar.");
  return false;
}

async function toggleJoin(communityId) {
  if (!(await requireLogin())) return;
  if (!DEMO && !currentProfile) {
    $("profilePanel").hidden = false;
    $("profilePanel").scrollIntoView({ behavior: "smooth" });
    setStatus("profileStatus", "Antes de entrar numa comunidade, salva seu perfil rapidinho aqui 👇");
    return;
  }
  const joined = joinedIds.has(communityId);
  if (DEMO) {
    demo.joined = joined ? demo.joined.filter((id) => id !== communityId) : [...demo.joined, communityId];
    joinedIds = new Set(demo.joined); saveDemo();
  } else if (joined) {
    const { error } = await sb.from("memberships").delete().eq("user_id", currentUser.id).eq("community_id", communityId);
    if (error) return toast("Não consegui sair da comunidade: " + error.message);
    joinedIds.delete(communityId);
  } else {
    const { error } = await sb.from("memberships").insert({ user_id: currentUser.id, community_id: communityId });
    if (error) return toast("Não consegui entrar na comunidade: " + error.message);
    joinedIds.add(communityId);
  }
  await loadCommunityStats();
  renderCommunities();
}

async function openChat(communityId) {
  if (!(await requireLogin())) return;
  if (!joinedIds.has(communityId)) await toggleJoin(communityId);
  if (!joinedIds.has(communityId)) return;
  openCommunity = communities.find((c) => c.id === communityId);
  $("chatPanel").hidden = false;
  $("chatTitle").textContent = `${openCommunity.icon || "💬"} ${openCommunity.name}`;
  $("chatDescription").textContent = openCommunity.description;
  const chips = ICEBREAKERS[openCommunity.slug || openCommunity.id] || ICEBREAKERS_GENERIC;
  $("icebreakers").innerHTML = chips.map((t) => `<button type="button" class="chip">${esc(t)}</button>`).join("");
  document.querySelectorAll("#icebreakers .chip").forEach((b) => b.addEventListener("click", () => {
    $("messageInput").value = b.textContent;
    updateCharCounter();
    $("messageInput").focus();
  }));
  await loadMessages();
  $("chatPanel").scrollIntoView({ behavior: "smooth" });
  if (!DEMO) subscribeRealtime(communityId);
}

function updateCharCounter() {
  const n = $("messageInput").value.length;
  const el = $("charCounter");
  el.textContent = `${n}/500`;
  el.classList.toggle("near", n >= 450);
}

async function loadMessages() {
  if (!openCommunity) return;
  if (DEMO) return renderMessages(demo.messages[openCommunity.id] || []);
  $("messageList").innerHTML = `<p class="muted">Carregando a conversa… 💬</p>`;
  const { data, error } = await sb
    .from("messages")
    .select("id, author_id, body, created_at, profiles(display_name)")
    .eq("community_id", openCommunity.id)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) return renderMessages([]);
  renderMessages(data.map((m) => ({ ...m, author: m.profiles?.display_name })));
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
  if (DEMO) {
    const list = demo.messages[openCommunity.id] ||= [];
    list.push({ id: "m" + Date.now(), author_id: currentUser.id, author: currentProfile?.display_name || "Você", body, created_at: Date.now() });
    saveDemo(); renderMessages(list);
    setTimeout(() => {
      list.push({ id: "m" + (Date.now() + 1), author_id: "demo-lu", author: "Lu", body: DEMO_REPLIES[Math.floor(Math.random() * DEMO_REPLIES.length)], created_at: Date.now() });
      saveDemo(); if (openCommunity) renderMessages(list);
    }, 1200);
    return;
  }
  const { error } = await sb.from("messages").insert({ community_id: openCommunity.id, author_id: currentUser.id, body });
  if (error) toast("Não consegui enviar: " + error.message);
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
async function handleAuth(mode, email, password) {
  if (DEMO) {
    demo.user = { id: "demo-voce", email };
    demo.profile ||= { display_name: email.split("@")[0], bio: "", interests: [], city: "" };
    saveDemo();
    currentUser = demo.user; currentProfile = demo.profile;
    joinedIds = new Set(demo.joined); blockedIds = new Set(demo.blocks);
    setStatus("authStatus", "Pronto! Você entrou na demo 🎉 Agora monte seu perfil aqui embaixo.");
    refreshAuthUI(); renderCommunities();
    return;
  }
  const fn = mode === "signup" ? "signUp" : "signInWithPassword";
  const { data, error } = await sb.auth[fn]({ email, password });
  if (error) return setStatus("authStatus", "Ops: " + error.message);
  if (mode === "signup" && !data.session) {
    return setStatus("authStatus", "Conta criada! Confirme pelo link que chegou no seu e-mail e depois entre aqui.");
  }
  setStatus("authStatus", "Bem-vindo(a) ao Chega Mais! 👋");
  await initTheme();
loadSession();
}

async function loadSession() {
  if (DEMO) {
    currentUser = demo.user; currentProfile = demo.profile;
    joinedIds = new Set(demo.joined); blockedIds = new Set(demo.blocks);
    communities = DEMO_COMMUNITIES;
  } else {
    const { data: { session } } = await sb.auth.getSession();
    currentUser = session?.user ? { id: session.user.id, email: session.user.email } : null;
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
    }
  }
  await loadCommunityStats();
  refreshAuthUI(); renderCommunities();
}

async function loadCommunityStats() {
  communityStats = {};
  if (DEMO) {
    const base = { games: 12, musica: 9, livros: 7, "filmes-series": 11, esportes: 6, tecnologia: 8 };
    for (const c of communities) {
      communityStats[c.id] = {
        members: (base[c.id] || 5) + (joinedIds.has(c.id) ? 1 : 0),
        messages: (demo.messages[c.id] || []).length
      };
    }
    return;
  }
  if (!currentUser) return; // contadores exigem login (RLS); visitante vê os cartões sem números
  const [{ data: mems }, { data: msgs }] = await Promise.all([
    sb.from("memberships").select("community_id"),
    sb.from("messages").select("community_id")
  ]);
  for (const c of communities) communityStats[c.id] = { members: 0, messages: null };
  for (const m of mems || []) if (communityStats[m.community_id]) communityStats[m.community_id].members++;
  // Mensagens só são visíveis nas comunidades das quais a pessoa participa (RLS).
  for (const id of joinedIds) if (communityStats[id]) communityStats[id].messages = 0;
  for (const m of msgs || []) if (communityStats[m.community_id]?.messages != null) communityStats[m.community_id].messages++;
}

async function saveProfile(profile) {
  if (DEMO) { demo.profile = profile; currentProfile = profile; saveDemo(); }
  else {
    const { error } = await sb.from("profiles").upsert({ id: currentUser.id, ...profile });
    if (error) return setStatus("profileStatus", "Erro ao salvar: " + error.message);
    currentProfile = profile;
  }
  setStatus("profileStatus", "Perfil salvo ✅ Agora é só escolher uma comunidade e chegar mais.");
}

/* ---------- Ligação dos eventos ---------- */
$("demoBanner").hidden = !DEMO;
if (!DEMO) {
  $("authHint").textContent = "Use e-mail e senha. Se for sua primeira vez, crie a conta e confirme pelo e-mail.";
  $("startDemo").textContent = "Criar minha conta";
}

$("startDemo").addEventListener("click", async () => {
  if (DEMO && !currentUser) {
    $("authPanel").hidden = false;
    $("authEmail").value = "voce@exemplo.com";
    $("authPassword").value = "demo123";
    await handleAuth("login", "voce@exemplo.com", "demo123");
    document.getElementById("comunidades").scrollIntoView({ behavior: "smooth" });
    return;
  }
  if (!currentUser) {
    $("authPanel").hidden = false;
    $("authPanel").scrollIntoView({ behavior: "smooth" });
    return;
  }
  document.getElementById("comunidades").scrollIntoView({ behavior: "smooth" });
});
$("themeToggle").addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});
$("communitySearch").addEventListener("input", (e) => { communityFilter = e.target.value; renderCommunities(); });
$("messageInput").addEventListener("input", updateCharCounter);
["profileName", "profileBio", "profileInterests", "profileCity"].forEach((id) =>
  $(id).addEventListener("input", updateProfilePreview));
$("authToggle").addEventListener("click", () => {
  $("authPanel").hidden = !$("authPanel").hidden;
  $("authToggle").setAttribute("aria-expanded", String(!$("authPanel").hidden));
});
$("authForm").addEventListener("submit", (e) => {
  e.preventDefault();
  handleAuth(e.submitter?.dataset.mode || "login", $("authEmail").value.trim(), $("authPassword").value);
});
$("signOut").addEventListener("click", async () => {
  if (DEMO) { demo.user = null; saveDemo(); } else await sb.auth.signOut();
  currentUser = null; currentProfile = null; joinedIds = new Set(); blockedIds = new Set();
  $("chatPanel").hidden = true;
  refreshAuthUI(); renderCommunities();
});
$("profileForm").addEventListener("submit", (e) => {
  e.preventDefault();
  saveProfile({
    display_name: $("profileName").value.trim(),
    bio: $("profileBio").value.trim(),
    interests: $("profileInterests").value.split(",").map((s) => s.trim()).filter(Boolean),
    city: $("profileCity").value.trim() || null
  });
});
$("messageForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const body = $("messageInput").value.trim();
  if (!body || !openCommunity) return;
  $("messageInput").value = "";
  updateCharCounter();
  sendMessage(body);
});
$("leaveChat").addEventListener("click", () => {
  $("chatPanel").hidden = true; openCommunity = null;
  if (realtimeChannel) { sb.removeChannel(realtimeChannel); realtimeChannel = null; }
});
$("reportForm").addEventListener("submit", async (e) => {
  if (e.submitter?.id === "reportCancel") return;
  e.preventDefault();
  if (await submitReport($("reportReason").value)) {
    setStatus("reportStatus", "Denúncia enviada. Obrigado por cuidar da comunidade 💛");
    setTimeout(() => $("reportDialog").close(), 900);
  }
});

loadSession();
