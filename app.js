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
}

function renderCommunities() {
  $("communityGrid").innerHTML = communities.map((c) => {
    const joined = joinedIds.has(c.id);
    return `<article class="community">
      <div class="icon">${esc(c.icon || "💬")}</div>
      <h3>${esc(c.name)}</h3>
      <p>${esc(c.description)}</p>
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
        <button data-report="${esc(m.id)}" data-author="${esc(m.author_id)}">Denunciar</button>
        <button data-block="${esc(m.author_id)}">Bloquear</button>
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
    if (error) return alert("Não consegui sair da comunidade: " + error.message);
    joinedIds.delete(communityId);
  } else {
    const { error } = await sb.from("memberships").insert({ user_id: currentUser.id, community_id: communityId });
    if (error) return alert("Não consegui entrar na comunidade: " + error.message);
    joinedIds.add(communityId);
  }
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
  await loadMessages();
  $("chatPanel").scrollIntoView({ behavior: "smooth" });
  if (!DEMO) subscribeRealtime(communityId);
}

async function loadMessages() {
  if (!openCommunity) return;
  if (DEMO) return renderMessages(demo.messages[openCommunity.id] || []);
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
  if (error) alert("Não consegui enviar: " + error.message);
  else loadMessages();
}

async function blockUser(userId) {
  if (!confirm("Bloquear esta pessoa? Você não verá mais as mensagens dela.")) return;
  if (DEMO) { demo.blocks = [...new Set([...demo.blocks, userId])]; blockedIds = new Set(demo.blocks); saveDemo(); }
  else {
    const { error } = await sb.from("blocks").insert({ blocker_id: currentUser.id, blocked_id: userId });
    if (error) return alert("Não consegui bloquear: " + error.message);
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
  await loadSession();
}

async function loadSession() {
  if (DEMO) {
    currentUser = demo.user; currentProfile = demo.profile;
    joinedIds = new Set(demo.joined); blockedIds = new Set(demo.blocks);
    communities = DEMO_COMMUNITIES;
  } else {
    const { data: { session } } = await sb.auth.getSession();
    currentUser = session?.user ? { id: session.user.id, email: session.user.email } : null;
    const { data: comms } = await sb.from("communities").select("*").order("name");
    communities = comms || [];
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
  refreshAuthUI(); renderCommunities();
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
$("authToggle").addEventListener("click", () => { $("authPanel").hidden = !$("authPanel").hidden; });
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
