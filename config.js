// Configuração do Supabase.
// Enquanto SUPABASE_URL e SUPABASE_ANON_KEY estiverem vazios, o site roda em MODO DEMO
// (dados de exemplo no navegador). Para ir ao ar, preencha com os dados do seu projeto
// Supabase (Settings > API). A anon key é pública por design; a segurança vem das
// políticas de Row Level Security do schema.sql. Nunca coloque a service_role key aqui.
window.CHEGA_MAIS_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: ""
};
