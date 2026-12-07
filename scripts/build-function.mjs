// Junta cada função e seus módulos compartilhados num arquivo só, para colar
// no editor do painel do Supabase. Uso: npm run build:function
import { readFileSync, writeFileSync } from 'node:fs'

const pasta = 'supabase/functions'

// Cada função e os módulos de _shared que ela usa (na ordem de colagem).
const funcoes = [
  { nome: 'gerenciar-aluno', compartilhados: ['aluno'] },
  { nome: 'videos', compartilhados: ['bunny', 'videos', 'operacoes'] },
  { nome: 'bunny-webhook', compartilhados: ['bunny', 'videos', 'operacoes'] },
]

// Tira os imports (inclusive os de várias linhas) e os "export".
const semImports = (texto) => texto.replace(/^import[\s\S]*?from '[^']*'\n/gm, '')
const semExport = (texto) => texto.replace(/^export /gm, '')

for (const { nome, compartilhados } of funcoes) {
  const principal = readFileSync(`${pasta}/${nome}/index.ts`, 'utf8')
  const importSupabase = principal.match(/^import \{ createClient[^}]*\}.*$/m)?.[0]
  if (!importSupabase) throw new Error(`import do supabase-js não encontrado em ${nome}`)

  const saida = [
    '// ARQUIVO GERADO por `npm run build:function`. Não edite: mude os arquivos',
    '// em supabase/functions/ e gere de novo. Cole tudo no editor do painel.',
    importSupabase,
    '',
    ...compartilhados.flatMap((modulo) => [
      `// ---- _shared/${modulo}.ts ----`,
      semExport(semImports(readFileSync(`${pasta}/_shared/${modulo}.ts`, 'utf8'))).trim(),
      '',
    ]),
    `// ---- ${nome}/index.ts ----`,
    semImports(principal).trim(),
    '',
  ].join('\n')

  writeFileSync(`${pasta}/${nome}/PAINEL.ts`, saida)
  console.log(`Gerado: ${pasta}/${nome}/PAINEL.ts`)
}
