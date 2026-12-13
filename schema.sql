-- Chega Mais — schema do banco (Supabase / Postgres)
-- Como usar: painel do Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- Depois, em Database > Replication, ative a replicação da tabela "messages"
-- para o chat atualizar em tempo real.

create extension if not exists pgcrypto;

-- Perfis públicos (1 por usuário autenticado)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  bio text default '' check (char_length(bio) <= 240),
  interests text[] default '{}',
  city text check (char_length(city) <= 60),
  created_at timestamptz not null default now()
);

-- Comunidades por tema (criadas pela moderação/admin, não pelos usuários na v1)
create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text not null default '',
  icon text default '💬',
  created_at timestamptz not null default now()
);

-- Quem participa de qual comunidade
create table if not exists public.memberships (
  user_id uuid not null references public.profiles (id) on delete cascade,
  community_id uuid not null references public.communities (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (user_id, community_id)
);

-- Mensagens do chat da comunidade (sem DM na v1, por segurança)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_community_created_idx
  on public.messages (community_id, created_at);

-- Responder a uma mensagem específica (aditivo; o frontend funciona sem
-- esta coluna via fallback codificado no corpo, mas com ela fica limpo).
-- Para aplicar num banco já existente, rode só estas duas linhas:
alter table public.messages
  add column if not exists reply_to uuid references public.messages (id) on delete set null;
create index if not exists messages_reply_to_idx
  on public.messages (reply_to);

-- Denúncias para a moderação
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid references public.profiles (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  reason text not null,
  status text not null default 'aberta' check (status in ('aberta', 'em-analise', 'resolvida')),
  created_at timestamptz not null default now()
);

-- Bloqueios entre usuários
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- Comunidades iniciais (temas padrão; fácil de trocar depois)
insert into public.communities (slug, name, description, icon) values
  ('games', 'Games', 'Jogos novos, clássicos, coop de fim de semana e aquela fase que ninguém passa sozinho.', '🎮'),
  ('musica', 'Música', 'Playlists, shows, instrumentos e descobertas musicais pra trocar com a galera.', '🎵'),
  ('livros', 'Livros', 'Clube de leitura informal: indicações, resenhas sem spoiler e metas de leitura.', '📚'),
  ('filmes-series', 'Filmes e Séries', 'O que assistir hoje? Comenta episódios, finais e teorias (com aviso de spoiler!).', '🍿'),
  ('esportes', 'Esportes', 'Futebol, corrida, academia e qualquer esporte pra acompanhar ou praticar junto.', '⚽'),
  ('tecnologia', 'Tecnologia', 'Apps, gadgets, programação e curiosidades tech, do básico ao nerd orgulhoso.', '💻')
on conflict (slug) do nothing;

-- Row Level Security: a anon key é pública, quem protege os dados são estas políticas.
alter table public.profiles enable row level security;
alter table public.communities enable row level security;
alter table public.memberships enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;

-- Perfis: qualquer pessoa logada pode ver; cada um só cria/edita o próprio.
create policy "perfis visiveis para logados" on public.profiles
  for select to authenticated using (true);
create policy "criar proprio perfil" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "editar proprio perfil" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Comunidades: leitura pública (landing page), escrita só via painel/admin.
create policy "comunidades publicas" on public.communities
  for select to anon, authenticated using (true);

-- Participações: cada um gerencia as próprias; logados podem ver quem participa.
create policy "ver participacoes" on public.memberships
  for select to authenticated using (true);
create policy "entrar em comunidade" on public.memberships
  for insert to authenticated with check (auth.uid() = user_id);
create policy "sair de comunidade" on public.memberships
  for delete to authenticated using (auth.uid() = user_id);

-- Mensagens: só membros leem e escrevem na comunidade; autor é sempre quem envia.
create policy "membros leem mensagens" on public.messages
  for select to authenticated using (
    exists (select 1 from public.memberships m
            where m.community_id = messages.community_id and m.user_id = auth.uid())
  );
create policy "membros enviam mensagens" on public.messages
  for insert to authenticated with check (
    auth.uid() = author_id
    and exists (select 1 from public.memberships m
                where m.community_id = messages.community_id and m.user_id = auth.uid())
  );
-- Sem update/delete para usuários na v1: remoção é feita pela moderação no painel.

-- Denúncias: usuário cria e vê só as próprias; moderação lê pelo painel (service role).
create policy "criar denuncia" on public.reports
  for insert to authenticated with check (auth.uid() = reporter_id);
create policy "ver proprias denuncias" on public.reports
  for select to authenticated using (auth.uid() = reporter_id);

-- Bloqueios: totalmente privados de quem bloqueou.
create policy "gerenciar proprios bloqueios" on public.blocks
  for all to authenticated
  using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

-- Chat em tempo real: publica inserts de mensagens via Realtime.
alter publication supabase_realtime add table public.messages;

-- Privilégios de acesso via API (as políticas RLS acima filtram as linhas).
grant usage on schema public to anon, authenticated;
grant select on public.communities to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.memberships to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert on public.reports to authenticated;
grant select, insert, update, delete on public.blocks to authenticated;
