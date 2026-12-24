# Filebox Frontend

Cliente web do **Filebox**, armazenamento pessoal de documentos comprimidos e criptografados.
Construído com React, TypeScript (strict) e Vite. O contrato da API (OpenAPI 0.5.0) fica em
`filebox-backend/api/openapi.yaml`.

## Funcionalidades

- Cadastro com código de convite (exibe a chave de recuperação uma única vez), login e logout.
- Recuperação de acesso com a chave de recuperação.
- Documentos: listagem, cota, envio retomável com compactação local e progresso, aviso de
  deduplicação, download via ticket e exclusão com confirmação.
- Conta: troca de senha, geração de nova chave de recuperação e verificação em duas etapas.
- Conversão de arquivos, avulsa ou a partir de um documento, com escolha da aba ao gerar CSV de um XLSX.
- Administração (somente `role == admin`): convites (criar, listar, revogar) e usuários (cota, inativar,
  excluir documento e excluir conta).

O token de acesso fica em `sessionStorage` (nunca em `localStorage`); respostas `401` redirecionam para `/login`.

## Requisitos

- Node.js 20.19+ (ou 22.12+) e npm.

## Configuração

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
```

| Variável            | Descrição                                    | Padrão                  |
| ------------------- | -------------------------------------------- | ----------------------- |
| `VITE_API_BASE_URL` | URL base da API do Filebox, sem barra final. | `http://localhost:8080` |

## Envio de documentos

Em **Documentos**, escolha a compactação antes de selecionar o arquivo.

- **Compactação automática** testa o primeiro bloco de até 4 MiB e usa Zstd se a redução
  ultrapassar 2%. Se o compressor falhar nessa etapa, envia o original.
- **Compactar com Zstd** usa o nível 3 em um Web Worker. Cada bloco gera um quadro
  independente, sem carregar todo o arquivo na memória.
- **Sem compactação local** envia os bytes originais. O servidor continua compactando
  para armazenamento. Arquivos vazios também usam esse modo.

O navegador inicia uma sessão em `/v1/uploads` com nome, tipo e tamanho originais.
Cada parte respeita o limite informado pela API e leva o SHA-256 dos bytes transmitidos.
A finalização envia o SHA-256 do arquivo original para validação antes da gravação.
A conversão avulsa continua usando o envio direto para `/v1/convert`.

O envio continua ao trocar de tela dentro do Filebox e ao ativar ou trocar o autenticador, que
renova a sessão da mesma conta. Sair, trocar de conta, fechar ou recarregar a aba o interrompe.
Use **Pausar** e **Retomar** durante o envio ou **Retomar** após uma falha de rede.
Após recarregar a página, a tela Documentos avisa quais envios foram interrompidos.
Selecione novamente o mesmo arquivo, na mesma aba e conta, para continuar, ou use
**Descartar**.
O navegador recupera o identificador da sessão e a codificação em `sessionStorage`,
consulta o progresso no servidor e reprocessa os blocos locais para calcular o hash.
Só transmite as partes pendentes. A retomada depende de uma sessão ativa no backend
(até 30 minutos de inatividade e sem reiniciar o servidor). Se a sessão já tiver
expirado, o envio recomeça do início. Após um novo login, a retomada continua valendo.
**Cancelar** descarta o progresso local e solicita a exclusão da sessão no servidor.

## Verificação em duas etapas (2FA)

O servidor decide quando pedir ou oferecer o 2FA; nada disso é configurado no frontend. Conforme a
resposta do login, o site abre a sessão, pede o código ou abre a configuração obrigatória. O QR é
gerado no navegador. Senha, chave, códigos e desafio ficam só em memória: recarregar a página no meio
do processo volta à etapa da senha.

Ativar ou trocar o autenticador encerra as sessões da conta e abre outra nesta aba. As requisições
recusadas com `401` nesse intervalo são refeitas com o token novo. Na configuração obrigatória, o menu
fica travado até a pessoa confirmar que guardou os códigos de reserva.

