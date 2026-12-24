# Roteiro de testes do frontend

Teste manual de ponta a ponta do site rodando no seu PC e apontando para a API em produção no
tvbox: `https://tvbox-casa.tail797678.ts.net`. As seções 1 a 8 levam cerca de 20 minutos; as
seções 9 a 11 (gestão de contas, XLSX → CSV e 2FA), cerca de 40.

> As seções 9 a 11 excluem contas e mudam a forma de entrar. Rode-as contra uma **API local ou de
> homologação** com a versão nova do backend, nunca com contas ou arquivos reais. Use só contas de
> teste e planilhas criadas para o teste.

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

| #   | Passo                                                    | Esperado                                                                        |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 2.1 | **Administração › Convites**: criar com validade de 24 h | O código aparece uma vez, com botão de copiar                                   |
| 2.2 | Criar um segundo convite e revogá-lo                     | Ele sai da lista de ativos (ou aparece como revogado)                           |
| 2.3 | **Usuários**: conferir a lista                           | O `admin` aparece como Administrador; em servidor novo há também Situação e 2FA |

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

| #   | Passo                                                                    | Esperado                                                                  |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 4.1 | Enviar `a.txt`                                                           | Barra de progresso; aparece na lista com tamanho, armazenado e compressão |
| 4.2 | Enviar `b.pdf`                                                           | Aparece na lista; o uso (documentos e bytes) aumenta                      |
| 4.3 | Enviar `a-copia.txt` (mesmo conteúdo de `a.txt`)                         | Aviso **deduplicado**; o espaço armazenado não aumenta                    |
| 4.4 | Baixar `a.txt` e `a-copia.txt`                                           | Arquivos idênticos ao original                                            |
| 4.5 | Excluir `a.txt` (confirmar)                                              | Some da lista; `a-copia.txt` continua baixando normalmente                |
| 4.6 | Com cota padrão de 10, enviar até passar do limite                       | Erro de cota em pt-BR                                                     |
| 4.7 | Copiar a **Referência** de um documento, no computador e no modo celular | O id completo vai para a área de transferência; o botão mostra que copiou |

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

## 9. Gestão de contas (API local ou de homologação)

Crie duas contas descartáveis: `teste1` com dois documentos de **mesmo conteúdo** e um diferente, e
`teste2` com um documento.

| #    | Passo                                                                                  | Esperado                                                                                                                |
| ---- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 9.1  | **Administração › Usuários › Gerenciar** `teste1`                                      | O detalhe abre na mesma página, com foco no apelido; mostra id, criação, papel, situação, 2FA e uso                     |
| 9.2  | Conferir a lista de documentos do detalhe                                              | Referência, tamanho, armazenado e data; os dois iguais marcados como **Conteúdo compartilhado**; nenhum nome de arquivo |
| 9.3  | Comparar uma referência com a tela **Documentos** do `teste1`                          | É o mesmo id                                                                                                            |
| 9.4  | **Voltar aos usuários**                                                                | O foco volta ao botão **Gerenciar** da mesma linha                                                                      |
| 9.5  | **Inativar conta** e cancelar (botão e depois Esc)                                     | Nada muda; o foco volta ao botão                                                                                        |
| 9.6  | **Inativar conta** e confirmar, com o `teste1` logado em outra janela                  | Situação vira **Inativa**; a sessão do `teste1` cai na próxima ação e o login informa conta inativa                     |
| 9.7  | **Ativar conta**                                                                       | O `teste1` entra de novo com a mesma senha e encontra os documentos                                                     |
| 9.8  | Esperar mais de 5 minutos após o login e excluir um dos documentos iguais              | O resumo mostra conta e referência; o site pede a senha (e o código, se o admin usa 2FA) e então exclui uma vez         |
| 9.9  | Repetir o 9.8 e cancelar no pedido de senha                                            | Nada é excluído                                                                                                         |
| 9.10 | Baixar, como `teste1`, a cópia que ficou                                               | Conteúdo intacto                                                                                                        |
| 9.11 | **Excluir conta** do `teste1` com o apelido errado ou com maiúscula trocada            | O botão continua bloqueado                                                                                              |
| 9.12 | Digitar o apelido certo e confirmar com clique duplo                                   | Uma única requisição no DevTools; aparece **Exclusão em andamento** com os arquivos restantes                           |
| 9.13 | Durante a exclusão, deixar o navegador offline por alguns segundos e voltar            | Aviso de que não conseguiu atualizar; o acompanhamento continua sozinho                                                 |
| 9.14 | Aguardar o fim                                                                         | Só então aparece “Conta “teste1” excluída definitivamente.” e a linha some                                              |
| 9.15 | Abrir o detalhe da própria conta e o do admin definido no ambiente                     | Inativar e excluir indisponíveis, com o motivo escrito                                                                  |
| 9.16 | Conferir os documentos do `teste2`                                                     | Continuam baixando normalmente                                                                                          |
| 9.17 | Apontar o site para um backend anterior                                                | A lista mostra só as cotas, sem Situação, 2FA ou **Gerenciar**                                                          |
| 9.18 | Excluir uma conta com vários arquivos e clicar em **Voltar aos usuários** antes do fim | A linha fica **Em exclusão** e some sozinha ao terminar, com o aviso de conclusão                                       |
| 9.19 | Com um segundo admin que tenha um convite ativo, excluir a conta dele                  | Em **Convites**, o convite passa a **Revogado** sem recarregar a página                                                 |

