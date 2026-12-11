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