Se a resposta da ativação se perder, ela pode ter valido: não apague a entrada do autenticador. Entre de
novo com a senha e, se o site pedir, o código. Depois gere novos códigos de reserva em **Conta**.

São dois segredos diferentes, e vale guardar ambos fora do celular:

| Segredo                             | Serve para                                         | Não serve para  |
| ----------------------------------- | -------------------------------------------------- | --------------- |
| **Chave de recuperação do Filebox** | Trocar a senha esquecida sem perder os documentos  | Dispensar o 2FA |
| **Códigos de reserva** (dez)        | Entrar uma vez cada, sem o aplicativo autenticador | Trocar a senha  |

Quem perde o aparelho entra com um código de reserva e configura o novo em **Conta**. Sem o aparelho e
sem reservas não há como recuperar o acesso, nem pelo administrador.

## XLSX para CSV

O CSV leva uma aba visível, sem a formatação. O valor das fórmulas é o último salvo na planilha. Textos
que um programa de planilhas poderia executar (iniciados por `=`, `+`, `-` ou `@`) recebem um apóstrofo
na frente. As regras completas estão no README do backend, em **XLSX para CSV**.

## Versões do backend

Publique primeiro o backend e depois este site. O 2FA, a gestão de contas e o XLSX para CSV exigem o
backend v0.5. A liberação do 2FA por fases, a chave do servidor, o backup e a reversão estão em
`docs/OPERACAO.md`, no repositório do backend. Depois que alguém ativar o 2FA, não publique de novo uma
versão do site anterior a ele: ela não sabe pedir o código, e essas contas não conseguiriam entrar.

## Scripts

| Comando             | O que faz                                            |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Servidor de desenvolvimento (Vite).                  |
| `npm run build`     | Verifica tipos e gera `dist/`.                       |
| `npm run preview`   | Serve o build localmente.                            |
| `npm run lint`      | ESLint (flat config).                                |
| `npm run typecheck` | `tsc --noEmit`.                                      |
| `npm test`          | Vitest em modo watch (`-- --run` para uma execução). |
| `npm run format`    | Prettier.                                            |

## CORS

O navegador chama a API diretamente, então o backend precisa liberar a origem do cliente. Em
desenvolvimento, inclua `http://localhost:5173` em `FILEBOX_CORS_ORIGINS` no backend.

## Testes manuais

O roteiro passo a passo contra a API em produção (`https://tvbox-casa.tail797678.ts.net`) está em
[`docs/ROTEIRO-DE-TESTES.md`](docs/ROTEIRO-DE-TESTES.md).

## CI/CD (GitHub Actions)

| Workflow                                     | Quando                       | O que faz                                                               |
| -------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------- |
| [`ci.yml`](.github/workflows/ci.yml)         | push na `main`, PR           | Prettier, ESLint, `tsc`, Vitest e build; publica o `dist` como artefato |
| [`deploy.yml`](.github/workflows/deploy.yml) | push na `main`, tag `vX.Y.Z` | Produção na Vercel (opcional) e GitHub Release com `dist.zip` nas tags  |

Para ligar o deploy na Vercel: crie o projeto na Vercel, depois cadastre os secrets
`VERCEL_TOKEN`, `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` (de `.vercel/project.json` após
`npx vercel link`) e a variável de repositório `VERCEL_DEPLOY=true`. `VITE_API_BASE_URL` pode ser
sobrescrita pela variável de repositório de mesmo nome (padrão: a URL do tvbox).

## Deploy na Vercel

1. Importe o repositório na Vercel (preset Vite: build `npm run build`, saída `dist`).
2. Defina `VITE_API_BASE_URL` com a URL pública (HTTPS) da API.
3. `vercel.json` já reescreve todas as rotas para `index.html` (SPA).
4. **No backend, adicione a origem do site (ex.: `https://filebox.vercel.app`) em
   `FILEBOX_CORS_ORIGINS`**; sem isso o navegador bloqueia as requisições.

Observação: a variável `VITE_API_BASE_URL` é embutida no build; altere-a e faça um novo deploy.
