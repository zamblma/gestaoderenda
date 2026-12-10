// Vercel Serverless Function — Puxa contas, saldos, faturas de cartão e extratos da Pluggy
// Endpoint: GET /api/pluggy-sync?itemId=<ITEM_ID>&days=60

function setCors(req, res) {
    const allowed = (process.env.ALLOWED_ORIGIN || 'https://zamblma.github.io').trim().replace(/\/+$/, '');
    const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
    if (origin === allowed || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
        res.setHeader('Access-Control-Allow-Origin', allowed);
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function getPluggyApiKey() {
    const clientId = process.env.PLUGGY_CLIENT_ID;
    const clientSecret = process.env.PLUGGY_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        throw new Error('Configure PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET nas variáveis de ambiente.');
    }
    const authRes = await fetch('https://api.pluggy.ai/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, clientSecret })
    });
    const authData = await authRes.json();
    if (!authRes.ok || !authData.apiKey) {
        throw new Error('Credenciais Pluggy inválidas.');
    }
    return authData.apiKey;
}

function resolveInstitutionFromText(primaryText, fallbackText) {
    const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const isAggregator = s => /meupluggy|pluggy|open finance|open banking/.test(s);
    const p = normalize(primaryText);
    const f = normalize(fallbackText);
    const hay = isAggregator(f) ? `${p} ${f}` : `${p} ${f}`;

    const rules = [
        [/pic\s*pay/, 'PicPay'],
        [/itau|itaucard|unibanco|personnalite|uniclass|credicard|\biti\b/, 'Itaú'],
        [/nubank|nu pagamentos|nu financeira|ultravioleta/, 'Nubank'],
        [/banco inter|intermedium|\binter\b/, 'Banco Inter'],
        [/santander|getnet/, 'Santander'],
        [/\bnext\b/, 'Next'],
        [/bradesco|bradescard/, 'Bradesco'],
        [/banco do brasil|ourocard|\bbb\b/, 'Banco do Brasil'],
        [/caixa economica|\bcaixa\b|\bcef\b/, 'Caixa'],
        [/c6\s*bank|\bc6\b/, 'C6 Bank'],
        [/mercado\s*pago|mercadopago|\bmeli\b/, 'Mercado Pago'],
        [/pag\s*bank|pagseguro/, 'PagBank'],
        [/\bxp\b|xp investimentos|banco xp/, 'XP Investimentos'],
        [/btg|pactual/, 'BTG Pactual'],
        [/sicredi/, 'Sicredi'],
        [/sicoob|bancoob/, 'Sicoob'],
        [/unicred/, 'Unicred'],
        [/ailos|viacredi/, 'Ailos'],
        [/\bneon\b/, 'Neon'],
        [/will\s*bank|\bwill\b/, 'Will Bank'],
        [/\bcora\b/, 'Cora'],
        [/asaas/, 'Asaas'],
        [/\bstone\b/, 'Stone'],
        [/\befi\b|gerencianet/, 'Efí Bank'],
        [/infinite\s*pay|cloudwalk/, 'InfinitePay'],
        [/recarga\s*pay/, 'RecargaPay'],
        [/banrisul/, 'Banrisul'],
        [/safra/, 'Banco Safra'],
        [/original/, 'Banco Original'],
        [/banco\s*pan|\bpan\b/, 'Banco Pan'],
        [/\bbmg\b/, 'Banco BMG'],
        [/daycoval/, 'Banco Daycoval'],
        [/\bbrb\b|banco de brasilia/, 'BRB'],
        [/sofisa/, 'Banco Sofisa'],
        [/banco\s*bv|\bbv\b|votorantim/, 'Banco BV'],
        [/digio/, 'Digio'],
        [/porto\s*bank|porto\s*seguro/, 'Porto Bank'],
        [/99\s*pay/, '99Pay'],
        [/\brico\b/, 'Rico'],
        [/\bclear\b/, 'Clear'],
        [/agora/, 'Ágora'],
        [/genial/, 'Genial'],
        [/\btoro\b/, 'Toro'],
        [/nomad/, 'Nomad'],
        [/avenue/, 'Avenue'],
        [/\bwise\b|transferwise/, 'Wise'],
        [/binance/, 'Binance'],
        [/mercado\s*bitcoin/, 'Mercado Bitcoin'],
        [/coinbase/, 'Coinbase']
    ];

    for (const [rx, name] of rules) {
        if (rx.test(p)) return name;
    }
    for (const [rx, name] of rules) {
        if (rx.test(hay)) return name;
    }
    if (fallbackText && !isAggregator(f)) return fallbackText;
    return primaryText || fallbackText || 'Open Finance';
}

