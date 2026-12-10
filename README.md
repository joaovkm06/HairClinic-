# HairClinic

## Desenvolvimento local

1. Copie `.env.example` para `.env` e configure `MONGODB_URI` com uma credencial do MongoDB Atlas.
2. No Atlas, permita o endereço IP da máquina que executa a API.
3. Em um terminal, execute `npm run api`; em outro, `npm run dev`.

O Vite encaminha as chamadas `/api` para `http://127.0.0.1:3001`. As rotas incluem pacientes, agendamentos e `GET /api/health`.

## Deploy na Vercel

A pasta `api/` fornece a Function da API. `vercel.json` encaminha `/api/*` e as rotas da aplicação.

1. Configure `MONGODB_URI` em Production nas variáveis de ambiente do projeto Vercel. `MONGODB_DB` é opcional; o padrão é `hairclinic`.
2. Ative **Vercel Authentication → All Deployments** antes de conectar dados reais de pacientes; a API não tem autenticação própria.
3. As Functions da Vercel usam IPs de saída dinâmicos. Para conectar ao Atlas, a lista de acesso de rede precisa permitir `0.0.0.0/0`. Use uma credencial forte e com permissões limitadas ao banco da aplicação.
4. Execute `npm run build` ou publique pelo CLI da Vercel.

Os dados de agenda e pacientes ficam no Atlas. Prontuários e anexos continuam salvos localmente no navegador.
