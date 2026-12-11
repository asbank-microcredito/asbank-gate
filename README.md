# Gate de pagamento Asbank

Página pública e leve para o cliente pagar a parcela de empréstimo via Pix.
Valor fixo: **R$ 145,00** (configurável). Processamento pela API da Vitrin Digital.

Como funciona:
1. Cliente abre a página, informa nome e CPF (e-mail e celular são opcionais).
2. A página gera o QR Code Pix + copia e cola na hora (API da Vitrin).
3. Quando o Pix cai, a página mostra "Pagamento confirmado" automaticamente.

## Rodar localmente

Requer Node 18+.

```bash
VITRIN_API_KEY=vd_live_sua_chave node server.js
# abre em http://localhost:3000
```

## Publicar (hospedagem)

Qualquer serviço que rode Node serve (Render, Railway, Fly.io, VPS etc.):

1. Envie esta pasta para o serviço (ou conecte o repositório).
2. Comando de start: `npm start`
3. Configure as variáveis de ambiente:
   - `VITRIN_API_KEY` — chave de produção `vd_live_...` da Vitrin
     (painel Vitrin → Conta → Configurações; a chave foi enviada uma única vez
     no e-mail de aprovação — se perdeu, regenere no painel com o PIN).
   - `AMOUNT` — opcional, valor da parcela (padrão `145.00`).
   - `DESCRIPTION` — opcional, descrição da cobrança.
   - `PORT` — a maioria das hospedagens define sozinha.
4. Aponte seu domínio/subdomínio (ex.: `pagar.asbank...`) para o serviço, com HTTPS.

## Segurança

- A chave da API fica **só no servidor** (variável de ambiente), nunca na página.
- O valor é fixo no servidor — o cliente não consegue alterar.
- CPF é validado antes de gerar a cobrança; há limite de tentativas por IP.
- Nunca compartilhe a chave `vd_live_` em chat, e-mail ou código público.
