# Backend Pluggy Open Finance (Vercel Grátis) — Aureon

Esta pasta contém o pequeno servidor proxy necessário para o **Aureon** conectar bancos reais via **Pluggy Open Finance** e puxar automaticamente **extratos bancários**, **saldos** e **faturas de cartão de crédito** sem expor seu `Client Secret` no navegador.

## Como publicar em 3 minutos (100% gratuito na Vercel)

1. **Crie sua conta na Pluggy:**
   - Acesse [dashboard.pluggy.ai](https://dashboard.pluggy.ai) e crie uma aplicação.
   - Copie seu `CLIENT_ID` e `CLIENT_SECRET`.

2. **Suba esta pasta na Vercel:**
   - Acesse [vercel.com](https://vercel.com), clique em **Add New → Project** e importe o repositório `zamblma/gestaoderenda`.
   - Em **Root Directory**, selecione **`backend-pluggy`**.

3. **Adicione as Variáveis de Ambiente (Environment Variables) na Vercel:**
   - `PLUGGY_CLIENT_ID` = seu Client ID da Pluggy
   - `PLUGGY_CLIENT_SECRET` = seu Client Secret da Pluggy
   - `ALLOWED_ORIGIN` = `https://zamblma.github.io`
   - Clique em **Deploy**.

4. **Conecte no Aureon:**
   - Copie a URL gerada pela Vercel (ex.: `https://aureon-pluggy.vercel.app`).
   - No Aureon, vá em **Open Finance & CSV** → selecione **Meu Backend / Proxy Próprio** → cole essa URL no campo **Endpoint Base URL** e clique em **Salvar Config**.
   - Clique em **Conectar Banco via Pluggy (Automático)**, escolha seu banco (Santander, Nubank, Itaú, Inter, etc.) e autorize pelo Open Finance.
   - Pronto! O Aureon passa a puxar extratos, cartões e faturas automaticamente (sem duplicar lançamentos).
