# Filebox Frontend

Cliente web do **Filebox**, armazenamento pessoal de documentos comprimidos e criptografados.
Construído com React, TypeScript (strict) e Vite. O contrato da API (OpenAPI 0.3.0) fica em
`filebox-backend/api/openapi.yaml`.

## Funcionalidades

- Cadastro com código de convite (exibe a chave de recuperação uma única vez), login e logout.
- Recuperação de acesso com a chave de recuperação.
- Documentos: listagem (tamanho, tamanho armazenado, compressão, data), uso e cota, envio com
  barra de progresso (aviso de "deduplicado"), download via ticket e exclusão com confirmação.
- Conta: troca de senha e geração de nova chave de recuperação.
- Administração (somente `role == admin`): convites (criar, listar, revogar) e usuários (cota de documentos).

O token de acesso fica em `sessionStorage` (nunca em `localStorage`); respostas `401` redirecionam para `/login`.

## Requisitos

- Node.js 20.19+ (ou 22.12+) e npm.

## Configuração

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
```

| Variável            | Descrição                                      | Padrão                  |
| ------------------- | ---------------------------------------------- | ----------------------- |
| `VITE_API_BASE_URL` | URL base da API do Filebox, sem barra final.   | `http://localhost:8080` |

## Scripts

| Comando             | O que faz                                  |
| ------------------- | ------------------------------------------ |
| `npm run dev`       | Servidor de desenvolvimento (Vite).        |
| `npm run build`     | Verifica tipos e gera `dist/`.             |
| `npm run preview`   | Serve o build localmente.                  |
| `npm run lint`      | ESLint (flat config).                      |
| `npm run typecheck` | `tsc --noEmit`.                            |
| `npm test`          | Vitest em modo watch (`-- --run` para uma execução). |
| `npm run format`    | Prettier.                                  |

## CORS

O navegador chama a API diretamente, então o backend precisa liberar a origem do cliente. Em
desenvolvimento, inclua `http://localhost:5173` em `FILEBOX_CORS_ORIGINS` no backend.

## Deploy na Vercel

1. Importe o repositório na Vercel (preset Vite: build `npm run build`, saída `dist`).
2. Defina `VITE_API_BASE_URL` com a URL pública (HTTPS) da API.
3. `vercel.json` já reescreve todas as rotas para `index.html` (SPA).
4. **No backend, adicione a origem do site (ex.: `https://filebox.vercel.app`) em
   `FILEBOX_CORS_ORIGINS`**; sem isso o navegador bloqueia as requisições.

Observação: a variável `VITE_API_BASE_URL` é embutida no build; altere-a e faça um novo deploy.
