// Vercel Serverless Function — Puxa contas, saldos, faturas de cartão e extratos da Pluggy
// Endpoint: GET /api/pluggy-sync?itemId=<ITEM_ID>&days=60&refresh=1

function setCors(req, res) {
    const allowedList = String(process.env.ALLOWED_ORIGIN || 'https://zamblma.github.io')
        .split(',')
        .map(s => s.trim().replace(/\/+$/, ''))
        .filter(Boolean);
    const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
    const host = (req.headers.host || '').trim();
    const sameOriginHttps = host ? `https://${host}` : '';

    if (
        origin && (
            origin === sameOriginHttps ||
            allowedList.includes(origin) ||
            origin === 'https://zamblma.github.io' ||
            origin.startsWith('http://localhost:') ||
            origin.startsWith('http://127.0.0.1:')
        )
    ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    } else if (sameOriginHttps && !origin) {
        res.setHeader('Access-Control-Allow-Origin', sameOriginHttps);
    } else {
        res.setHeader('Access-Control-Allow-Origin', allowedList[0] || sameOriginHttps || 'https://zamblma.github.io');
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    const hay = `${p} ${f}`;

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
        [/carrefour/, 'Banco Carrefour'],
        [/ame\s*digital/, 'Ame Digital'],
        [/\bbs2\b/, 'BS2'],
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

function resolveNextV2Url(nextVal) {
    if (!nextVal || typeof nextVal !== 'string') return null;
    if (nextVal.startsWith('http://') || nextVal.startsWith('https://')) return nextVal;
    if (nextVal.startsWith('/')) return `https://api.pluggy.ai${nextVal}`;
    if (nextVal.startsWith('?')) return `https://api.pluggy.ai/v2/transactions${nextVal}`;
    return `https://api.pluggy.ai/v2/transactions?${nextVal}`;
}

function buildTxDescription(tx) {
    let base = String(tx.description || tx.descriptionRaw || 'Lançamento Open Finance').trim();
    const counterparty = tx.paymentData?.receiver?.name || tx.paymentData?.payer?.name || '';
    if (counterparty && base.length <= 28 && !base.toLowerCase().includes(counterparty.toLowerCase().slice(0, 10))) {
        base = `${base} — ${counterparty.trim()}`;
    }
    return base.slice(0, 175);
}

async function fetchAccountTransactions(accId, fromIso, toIso, headers) {
    // 1. Tenta endpoint oficial atual: GET /v2/transactions (cursor-based pagination)
    const rawTxs = [];
    let usedEndpoint = 'v2';
    let lastStatus = 200;
    let errorMsg = null;

    let nextUrl = `https://api.pluggy.ai/v2/transactions?accountId=${encodeURIComponent(accId)}&dateFrom=${fromIso}&dateTo=${toIso}`;
    let pageCount = 0;
    let v2Failed = false;

    while (nextUrl && pageCount < 8) {
        const res = await fetch(nextUrl, { headers });
        lastStatus = res.status;
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            errorMsg = `v2 HTTP ${res.status}: ${errTxt.slice(0, 140)}`;
            if (pageCount === 0) v2Failed = true;
            break;
        }
        const data = await res.json();
        const batch = Array.isArray(data.results) ? data.results : [];
        rawTxs.push(...batch);
        nextUrl = resolveNextV2Url(data.next);
        pageCount++;
    }

    // 2. Fallback para GET /transactions (v1) caso /v2/transactions não responda 200 na primeira página
    if (v2Failed) {
        usedEndpoint = 'v1';
        errorMsg = null;
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 5) {
            const v1Url = `https://api.pluggy.ai/transactions?accountId=${encodeURIComponent(accId)}&from=${fromIso}&to=${toIso}&pageSize=500&page=${page}`;
            const res = await fetch(v1Url, { headers });
            lastStatus = res.status;
            if (!res.ok) {
                const errTxt = await res.text().catch(() => '');
                errorMsg = `v1 HTTP ${res.status}: ${errTxt.slice(0, 140)}`;
                usedEndpoint = 'error';
                break;
            }
            const data = await res.json();
            totalPages = parseInt(data.totalPages || '1', 10) || 1;
            const batch = Array.isArray(data.results) ? data.results : [];
            rawTxs.push(...batch);
            page++;
        }
    }

    return { rawTxs, usedEndpoint, lastStatus, errorMsg };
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

        // 0. Se solicitado (?refresh=1), dispara coleta real no banco via PATCH /items/{id}
        let refreshStatus = 'not_requested';
        let refreshMessage = '';
        let prevUpdatedAt = null;
        if (wantRefresh) {
            try {
                const patchRes = await fetch(`https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
                    body: '{}'
                });
                const patchBody = await patchRes.json().catch(() => ({}));
                if (patchBody?.lastUpdatedAt) prevUpdatedAt = patchBody.lastUpdatedAt;
                if (patchRes.ok) {
                    refreshStatus = 'triggered';
                } else if (patchRes.status === 409) {
                    refreshStatus = 'cooldown';
                    refreshMessage = patchBody?.message || 'Limite de 1 coleta manual por hora da Pluggy atingido.';
                } else if (patchRes.status === 400) {
                    refreshStatus = 'needs_reconnect';
                    refreshMessage = patchBody?.message || 'Conexão requer atualização/reautorização pelo widget Pluggy.';
                } else {
                    refreshStatus = `http_${patchRes.status}`;
                    refreshMessage = patchBody?.message || `HTTP ${patchRes.status}`;
                }
            } catch (e) {
                refreshStatus = 'error';
                refreshMessage = e.message;
            }
        }

        // 1. Dados da instituição (Item) — quando dispara refresh, aguarda 1.5s ANTES da 1ª checagem
        //    para dar tempo do worker da Pluggy mudar o status para UPDATING e atualizar saldo/extrato!
        let itemData = null;
        const maxChecks = refreshStatus === 'triggered' ? 4 : 1;
        for (let attempt = 0; attempt < maxChecks; attempt++) {
            if (refreshStatus === 'triggered' || attempt > 0) {
                await new Promise(r => setTimeout(r, 1500));
            }
            const itemRes = await fetch(`https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`, { headers });
            itemData = await itemRes.json();
            if (!itemRes.ok) {
                return res.status(itemRes.status).json({ error: 'Item Pluggy não encontrado.', details: itemData });
            }
            const finishedWithNewTimestamp = itemData.status !== 'UPDATING' &&
                itemData.status !== 'WAITING_USER_INPUT' &&
                (!prevUpdatedAt || itemData.lastUpdatedAt !== prevUpdatedAt);
            if (refreshStatus !== 'triggered' || finishedWithNewTimestamp) break;
        }

        // 2. Contas bancárias (BANK) e Cartões de Crédito (CREDIT)
        const accRes = await fetch(`https://api.pluggy.ai/accounts?itemId=${encodeURIComponent(itemId)}`, { headers });
        const accData = await accRes.json();
        const accounts = Array.isArray(accData.results) ? accData.results : [];

        // Janela de datas: de (hoje - days) até (hoje + 30 dias) para incluir PIX de hoje em UTC e lançamentos agendados/pendentes
        const now = new Date();
        const fromDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const toDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        const fromIso = fromDate.toISOString().split('T')[0];
        const toIso = toDate.toISOString().split('T')[0];

        const allTransactions = [];
        const diagnostics = [];
        const connectorName = itemData.connector?.name || 'Open Finance';
        let globalNewestDate = '';

        // 3. Busca extratos e lançamentos de cartão de cada conta (v2 cursor + fallback v1)
        for (const acc of accounts) {
            const accBankName = resolveInstitutionFromText(
                `${acc.marketingName || ''} ${acc.name || ''}`,
                connectorName
            );
            const { rawTxs, usedEndpoint, lastStatus, errorMsg } = await fetchAccountTransactions(acc.id, fromIso, toIso, headers);

            let accNewest = '';
            let accOldest = '';
            let accValidCount = 0;

            for (const tx of rawTxs) {
                const isCreditCard = acc.type === 'CREDIT';
                const rawAmount = parseFloat(tx.amountInAccountCurrency ?? tx.amount) || 0;
                if (rawAmount === 0) continue;

                let tipo = 'despesa';
                if (isCreditCard) {
                    tipo = (tx.type === 'CREDIT' || rawAmount < 0) ? 'receita' : 'despesa';
                } else {
                    tipo = (tx.type === 'CREDIT' || (tx.type !== 'DEBIT' && rawAmount > 0)) ? 'receita' : 'despesa';
                }

                const txDate = String(tx.date || '').split('T')[0];
                if (txDate) {
                    if (!accNewest || txDate > accNewest) accNewest = txDate;
                    if (!accOldest || txDate < accOldest) accOldest = txDate;
                    if (!globalNewestDate || txDate > globalNewestDate) globalNewestDate = txDate;
                }

                accValidCount++;
                allTransactions.push({
                    pluggyTxId: tx.id,
                    accountId: acc.id,
                    accountType: acc.type,
                    accountName: acc.marketingName || acc.name || (isCreditCard ? 'Cartão de Crédito' : 'Conta Corrente'),
                    institution: accBankName,
                    data: txDate,
                    descricao: buildTxDescription(tx),
                    valor: Math.abs(rawAmount),
                    tipo,
                    metodo: isCreditCard ? 'Cartão de Crédito' : 'Open Finance',
                    status: tx.status === 'PENDING' ? 'Pendente' : 'Confirmado',
                    pluggyCategory: tx.category || ''
                });
            }

            diagnostics.push({
                accountId: acc.id,
                institution: accBankName,
                name: acc.marketingName || acc.name || acc.type,
                type: acc.type,
                balance: parseFloat(acc.balance) || 0,
                automaticallyInvestedBalance: parseFloat(acc.bankData?.automaticallyInvestedBalance) || 0,
                accountUpdatedAt: acc.updatedAt || null,
                endpoint: usedEndpoint,
                httpStatus: lastStatus,
                txCount: accValidCount,
                newestDate: accNewest || null,
                oldestDate: accOldest || null,
                error: errorMsg
            });
        }

        const normalizedAccounts = accounts.map(acc => ({
            pluggyAccountId: acc.id,
            institution: resolveInstitutionFromText(`${acc.marketingName || ''} ${acc.name || ''}`, connectorName),
            name: acc.marketingName || acc.name,
            type: acc.type, // BANK ou CREDIT
            subtype: acc.subtype,
            number: acc.number || '',
            balance: parseFloat(acc.balance) || 0,
            automaticallyInvestedBalance: parseFloat(acc.bankData?.automaticallyInvestedBalance) || 0,
            accountUpdatedAt: acc.updatedAt || null,
            creditLimit: acc.creditData?.creditLimit ?? null,
            availableCreditLimit: acc.creditData?.availableCreditLimit ?? null,
            balanceCloseDate: acc.creditData?.balanceCloseDate ?? null,
            balanceDueDate: acc.creditData?.balanceDueDate ?? null
        }));

        const itemErrorMsg = itemData.error
            ? `${itemData.error.code || 'ERROR'}: ${itemData.error.message || ''}`.trim()
            : null;

        const stillUpdating = itemData.status === 'UPDATING' ||
            (refreshStatus === 'triggered' && !!prevUpdatedAt && itemData.lastUpdatedAt === prevUpdatedAt);

        return res.status(200).json({
            ok: true,
            itemId,
            connectorName,
            institution: resolveInstitutionFromText(normalizedAccounts[0]?.institution || '', connectorName),
            status: itemData.status || 'UPDATED',
            executionStatus: itemData.executionStatus || '',
            itemError: itemErrorMsg,
            updating: stillUpdating,
            refreshStatus,
            refreshMessage,
            lastUpdatedAt: itemData.lastUpdatedAt || new Date().toISOString(),
            nextAutoSyncAt: itemData.nextAutoSyncAt || null,
            newestTxDate: globalNewestDate || null,
            dateRange: { from: fromIso, to: toIso },
            diagnostics,
            accounts: normalizedAccounts,
            transactions: allTransactions
        });
    } catch (err) {
        return res.status(500).json({ error: 'Erro ao sincronizar Pluggy: ' + err.message });
    }
}
