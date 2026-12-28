# Consulta de números — Riffas

Página simples onde o participante digita o nome (completo ou só o primeiro) e vê os números que comprou.
Se o nome digitado bater com mais de um comprador, a página lista os nomes para ele escolher o seu.

## Como funciona

1. O GitHub Actions roda `scripts/fetch.mjs` a cada 15 min, lê os pedidos da rifa na API da Riffas com o seu token de produtor e gera `site/data.json` **só com nome + números** (e-mail e telefone nunca saem da API).
2. O workflow publica a pasta `site/` no GitHub Pages. O `data.json` não é commitado no repositório.

## Configuração (uma vez)

1. Crie o repositório no GitHub e envie estes arquivos (branch `main`).
2. **Settings → Pages → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions**:
   - Secret `RIFFAS_TOKEN`: seu token de produtor (veja abaixo).
   - Variable `RAFFLE_ID`: `01a217ba-9e0f-7345-b87d-de5aca87a19b`
   - Variable `RAFFLE_TITLE` (opcional): `Caixa de som JBL — consulte seus números`
4. **Actions → Atualizar e publicar consulta → Run workflow**. O link do site aparece no resumo da execução.

### Onde pegar o token

Logado em app.riffas.com.br, abra o DevTools (F12) → **Application → Local Storage → https://app.riffas.com.br → `riffas-auth`** e copie o valor de `state.token`.
Se o token expirar (o workflow falha com erro 401), repita e atualize o secret.

## Rodar localmente

```bash
RIFFAS_TOKEN=... RAFFLE_ID=01a217ba-... DEBUG=1 node scripts/fetch.mjs
npx serve site
```

Se o log disser "0 compradores", rode com `DEBUG=1`: ele mostra as chaves e os status dos pedidos para ajustar `PAID_STATUSES` ou o mapeamento de campos em `fetch.mjs`.

## Privacidade

A página é pública e expõe nome + números dos compradores. Vale informar isso no regulamento da rifa (LGPD), ou trocar a exibição por iniciais / nome parcial se preferir.

## Mapa de números com atletas (`mapa.html`)

Mostra todos os números da rifa; nos **vendidos** qualquer pessoa pode selecionar vários e atribuir o atleta responsável — o número passa a mostrar as iniciais do atleta.

- As atribuições ficam em `data/atletas.json` neste repositório (cada alteração vira um commit, então dá para ver o histórico e desfazer).
- A página não grava direto no GitHub: ela chama um **Cloudflare Worker** (`worker/worker.js`) que guarda o token do GitHub em segredo e só aceita números vendidos.
- A lista de atletas e a meta de números por atleta (35) ficam em `site/lista.json`; o Worker só aceita nomes dessa lista.
- As vendas são sincronizadas a cada 15 minutos por um Cron Trigger do Worker (`*/15 * * * *`), que dispara o workflow no GitHub.
- Número com atleta fica travado: a página não deixa selecionar e o Worker recusa a troca. Para corrigir, edite `data/atletas.json` no GitHub e apague a linha do número.

### Configuração
1. Token do GitHub: Settings → Developer settings → Fine-grained tokens → acesso só a `fredsoaresr/rifa`, permissão **Contents: Read and write**.
2. Cloudflare → Workers & Pages → Create → Worker → Deploy → **Edit code**: cole `worker/worker.js` → Deploy.
3. No Worker → Settings → Variables and Secrets:
   - `GH_TOKEN` (Secret) = token do passo 1
   - `GH_REPO` = `fredsoaresr/rifa`
   - `DATA_URL` = `https://fredsoaresr.github.io/rifa/data.json`
   - `ALLOWED_ORIGIN` = `https://fredsoaresr.github.io`
4. No GitHub, variável de Actions `WORKER_URL` = endereço do Worker (ex.: `https://rifa-atletas.SEU-USUARIO.workers.dev`) e rode o workflow.
