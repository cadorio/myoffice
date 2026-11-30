# IA online do MyOffice

A IA online é **opcional** e vem desligada. Sem ela, o Assistente local continua a funcionar sem Internet.

## Como funciona

```
MyOffice (PC)  →  servidor de IA (server/gateway.js)  →  fornecedor do modelo
                  · contas e créditos                    · Xiaomi MiMo (planos Grátis e Pessoal)
                  · limite de pedidos por minuto          · fornecedor europeu (plano Empresa)
                  · teto de gastos do mês
```

- A chave do fornecedor fica **só no servidor**, nunca na aplicação.
- O servidor **não guarda o texto dos pedidos**; guarda apenas a contagem de créditos e o gasto do mês.
- No PC, a chave da conta do utilizador fica encriptada pelo Windows.

## Precisão

O modelo não trabalha sozinho:

1. **Contas** (percentagens, IVA, datas) são feitas pelo MyOffice e não gastam créditos.
2. **Factos calculados pelo MyOffice** (totais, médias, máximos, endereços reais das células, guias da documentação) vão no pedido, e o modelo só os explica.
3. **Respostas em JSON** com formato fixo.
4. **Validação** de cada resposta:
   - fórmulas verificadas pelo motor das Folhas (sem `#NOME?`, `#REF!` ou erros de sintaxe; com a folha aberta, o resultado é calculado e mostrado);
   - na revisão de texto, só ficam sugestões cuja citação existe mesmo no documento;
   - na análise de dados, frases com números que não estão nos dados são descartadas.
5. Se a resposta falhar a validação, o modelo recebe o erro e tenta **uma vez** mais. Se voltar a falhar, responde o **Assistente local**, com aviso.
6. O texto final passa para **português de Portugal** (ficheiro, ecrã, utilizador, guardar…).

## Planos e créditos

| Plano | Créditos por mês | Fornecedor |
| --- | --- | --- |
| Grátis | 50 | Xiaomi |
| Pessoal | 1 000 | Xiaomi |
| Empresa | 2 000 | Fornecedor europeu (com DPA) |

1 pedido rápido = 1 crédito; modo Avançado = 3 créditos. Pedidos grandes gastam 1 crédito (ou 3) por cada ~4 000 tokens.

## Pôr o servidor a funcionar

Requer Node.js 22. Num servidor na UE:

```bash
export ADMIN_TOKEN="uma-frase-longa-e-secreta"
export XIAOMI_BASE_URL="https://…/v1"          # endereço da API compatível com OpenAI
export XIAOMI_API_KEY="…"                      # nunca no código nem no Git
export EU_BASE_URL="https://…/v1" EU_API_KEY="…" EU_MODEL_FLASH="…" EU_MODEL_PRO="…"
export MONTHLY_SPEND_CAP_USD=30 RATE_LIMIT_RPM=100
npm run server
```

Ponha-o atrás de HTTPS (por exemplo com Caddy ou nginx). A aplicação só aceita servidores `https://` (ou `http://localhost` para testes).

**Criar uma conta** (a chave aparece uma só vez):

```bash
curl -s -X POST https://ia.exemplo.pt/admin/accounts \
  -H "authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"plan":"personal","name":"Cliente"}'
```

**Créditos extra:** `POST /admin/credits` com `{"id":"…","credits":1000}`. **Consumo:** `GET /admin/usage`.

## Na aplicação

Assistente › **IA online…**: endereço do servidor, chave da conta, modelo (Rápido ou Avançado) e **Testar ligação**. Cada resposta indica se veio da IA online (e quantos créditos gastou) ou do assistente local.

## Empresas: desligar a IA online

Crie `politicas.json` na pasta de instalação do MyOffice:

```json
{ "iaOnline": false }
```

A IA online fica bloqueada nesse computador; o assistente local continua disponível.