## 10. XLSX → CSV

Monte planilhas de teste: `uma-aba.xlsx`; `varias-abas.xlsx` (três visíveis e uma oculta, com
acentos, vírgulas, aspas, zeros à esquerda como texto e números negativos); `so-ocultas.xlsx`, se
conseguir gerar uma; `com-senha.xlsx`; `formula-sem-valor.xlsx` (gerada por script, sem recalcular).

| #     | Passo                                                                                                              | Esperado                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 10.1  | **Documentos**: enviar `uma-aba.xlsx` e clicar em **Converter**                                                    | Aviso de que o CSV leva uma aba e perde a formatação; sem escolha de aba                        |
| 10.2  | **Converter para CSV** e aguardar                                                                                  | Conclui com o nome final do arquivo e os avisos em português; o XLSX original continua na lista |
| 10.3  | Enviar e converter `varias-abas.xlsx`                                                                              | Pede a aba antes de enfileirar e diz que uma aba oculta fica de fora                            |
| 10.4  | Escolher a segunda aba e baixar o CSV                                                                              | Só as linhas da segunda aba; acentos, vírgulas, aspas, zeros e negativos corretos               |
| 10.5  | **Converter** (avulsa): escolher `varias-abas.xlsx`                                                                | Lista as abas; **Converter** só libera depois da escolha                                        |
| 10.6  | Trocar rapidamente para `uma-aba.xlsx` antes de a leitura terminar                                                 | A leitura anterior é cancelada no DevTools; vale só o último arquivo                            |
| 10.7  | Tentar `com-senha.xlsx`, `formula-sem-valor.xlsx` e `so-ocultas.xlsx`                                              | Cada um explica o motivo e o que fazer                                                          |
| 10.8  | Converter um CSV em XLSX e um DOCX em PDF                                                                          | Continuam funcionando como antes                                                                |
| 10.9  | Na avulsa, escolher `com-senha.xlsx`, remover a senha, salvar no mesmo arquivo e clicar em **Ler as abas de novo** | Avisa que o arquivo mudou no disco e pede para escolher de novo                                 |
| 10.10 | Escolher o mesmo arquivo outra vez                                                                                 | As abas são lidas e a conversão funciona, sem recarregar a página                               |

## 11. Verificação em duas etapas (API local ou de homologação)

Exige o backend com a chave de 2FA e a configuração de novos fatores ligada. Use um autenticador
em um celular de teste. **Não registre em imagem nem em texto** QR, chave, códigos ou senhas.

| #     | Passo                                                                                            | Esperado                                                                          |
| ----- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 11.1  | Entrar com uma conta comum sem 2FA e com lembrete vencido                                        | O lembrete aparece e pode ser adiado; a conta continua utilizável                 |
| 11.2  | Adiar, sair e entrar de novo                                                                     | O lembrete não volta antes do prazo do servidor                                   |
| 11.3  | Ativar o 2FA pelo QR                                                                             | Só ativa depois do primeiro código válido; os códigos de reserva aparecem uma vez |
| 11.4  | Repetir em outra conta com a chave digitada à mão                                                | Mesmo resultado                                                                   |
| 11.5  | Sair e entrar com senha e código                                                                 | Entra; um código errado mostra erro sem abrir o sistema                           |
| 11.6  | Entrar com um código de reserva e tentar usar o mesmo outra vez                                  | O primeiro uso entra; o segundo é recusado                                        |
| 11.7  | Alterar a senha e gerar nova chave de recuperação em **Conta**                                   | Os dois pedem o código                                                            |
| 11.8  | Recuperar a senha com a chave de recuperação do Filebox                                          | A senha muda e o próximo login **ainda pede** o código                            |
| 11.9  | Trocar o autenticador e depois desativar o 2FA em conta opcional                                 | O antigo deixa de funcionar; a desativação pede senha e código                    |
| 11.10 | Com a exigência ligada para contas novas, criar uma conta e fechar a aba no meio da configuração | O próximo login retoma a configuração sem pedir outro convite                     |
| 11.11 | Como admin com 2FA, executar uma ação da seção 9 após 5 minutos                                  | O pedido de confirmação inclui o código                                           |
| 11.12 | Recarregar no meio das etapas e procurar segredos na URL e no armazenamento do navegador         | Nada de senha, código, chave ou desafio; só o token da sessão                     |

## 12. Limpeza

- Como admin, revogue os convites que sobraram.
- Exclua as contas de teste em **Administração › Usuários › Gerenciar › Excluir conta**. Em um
  backend sem gestão de contas, exclua só os documentos; a conta pode ficar.
- Apague as entradas de teste do autenticador e as planilhas geradas.

## Registro

Anote cada passo com ✅ ou ❌. Para cada ❌ registre o que apareceu na tela e, no DevTools ›
Network, o status e o corpo `problem+json` da resposta (campo `code`).
