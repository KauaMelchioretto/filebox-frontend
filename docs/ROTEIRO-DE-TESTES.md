# Roteiro de testes do frontend

Teste manual de ponta a ponta do site rodando no seu PC e apontando para a API em produção no
tvbox: `https://tvbox-casa.tail797678.ts.net`. Leva cerca de 20 minutos.

> O backend em produção libera CORS só para `http://localhost:5173` e `http://127.0.0.1:5173`.
> Use exatamente essa porta (é o padrão do `npm run dev`). Outra origem é bloqueada pelo navegador.

## 0. Preparação

```powershell
cd D:\compsteam\filebox-frontend
npm install
Set-Content .env.local "VITE_API_BASE_URL=https://tvbox-casa.tail797678.ts.net"
npm run dev
```

Abra <http://localhost:5173>. Para ler a senha do admin, que fica só no tvbox:

```powershell
ssh compsteam@192.168.0.3 "grep ADMIN_ ~/filebox/.env"
```

Separe dois arquivos pequenos (ex.: `a.txt` e `b.pdf`) e uma cópia idêntica de `a.txt` com outro
nome (ex.: `a-copia.txt`).

Use duas janelas: uma normal (admin) e uma anônima (usuário comum). O token fica no
`sessionStorage`, então cada janela tem a sua sessão.

## 1. Admin: login e conta

| #   | Passo                                          | Esperado                                                                    |
| --- | ---------------------------------------------- | --------------------------------------------------------------------------- |
| 1.1 | Entrar com `admin` e uma senha errada          | Mensagem de credenciais inválidas em pt-BR                                  |
| 1.2 | Errar a senha 5 vezes seguidas                 | Aviso de muitas tentativas, com tempo de espera                             |
| 1.3 | Esperar ~1 minuto e entrar com a senha correta | Vai para **Documentos**; o menu mostra **Administração**                    |
| 1.4 | **Conta › Chave de recuperação** com a senha   | A chave aparece uma vez; copie e guarde (o admin do warmup nasce sem chave) |

## 2. Admin: convites e cotas

| #   | Passo                                                    | Esperado                                              |
| --- | -------------------------------------------------------- | ----------------------------------------------------- |
| 2.1 | **Administração › Convites**: criar com validade de 24 h | O código aparece uma vez, com botão de copiar         |
| 2.2 | Criar um segundo convite e revogá-lo                     | Ele sai da lista de ativos (ou aparece como revogado) |
| 2.3 | **Usuários**: conferir a lista                           | Só o `admin`, com `role` admin                        |

## 3. Usuário comum: cadastro (janela anônima)

| #   | Passo                                                                | Esperado                                              |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| 3.1 | **Criar conta** sem convite ou com o convite revogado                | Erro de convite inválido                              |
| 3.2 | Senha com menos de 8 caracteres                                      | Erro de validação                                     |
| 3.3 | Cadastro com apelido `teste1`, senha válida e o convite do passo 2.1 | Mostra a **chave de recuperação** com aviso; copie    |
| 3.4 | Tentar usar o mesmo convite de novo com outro apelido                | Erro de convite inválido (uso único)                  |
| 3.5 | Entrar como `teste1`                                                 | Vai para **Documentos**, sem o menu **Administração** |
| 3.6 | Abrir `http://localhost:5173/admin` à mão                            | Redireciona para **Documentos**                       |

## 4. Documentos

| #   | Passo                                              | Esperado                                                                  |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| 4.1 | Enviar `a.txt`                                     | Barra de progresso; aparece na lista com tamanho, armazenado e compressão |
| 4.2 | Enviar `b.pdf`                                     | Aparece na lista; o uso (documentos e bytes) aumenta                      |
| 4.3 | Enviar `a-copia.txt` (mesmo conteúdo de `a.txt`)   | Aviso **deduplicado**; o espaço armazenado não aumenta                    |
| 4.4 | Baixar `a.txt` e `a-copia.txt`                     | Arquivos idênticos ao original                                            |
| 4.5 | Excluir `a.txt` (confirmar)                        | Some da lista; `a-copia.txt` continua baixando normalmente                |
| 4.6 | Com cota padrão de 10, enviar até passar do limite | Erro de cota em pt-BR                                                     |

## 5. Isolamento entre usuários

| #   | Passo                                                                    | Esperado                                                    |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| 5.1 | Na janela do admin, abrir **Documentos**                                 | Não aparece nenhum arquivo do `teste1`                      |
| 5.2 | **Administração › Usuários**: `teste1` aparece com o total de documentos | Contagem correta                                            |
| 5.3 | Definir `max_documents` = 3 para `teste1` e salvar                       | Na janela do `teste1`, um novo upload acima de 3 é recusado |
| 5.4 | Limpar o campo (volta ao padrão)                                         | Upload liberado de novo até 10                              |

## 6. Troca de senha

| #   | Passo                                                                     | Esperado                                                        |
| --- | ------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 6.1 | Logar `teste1` também numa segunda janela anônima (ou em outro navegador) | Duas sessões ativas                                             |
| 6.2 | Na primeira: **Conta › Alterar senha** com a senha atual errada           | Erro de credenciais                                             |
| 6.3 | Trocar com a senha atual correta                                          | Sucesso; continua logado                                        |
| 6.4 | Na segunda sessão, recarregar                                             | Volta para o login (outras sessões revogadas)                   |
| 6.5 | Sair e entrar com a senha antiga, depois com a nova                       | A antiga falha e a nova funciona; documentos baixam normalmente |

## 7. Recuperação de acesso

| #   | Passo                                              | Esperado                                                   |
| --- | -------------------------------------------------- | ---------------------------------------------------------- |
| 7.1 | Sair. **Esqueci minha senha** com uma chave errada | Erro de credenciais                                        |
| 7.2 | Usar a chave do passo 3.3 e uma nova senha         | Sucesso; mostra uma **nova** chave de recuperação (guarde) |
| 7.3 | Repetir a recuperação com a chave **antiga**       | Falha (a chave foi trocada)                                |
| 7.4 | Entrar com a nova senha e baixar `a-copia.txt`     | Conteúdo intacto: a recuperação não perde documentos       |

## 8. Sessão e erros

| #   | Passo                                                                         | Esperado                                                    |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 8.1 | Fechar a aba e abrir de novo                                                  | Pede login (token em `sessionStorage`)                      |
| 8.2 | No DevTools › Application, apagar o token e clicar em algo                    | Volta ao login, sem tela quebrada                           |
| 8.3 | Reiniciar o container no tvbox (`sudo docker restart filebox-filebox-1`)      | Próxima ação volta ao login (sessões só existem na memória) |
| 8.4 | Clicar várias vezes seguidas em login com senha errada, por mais de 1 minuto  | Limite por IP (`429`) com mensagem amigável                 |
| 8.5 | Testar em tela estreita (DevTools › modo celular) e no tema escuro do sistema | Layout legível nos dois                                     |

## 9. Limpeza

- Como admin, revogue os convites que sobraram.
- Exclua os documentos do `teste1`. Ainda não há exclusão de usuários pela API; a conta pode
  ficar.

## Registro

Anote cada passo com ✅ ou ❌. Para cada ❌ registre o que apareceu na tela e, no DevTools ›
Network, o status e o corpo `problem+json` da resposta (campo `code`).
