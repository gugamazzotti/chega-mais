# 👋 Chega Mais

Site de **busca de amizade** (explicitamente **não** é namoro/relacionamento):
qualquer pessoa pode criar conta, montar um perfil, entrar em comunidades por
tema e conversar com outras pessoas naquela comunidade sobre o assunto — e
conhecer gente dessa forma, sem a pressão de puxar papo do nada.

## O que já funciona nesta v1

- Landing page em português explicando a proposta (amizade pelo interesse)
- Cadastro/login com e-mail e senha (Supabase Auth)
- Perfil: nome de exibição, bio, interesses e cidade opcional
- Comunidades por tema — padrão inicial: 🎮 Games, 🎵 Música, 📚 Livros,
  🍿 Filmes e Séries, ⚽ Esportes, 💻 Tecnologia (fácil de trocar no `schema.sql`)
- Entrar/sair de comunidades
- Chat dentro da comunidade, pronto para tempo real (Supabase Realtime)
- **Sem mensagem privada na v1** — conversa só na comunidade, mais seguro pra começar
- Regras da casa ("amizade, não namoro") + botões de **bloquear** e **denunciar**
- **Modo demo**: sem configuração, o site roda com dados de exemplo no navegador,
  claramente sinalizado, pra clicar e testar tudo localmente

## Arquitetura

Frontend estático (HTML/CSS/JS, sem build) + [Supabase](https://supabase.com)
(Auth, Postgres com Row Level Security e Realtime). Hospedagem escolhida para
a v1: **GitHub Pages** a partir do repositório público `chega-mais` (Vercel ou
Netlify também funcionam). Os planos gratuitos seguram bem o começo; confira
os limites atuais antes de lançar.

| Arquivo | O que é |
| --- | --- |
| `index.html` | Página inicial (hero, como funciona, destaques) |
| `comunidades.html` | Lista de comunidades com busca, contadores, entrar/sair |
| `comunidade.html?id=...` | Chat de uma comunidade (respostas a mensagens, quebra-gelos) |
| `entrar.html` | Login/cadastro e conta |
| `perfil.html` | Edição do perfil |
| `regras.html` | Regras da casa |
| `styles.css` | Visual |
| `app.js` | Lógica: demo, auth, perfil, comunidades, chat, bloquear/denunciar |
| `config.js` | Suas chaves públicas do Supabase (vazio = modo demo) |
| `config.example.js` | Modelo de configuração |
| `schema.sql` | Tabelas, políticas de segurança (RLS) e comunidades iniciais |

## Testar agora (modo demo)

Na pasta do projeto:

```bash
python3 -m http.server 8000
```

Abra <http://localhost:8000> e clique em **"Testar a demo agora"**. Dá pra
criar perfil, entrar nas comunidades, conversar (a "Lu" responde 😄), bloquear
e denunciar. Tudo fica salvo só no seu navegador.

## Colocar no ar (passo a passo)

Você vai precisar de contas suas (gratuitas pra começar) no GitHub (para o
repositório público e o GitHub Pages) e no Supabase. Ninguém além de você
deve ter as senhas dessas contas.

1. **Supabase**: crie um projeto em <https://supabase.com>. Guarde a senha do
   banco num lugar seguro.
2. **Banco**: no painel do projeto, abra **SQL Editor**, cole todo o conteúdo
   de `schema.sql` e clique em **Run**. Isso cria as tabelas, as políticas de
   segurança e as 6 comunidades iniciais.
3. **Tempo real**: em **Database > Replication**, ative a replicação da tabela
   `messages` para o chat atualizar ao vivo.
4. **Chaves**: em **Settings > API**, copie a **Project URL** e a **anon key**
   e cole em `config.js`. A anon key é pública por design — a proteção vem das
   políticas RLS. **Nunca** coloque a `service_role` key no site.
5. **Login**: em **Authentication > Providers**, deixe **Email** ativado.
   Em **Authentication > URL Configuration**, cadastre o endereço final do
   site para os links de confirmação de e-mail funcionarem.
6. **Deploy (GitHub Pages)**: os arquivos desta pasta vão para a **raiz** do
   repositório público `chega-mais` (o `index.html` precisa ficar na raiz,
   não dentro de uma subpasta). Em **Settings > Pages**, escolha
   **Deploy from a branch**, branch `main`, pasta `/ (root)`, e salve. Em
   alguns minutos o site fica em
   `https://gugamazzotti.github.io/chega-mais/`. Sem comando de build — é
   site estático. Enquanto o `config.js` estiver vazio, essa versão pública
   roda em **modo demo**; ela só vira cadastro/conversa de verdade depois
   dos passos 1–5 acima, com as chaves públicas coladas no `config.js`.
7. **Teste de ponta a ponta**: crie uma conta de verdade, confirme o e-mail,
   monte o perfil, entre numa comunidade e mande uma mensagem. Abra em outro
   navegador/conta e confira se a mensagem aparece em tempo real.

## Antes de abrir pro público (importante)

- **Moderação**: alguém precisa olhar as denúncias (tabela `reports` no painel
  do Supabase) e remover mensagens/contas que quebrarem as regras. Defina quem
  faz isso e com que frequência antes de divulgar o site.
- **Idade mínima**: decida e deixe claro nos termos (ex.: só maiores de 18).
  Site de conhecer pessoas exige esse cuidado.
- **Privacidade / LGPD**: publique uma política de privacidade simples dizendo
  quais dados são coletados (e-mail, perfil, mensagens), para quê, e como a
  pessoa pode pedir exclusão da conta e dos dados. Colete o mínimo necessário.
- **Termos de uso**: regras da casa já estão na página; formalize num texto de
  termos com as consequências (remoção de conteúdo e banimento).
- **Segurança**: ative autenticação de dois fatores nas suas contas de
  Supabase e hospedagem. Revise as políticas RLS se mudar o schema.
- **Domínio** (opcional): um domínio próprio passa mais confiança que o
  subdomínio gratuito da hospedagem.

## Próximos passos sugeridos (depois da v1 no ar)

- Página pública de perfil e busca de pessoas por interesse
- Criação de comunidades pelos usuários (com aprovação da moderação)
- Notificações de novas mensagens
- Mensagem privada — só com bloqueio/denúncia maduros e consentimento mútuo
  (ex.: os dois precisam aceitar antes de abrir a conversa)
