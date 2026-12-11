// Gate de pagamento Asbank — parcela fixa via Pix (API Vitrin Digital)
// Node 18+ sem dependencias. Rode com: VITRIN_API_KEY=vd_live_xxx node server.js
const http = require('http');

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.VITRIN_API_KEY;
const AMOUNT = process.env.AMOUNT || '145.00'; // valor fixo da parcela (R$)
const DESCRIPTION = process.env.DESCRIPTION || 'Parcela de empréstimo - Asbank';
const API = 'https://api.vitrin.digital/api/v1';

if (!API_KEY) {
  console.error('Defina VITRIN_API_KEY (chave vd_live_ da Vitrin) nas variaveis de ambiente.');
  process.exit(1);
}

async function vitrin(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.detail || `Vitrin respondeu ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function validCpf(cpf) {
  cpf = String(cpf || '').replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const check = (sum * 10) % 11 % 10;
    if (check !== Number(cpf[len])) return false;
  }
  return true;
}

// Rate limit simples por IP: 10 cobrancas a cada 10 minutos
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 10;
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const PAGE = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Asbank — Pagar parcela</title>
<style>
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#0b1220; color:#e8edf5;
         display:flex; min-height:100vh; align-items:center; justify-content:center; padding:16px; }
  .card { background:#121c30; border:1px solid #22314f; border-radius:16px; padding:28px; width:100%; max-width:420px; }
  h1 { margin:0 0 4px; font-size:24px; } .sub { color:#93a4c0; margin:0 0 20px; font-size:14px; }
  .valor { font-size:34px; font-weight:700; margin:8px 0 20px; } .valor small { font-size:14px; color:#93a4c0; font-weight:400; }
  label { display:block; font-size:13px; color:#93a4c0; margin:14px 0 6px; }
  input { width:100%; padding:12px; border-radius:10px; border:1px solid #2b3d5f; background:#0b1220; color:#e8edf5; font-size:16px; }
  button { width:100%; margin-top:22px; padding:14px; border:0; border-radius:10px; background:#16a34a; color:#fff;
           font-size:16px; font-weight:600; cursor:pointer; }
  button:disabled { opacity:.55; cursor:wait; }
  .erro { color:#f87171; font-size:14px; margin-top:14px; min-height:18px; }
  .qr { text-align:center; } .qr img { width:240px; height:240px; background:#fff; border-radius:12px; padding:8px; }
  .copia { word-break:break-all; background:#0b1220; border:1px solid #2b3d5f; border-radius:10px; padding:10px; font-size:12px; margin-top:14px; }
  .status { text-align:center; color:#93a4c0; margin-top:16px; font-size:14px; }
  .ok { text-align:center; } .ok .big { font-size:52px; }
  .hidden { display:none; }
</style>
</head>
<body>
<div class="card">
  <div id="form">
    <h1>Asbank</h1>
    <p class="sub">Pagamento da parcela de empréstimo via Pix</p>
    <div class="valor">R$ ${Number(AMOUNT).toFixed(2).replace('.', ',')} <small>valor fixo</small></div>
    <label for="nome">Nome completo</label>
    <input id="nome" autocomplete="name" placeholder="Seu nome">
    <label for="cpf">CPF</label>
    <input id="cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00">
    <label for="email">E-mail (opcional)</label>
    <input id="email" type="email" autocomplete="email" placeholder="voce@email.com">
    <label for="cel">Celular / WhatsApp (opcional)</label>
    <input id="cel" inputmode="tel" autocomplete="tel" placeholder="(00) 90000-0000">
    <button id="gerar">Gerar Pix</button>
    <div class="erro" id="erro"></div>
  </div>
  <div id="pagamento" class="hidden">
    <h1>Pague com Pix</h1>
    <p class="sub">Escaneie o QR Code no app do seu banco ou use o copia e cola.</p>
    <div class="qr"><img id="qrimg" alt="QR Code Pix"></div>
    <div class="copia" id="copiacola"></div>
    <button id="copiar">Copiar código Pix</button>
    <div class="status" id="status">Aguardando pagamento…</div>
  </div>
  <div id="sucesso" class="hidden ok">
    <div class="big">✅</div>
    <h1>Pagamento confirmado</h1>
    <p class="sub">Sua parcela foi paga. Obrigado!</p>
  </div>
</div>
<script>
const $ = (id) => document.getElementById(id);
let timer = null;
$('gerar').onclick = async () => {
  $('erro').textContent = '';
  $('gerar').disabled = true;
  $('gerar').textContent = 'Gerando…';
  try {
    const r = await fetch('/api/charge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('nome').value, cpf: $('cpf').value, email: $('email').value, phone: $('cel').value }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Não foi possível gerar o Pix. Tente de novo.');
    $('qrimg').src = d.qr_code.startsWith('data:') ? d.qr_code : 'data:image/png;base64,' + d.qr_code;
    $('copiacola').textContent = d.copy_paste;
    $('form').classList.add('hidden');
    $('pagamento').classList.remove('hidden');
    timer = setInterval(async () => {
      try {
        const s = await (await fetch('/api/status/' + encodeURIComponent(d.payment_id))).json();
        if (['received','paid','confirmed','approved'].includes(String(s.status).toLowerCase())) {
          clearInterval(timer);
          $('pagamento').classList.add('hidden');
          $('sucesso').classList.remove('hidden');
        }
      } catch (e) { /* segue tentando */ }
    }, 4000);
  } catch (e) {
    $('erro').textContent = e.message;
    $('gerar').disabled = false;
    $('gerar').textContent = 'Gerar Pix';
  }
};
$('copiar').onclick = async () => {
  await navigator.clipboard.writeText($('copiacola').textContent);
  $('copiar').textContent = 'Código copiado!';
  setTimeout(() => $('copiar').textContent = 'Copiar código Pix', 2000);
};
</script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(PAGE);
  }

  if (req.method === 'POST' && url.pathname === '/api/charge') {
    if (rateLimited(req.socket.remoteAddress)) {
      return sendJson(res, 429, { error: 'Muitas tentativas. Aguarde alguns minutos.' });
    }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { name, cpf, email, phone } = JSON.parse(body || '{}');
        if (!name || String(name).trim().length < 3) {
          return sendJson(res, 400, { error: 'Informe seu nome completo.' });
        }
        if (!validCpf(cpf)) {
          return sendJson(res, 400, { error: 'CPF inválido. Confira e tente de novo.' });
        }
        const customer = await vitrin('/customers/', {
          method: 'POST',
          body: JSON.stringify({
            name: String(name).trim(),
            cpf_cnpj: String(cpf).replace(/\D/g, ''),
            ...(email ? { email: String(email).trim() } : {}),
            ...(phone ? { phone: String(phone).replace(/\D/g, '') } : {}),
          }),
        });
        const charge = await vitrin('/checkout/pix/', {
          method: 'POST',
          body: JSON.stringify({
            customer_id: customer.id,
            amount: AMOUNT,
            description: DESCRIPTION,
          }),
        });
        return sendJson(res, 200, {
          payment_id: charge.payment_id || charge.id,
          qr_code: charge.qr_code,
          copy_paste: charge.copy_paste,
        });
      } catch (e) {
        console.error('Erro ao gerar cobranca:', e.status || '', e.message);
        return sendJson(res, 502, { error: 'Não foi possível gerar o Pix agora. Tente de novo em instantes.' });
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/status/')) {
    const id = decodeURIComponent(url.pathname.slice('/api/status/'.length));
    try {
      const data = await vitrin(`/payments/${encodeURIComponent(id)}/status/`);
      return sendJson(res, 200, { status: data.status || data.payment_status || 'pending' });
    } catch (e) {
      return sendJson(res, 502, { status: 'unknown' });
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Não encontrado');
});

server.listen(PORT, () => console.log(`Gate Asbank rodando na porta ${PORT} — parcela R$ ${AMOUNT} via Pix`));
