# HairClinic

## API local com MongoDB Atlas

1. Copie `.env.example` para `.env` e substitua a `MONGODB_URI` pela connection string do seu cluster Atlas.
2. No Atlas, permita o endereço IP da máquina que executará a API e crie um usuário de banco de dados.
3. Em um terminal, execute `npm run api`.
4. Em outro terminal, execute `npm run dev`.

A API fica em `http://127.0.0.1:3001`; durante o desenvolvimento, o Vite encaminha `/api` para ela. Rotas disponíveis:

- `GET /api/health`
- `GET /api/appointments` e `GET /api/appointments?month=AAAA-MM`
- `POST /api/appointments`, `PUT /api/appointments/:id`, `DELETE /api/appointments/:id`
- `GET /api/patients`, `POST /api/patients`, `PUT /api/patients/:id`, `DELETE /api/patients/:id`

O app mantém os dados de agenda e pacientes no Atlas. Os prontuários e anexos continuam salvos localmente no navegador.

Antes de publicar a API para acesso pela internet, adicione autenticação e restrinja quem pode acessar dados de pacientes.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