export default async function handler(req, res) {
    setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(200).end();

    const itemId = (req.query?.itemId || req.body?.itemId || '').trim();
    const days = Math.min(180, Math.max(7, parseInt(req.query?.days || '60', 10) || 60));
    const wantRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true' || req.body?.refresh === true;

    if (!itemId) {
        return res.status(400).json({ error: 'Informe o parâmetro itemId da conexão Pluggy.' });
    }

    try {
        const apiKey = await getPluggyApiKey();
        const headers = { 'X-API-KEY': apiKey };

        // 0. Se solicitado (?refresh=1), dispara coleta real na Pluggy via PATCH /items/{id}
        let refreshStatus = 'not_requested';
        if (wantRefresh) {
            try {
                const patchRes = await fetch(`https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
                    body: '{}'
                });
                if (patchRes.ok) {
                    refreshStatus = 'triggered';
                } else if (patchRes.status === 409) {
                    refreshStatus = 'cooldown'; // Limite oficial da Pluggy (~1h entre refreshes manuais)
                } else if (patchRes.status === 400) {
                    refreshStatus = 'needs_reconnect';
                } else {
                    refreshStatus = `http_${patchRes.status}`;
                }
            } catch (e) {
                refreshStatus = 'error';
            }
        }

        // 1. Dados da instituição (Item) — se disparou refresh, aguarda até ~6s para receber pronto
        let itemData = null;
        const maxChecks = refreshStatus === 'triggered' ? 4 : 1;
        for (let attempt = 0; attempt < maxChecks; attempt++) {
            if (attempt > 0) await new Promise(r => setTimeout(r, 2000));
            const itemRes = await fetch(`https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`, { headers });
            itemData = await itemRes.json();
            if (!itemRes.ok) {
                return res.status(itemRes.status).json({ error: 'Item Pluggy não encontrado.', details: itemData });
            }
            if (itemData.status !== 'UPDATING' && itemData.status !== 'WAITING_USER_INPUT') break;
        }

        // 2. Contas bancárias (BANK) e Cartões de Crédito (CREDIT)
        const accRes = await fetch(`https://api.pluggy.ai/accounts?itemId=${encodeURIComponent(itemId)}`, { headers });
        const accData = await accRes.json();
        const accounts = Array.isArray(accData.results) ? accData.results : [];

        // Janela de datas para transações
        const now = new Date();
        const fromDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const fromIso = fromDate.toISOString().split('T')[0];

        const allTransactions = [];

        const connectorName = itemData.connector?.name || 'Open Finance';

        // 3. Busca extratos e lançamentos de cartão de cada conta (com paginação)
        for (const acc of accounts) {
            const accBankName = resolveInstitutionFromText(
                `${acc.marketingName || ''} ${acc.name || ''}`,
                connectorName
            );
            let page = 1;
            let totalPages = 1;
            while (page <= totalPages && page <= 5) {
                const txUrl = `https://api.pluggy.ai/transactions?accountId=${encodeURIComponent(acc.id)}&from=${fromIso}&pageSize=500&page=${page}`;
                const txRes = await fetch(txUrl, { headers });
                if (!txRes.ok) break;
                const txData = await txRes.json();
                totalPages = parseInt(txData.totalPages || '1', 10) || 1;
                const results = Array.isArray(txData.results) ? txData.results : [];

                for (const tx of results) {
                    const isCreditCard = acc.type === 'CREDIT';
                    // Na Pluggy: em conta BANK, DEBIT é saída e CREDIT é entrada;
                    // em cartão CREDIT, compras (DEBIT ou amount > 0) são despesas, pagamentos/estornos são créditos.
                    const rawAmount = parseFloat(tx.amount) || 0;
                    if (rawAmount === 0) continue;

                    let tipo = 'despesa';
                    if (isCreditCard) {
                        tipo = (tx.type === 'CREDIT' || rawAmount < 0) ? 'receita' : 'despesa';
                    } else {
                        tipo = (tx.type === 'CREDIT' || (tx.type !== 'DEBIT' && rawAmount > 0)) ? 'receita' : 'despesa';
                    }

                    allTransactions.push({
                        pluggyTxId: tx.id,
                        accountId: acc.id,
                        accountType: acc.type,
                        accountName: acc.name || (isCreditCard ? 'Cartão de Crédito' : 'Conta Corrente'),
                        institution: accBankName,
                        data: (tx.date || '').split('T')[0],
                        descricao: (tx.description || tx.descriptionRaw || 'Lançamento Open Finance').trim(),
                        valor: Math.abs(rawAmount),
                        tipo,
                        metodo: isCreditCard ? 'Cartão de Crédito' : 'Open Finance',
                        status: tx.status === 'PENDING' ? 'Pendente' : 'Confirmado',
                        pluggyCategory: tx.category || ''
                    });
                }
                page++;
            }
        }

        const normalizedAccounts = accounts.map(acc => ({
            pluggyAccountId: acc.id,
            institution: resolveInstitutionFromText(`${acc.marketingName || ''} ${acc.name || ''}`, connectorName),
            name: acc.marketingName || acc.name,
            type: acc.type, // BANK ou CREDIT
            subtype: acc.subtype,
            number: acc.number || '',
            balance: parseFloat(acc.balance) || 0,
            creditLimit: acc.creditData?.creditLimit ?? null,
            availableCreditLimit: acc.creditData?.availableCreditLimit ?? null,
            balanceCloseDate: acc.creditData?.balanceCloseDate ?? null,
            balanceDueDate: acc.creditData?.balanceDueDate ?? null
        }));

        return res.status(200).json({
            ok: true,
            itemId,
            institution: resolveInstitutionFromText(normalizedAccounts[0]?.institution || '', connectorName),
            status: itemData.status || 'UPDATED',
            executionStatus: itemData.executionStatus || '',
            updating: itemData.status === 'UPDATING',
            refreshStatus,
            lastUpdatedAt: itemData.lastUpdatedAt || new Date().toISOString(),
            accounts: normalizedAccounts,
            transactions: allTransactions
        });
    } catch (err) {
        return res.status(500).json({ error: 'Erro ao sincronizar Pluggy: ' + err.message });
    }
}
