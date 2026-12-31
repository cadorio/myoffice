# Segurança do MyOffice

## Reportar uma falha

Não abra uma Issue pública para falhas de segurança. Use **Security › Report a vulnerability**
neste repositório (aviso privado do GitHub). Descreva a falha, a versão do MyOffice e o sistema,
e os passos para a reproduzir. Respondemos o mais depressa possível e avisamos quando a correção
for publicada.

## Versões com correções

Só a versão mais recente recebe correções de segurança.

## Como o MyOffice se protege

- **Sem rede:** a interface não faz pedidos à Internet. Só o processo principal liga a servidores
  que o utilizador indica (bases de dados, assistente online), e nunca a página.
- **Janelas isoladas:** sandbox, isolamento de contexto, sem Node na página, sem webviews, sem
  novas janelas nem navegação, política de conteúdo (CSP) restrita e sem ferramentas de
  programador na aplicação instalada.
- **Dispositivos recusados:** câmara, microfone, captura de ecrã, USB, HID, portas série,
  localização, notificações e transferências.
- **Pré-visualização de impressão:** sessão própria, também sem rede; só abre o PDF temporário.
- **Executável protegido (Electron fuses):** sem `ELECTRON_RUN_AS_NODE`, sem `NODE_OPTIONS`, sem
  `--inspect`, código só a partir do `app.asar` e cookies cifrados.
- **Ficheiros abertos:** conteúdo limpo antes de ser mostrado, limites contra arquivos ZIP
  gigantes, macros nunca executadas, CSV exportado sem fórmulas perigosas.
- **Documentos protegidos:** AES-256-GCM com PBKDF2-SHA-256 (600 000 iterações); espera
  crescente entre tentativas de palavra-passe; sem rascunhos por cifrar no disco.
- **Correio:** IMAP e SMTP só com TLS (SSL/TLS ou STARTTLS obrigatório; nunca a palavra-passe em
  claro), palavra-passe no cofre do sistema, HTML das mensagens limpo e isolado, imagens externas
  bloqueadas, ligações que nunca abrem sozinhas (com aviso de texto enganador), destinatários com
  quebras de linha recusados e anexos escolhidos num diálogo do sistema (a página não vê caminhos).
- **Bases de dados:** valores sempre como parâmetros, nomes validados, consultas de leitura
  verificadas e executadas em transações só de leitura; palavras-passe guardadas pelo cofre do
  sistema operativo.
- **Dependências:** `npm audit` em cada alteração (falha com vulnerabilidades críticas) e
  verificação semanal pelo Dependabot.
