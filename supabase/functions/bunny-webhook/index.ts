// Edge Function bunny-webhook (issue 12): aviso do Bunny quando um vídeo muda de estado.
// Roda SEM login (verify_jwt desligado: o Bunny não tem token do Supabase). A URL
// leva um segredo (?k=, comparado com BUNNY_WEBHOOK_SECRET); sem ele nada acontece.
// Mesmo com ele, o corpo é tratado só como AVISO: dele sai apenas qual vídeo olhar. O estado real
// vem da API do Bunny e as regras (limites, apagar) são as mesmas da função `videos`.
// Responde sempre 200, curto e genérico, sem revelar nada.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3'
import { criarBunny } from '../_shared/bunny.ts'
import { processarWebhook } from '../_shared/operacoes.ts'
import { BIBLIOTECAS, type Biblioteca } from '../_shared/videos.ts'

const ok = () => new Response('ok', { status: 200, headers: { 'Cache-Control': 'no-store' } })

Deno.serve(async (req) => {
  try {
    if (req.method === 'POST') {
      // O segredo vem na URL (?k=): sem ele, ou sem o secret configurado, não faz nada.
      await processarWebhook({
        k: new URL(req.url).searchParams.get('k'),
        esperado: Deno.env.get('BUNNY_WEBHOOK_SECRET'),
        lerCorpo: () => req.json().catch(() => null),
        criarAdmin: () => {
          const url = Deno.env.get('SUPABASE_URL')
          const servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
          if (!url || !servico) return null
          const admin: SupabaseClient = createClient(url, servico, {
            auth: { persistSession: false, autoRefreshToken: false },
          })
          return admin
        },
        abrir: (nome: Biblioteca) => {
          const lib = BIBLIOTECAS[nome]
          const chave = Deno.env.get(lib.segredoChave)
          return chave ? criarBunny(fetch, lib.id, chave) : null
        },
      })
    }
  } catch {
    // Erros ficam só aqui: quem chama nunca vê detalhes.
  }
  return ok()
})
