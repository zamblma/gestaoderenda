import { setSecureCors, verifyFirebaseUser, checkRateLimit, getClientIp, isValidPluggyItemId } from './_security.js';

// Vercel Serverless Function — Puxa contas, saldos ao vivo, faturas (/bills) e extratos (/v2/transactions) da Pluggy
// Endpoint: GET /api/pluggy-sync?itemId=<ITEM_ID>&days=60&refresh=1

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

function normalizeText(s) {
    return String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ' ')
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function resolveInstitutionFromText(primaryText, fallbackText) {
    const isAggregator = s => /meupluggy|pluggy|open finance|open banking/.test(s);
    const p = normalizeText(primaryText);
    const f = normalizeText(fallbackText);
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

function extractBrazilDateTime(isoRaw) {
    const raw = String(isoRaw || '').trim();
    if (!raw) return { data: '', hora: '' };
    const datePart = raw.split('T')[0];
    // Se não tem componente de hora ou é meia-noite exata em UTC (00:00:00) ou BRT (03:00:00Z) — lançamento só com data
    const hasTime = raw.includes('T');
    if (!hasTime || /T00:00:00(\.0+)?(Z|[+-]00:00)?$/i.test(raw) || /T03:00:00(\.0+)?Z$/i.test(raw)) {
        return { data: datePart, hora: '' };
    }
    const d = new Date(raw);
    if (isNaN(d.getTime())) return { data: datePart, hora: '' };
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Sao_Paulo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).formatToParts(d);
        const map = {};
        parts.forEach(p => { map[p.type] = p.value; });
        const hh = map.hour === '24' ? '00' : (map.hour || '00');
        const mm = map.minute || '00';
        const dataBr = (map.year && map.month && map.day) ? `${map.year}-${map.month}-${map.day}` : datePart;
        const horaBr = (hh === '00' && mm === '00') ? '' : `${hh}:${mm}`;
        return { data: dataBr, hora: horaBr };
    } catch (e) {
        const m = raw.match(/T(\d{2}:\d{2})/);
        return { data: datePart, hora: (m && m[1] !== '00:00') ? m[1] : '' };
    }
}

function buildTxDescription(tx) {
    let base = String(tx.description || tx.descriptionRaw || 'Lançamento Open Finance').trim();
    const counterparty = tx.paymentData?.receiver?.name || tx.paymentData?.payer?.name || '';
    if (counterparty && base.length <= 28 && !base.toLowerCase().includes(counterparty.toLowerCase().slice(0, 10))) {
        base = `${base} — ${counterparty.trim()}`;
    }
    const instNum = tx.creditCardMetadata?.installmentNumber;
    const instTot = tx.creditCardMetadata?.totalInstallments;
    if (instNum && instTot && instTot > 1 && !base.includes(`${instNum}/${instTot}`)) {
        base = `${base} (${instNum}/${instTot})`;
    }
    return base.slice(0, 175);
}

function isCardBillPaymentDescription(desc) {
    const n = normalizeText(desc);
    if (!n) return false;
    if (/estorno|reembolso|cashback|devolucao|cancelamento|credito de compra/.test(n)) return false;
    return /pagamento de fatura|pagamento fatura|pgto fatura|pagto fatura|pagamento recebido|pagamento efetuado|inclusao de pagamento|fatura paga|quitacao fatura|pagamento cartao|pgto cartao|pagto cartao|deb aut fatura|debito automatico fatura|fatura cartao|fatura picpay|fatura nubank|fatura itau|fatura santander|fatura inter|fatura c6|fatura bradesco|fatura bb|pix fatura/.test(n);
}

function addOneMonthIso(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
    const [y, m, d] = isoDate.split('-').map(Number);
    const maxDayNextMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const clampedDay = Math.min(d, maxDayNextMonth);
    return new Date(Date.UTC(y, m, clampedDay)).toISOString().split('T')[0];
}

async function fetchLiveAccountBalance(accId, headers) {
    try {
        const res = await fetch(`https://api.pluggy.ai/accounts/${encodeURIComponent(accId)}/balance`, { headers });
        if (!res.ok) return null;
        const data = await res.json();
        if (typeof data?.balance === 'number' || typeof data?.availableBalance === 'number') {
            return {
                balance: parseFloat(data.balance ?? data.availableBalance),
                blockedBalance: parseFloat(data.blockedBalance) || 0,
                automaticallyInvestedBalance: parseFloat(data.automaticallyInvestedBalance) || 0,
                updatedAt: data.updatedAt || null
            };
        }
        return null;
    } catch (e) {
        return null;
    }
}

async function fetchCreditCardBills(accId, headers) {
    try {
        const res = await fetch(`https://api.pluggy.ai/bills?accountId=${encodeURIComponent(accId)}`, { headers });
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data.results) ? data.results : [];
    } catch (e) {
        return [];
    }
}

async function fetchAccountTransactions(accId, fromIso, toIso, headers) {
    const rawTxs = [];
    const seenIds = new Set();
    let usedEndpoint = 'v2';
    let lastStatus = 200;
    let errorMsg = null;
    let pagesFetched = 0;
    let truncated = false;
    let createdAtAdded = 0;

    // 1) Busca principal no /v2/transactions SEM dateTo futuro (evita qualquer corte por fuso/janela futura)
    let nextUrl = `https://api.pluggy.ai/v2/transactions?accountId=${encodeURIComponent(accId)}&dateFrom=${fromIso}`;
    let v2Failed = false;

    while (nextUrl && pagesFetched < 20) {
        const res = await fetch(nextUrl, { headers });
        lastStatus = res.status;
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            errorMsg = `v2 HTTP ${res.status}: ${errTxt.slice(0, 140)}`;
            if (pagesFetched === 0) v2Failed = true;
            break;
        }
        const data = await res.json();
        const batch = Array.isArray(data.results) ? data.results : [];
        for (const tx of batch) {
            if (tx?.id) {
                if (seenIds.has(tx.id)) continue;
                seenIds.add(tx.id);
            }
            rawTxs.push(tx);
        }
        nextUrl = resolveNextV2Url(data.next);
        pagesFetched++;
    }
    if (nextUrl) truncated = true;

    // 2) Complemento com createdAtFrom (últimos 7 dias): captura lançamentos recém-liquidados pela Pluggy mesmo com data retroativa/pendente
    if (!v2Failed) {
        try {
            const recentFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
            const recentUrl = `https://api.pluggy.ai/v2/transactions?accountId=${encodeURIComponent(accId)}&createdAtFrom=${recentFrom}`;
            const rRes = await fetch(recentUrl, { headers });
            if (rRes.ok) {
                const rData = await rRes.json();
                const rBatch = Array.isArray(rData.results) ? rData.results : [];
                for (const tx of rBatch) {
                    if (tx?.id && seenIds.has(tx.id)) continue;
                    if (tx?.id) seenIds.add(tx.id);
                    rawTxs.push(tx);
                    createdAtAdded++;
                }
            }
        } catch (e) { /* silencioso */ }
    }

    if (v2Failed) {
        usedEndpoint = 'v1';
        errorMsg = null;
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 8) {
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
            for (const tx of batch) {
                if (tx?.id && seenIds.has(tx.id)) continue;
                if (tx?.id) seenIds.add(tx.id);
                rawTxs.push(tx);
            }
            pagesFetched++;
            page++;
        }
    }

    return { rawTxs, usedEndpoint, lastStatus, errorMsg, pagesFetched, truncated, createdAtAdded };
}

export default async function handler(req, res) {
    setSecureCors(req, res, 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(200).end();

    const authUser = await verifyFirebaseUser(req);
    if (!authUser.ok) {
        return res.status(authUser.status).json({ error: authUser.error });
    }
    const rl = checkRateLimit(`sync:${authUser.uid}:${getClientIp(req)}`, 40, 60 * 1000);
    if (!rl.allowed) {
        return res.status(429).json({ error: `Limite de sincronizações por minuto atingido. Aguarde ${rl.retryAfterSec}s.` });
    }

    const itemId = (req.query?.itemId || req.body?.itemId || '').trim();
    const days = Math.min(180, Math.max(7, parseInt(req.query?.days || '60', 10) || 60));
    const wantRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true' || req.body?.refresh === true;

    if (!itemId || !isValidPluggyItemId(itemId)) {
        return res.status(400).json({ error: 'Informe um itemId válido da conexão Pluggy.' });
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
                    const msg400 = String(patchBody?.message || '');
                    const isRealAuthIssue = /login|consent|expir|reauth|invalid|credential|mfa|revok/i.test(msg400);
                    refreshStatus = isRealAuthIssue ? 'needs_reconnect' : 'auto_managed';
                    refreshMessage = msg400 || (isRealAuthIssue
                        ? 'Conexão requer reautorização pelo widget Pluggy.'
                        : 'Banco Open Finance gerencia a atualização automaticamente (ou use o ícone 🔌 para forçar via widget).');
                } else {
                    refreshStatus = `http_${patchRes.status}`;
                    refreshMessage = patchBody?.message || `HTTP ${patchRes.status}`;
                }
            } catch (e) {
                refreshStatus = 'error';
                refreshMessage = e.message;
            }
        }

        // 1. Dados da instituição (Item)
        let itemData = null;
        const maxChecks = refreshStatus === 'triggered' ? 2 : 1;
        for (let attempt = 0; attempt < maxChecks; attempt++) {
            if (refreshStatus === 'triggered' || attempt > 0) {
                await new Promise(r => setTimeout(r, 1200));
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

        // Janela de datas: de (hoje - days) até (hoje + 60 dias para capturar parcelas pré-lançadas do ciclo aberto)
        const now = new Date();
        const todayIso = now.toISOString().split('T')[0];
        const fromDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const toDate = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
        const fromIso = fromDate.toISOString().split('T')[0];
        const toIso = toDate.toISOString().split('T')[0];

        const allTransactions = [];
        const diagnostics = [];
        const normalizedAccounts = [];
        const connectorName = itemData.connector?.name || 'Open Finance';
        let globalNewestDate = '';

        // 3. Para cada conta, consulta em paralelo: transações + saldo ao vivo (BANK) ou faturas /bills (CREDIT)
        for (const acc of accounts) {
            const isCreditCard = acc.type === 'CREDIT';
            const accBankName = resolveInstitutionFromText(
                `${acc.marketingName || ''} ${acc.name || ''}`,
                connectorName
            );

            const [txResult, liveBal, cardBills] = await Promise.all([
                fetchAccountTransactions(acc.id, fromIso, toIso, headers),
                !isCreditCard ? fetchLiveAccountBalance(acc.id, headers) : Promise.resolve(null),
                isCreditCard ? fetchCreditCardBills(acc.id, headers) : Promise.resolve([])
            ]);

            const { rawTxs, usedEndpoint, lastStatus, errorMsg, pagesFetched, truncated, createdAtAdded } = txResult;

            let accNewest = '';
            let accOldest = '';
            let accValidCount = 0;

            for (const tx of rawTxs) {
                const rawAmount = parseFloat(tx.amountInAccountCurrency ?? tx.amount) || 0;
                if (rawAmount === 0) continue;

                // Confia primeiro no tx.type explícito da Pluggy (evita inversão em cartões que enviam DEBIT com valor negativo!)
                let tipo = 'despesa';
                if (tx.type === 'DEBIT') {
                    tipo = 'despesa';
                } else if (tx.type === 'CREDIT') {
                    tipo = 'receita';
                } else if (isCreditCard) {
                    tipo = rawAmount < 0 ? 'receita' : 'despesa';
                } else {
                    tipo = rawAmount > 0 ? 'receita' : 'despesa';
                }

                const desc = buildTxDescription(tx);
                const isCardSideBillPayment = isCreditCard && tipo === 'receita' && isCardBillPaymentDescription(desc);
                const isBankSideBillPayment = !isCreditCard && tipo === 'despesa' && isCardBillPaymentDescription(desc);
                const isBillPayment = isCardSideBillPayment || isBankSideBillPayment;

                const { data: txDate, hora: txTime } = extractBrazilDateTime(tx.date);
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
                    hora: txTime,
                    descricao: desc,
                    valor: Math.abs(rawAmount),
                    tipo,
                    metodo: isCreditCard ? 'Cartão de Crédito' : 'Open Finance',
                    status: tx.status === 'PENDING' ? 'Pendente' : 'Confirmado',
                    pluggyCategory: tx.category || '',
                    ignorarNosTotais: isBillPayment,
                    isBillPayment,
                    suggestedCategory: isBillPayment ? 'Transferência Interna' : '',
                    billId: tx.creditCardMetadata?.billId || null,
                    installmentNumber: tx.creditCardMetadata?.installmentNumber || null,
                    totalInstallments: tx.creditCardMetadata?.totalInstallments || null
                });
            }

            // Calcula saldo real (BANK: prefere live balance; CREDIT: reconcilia /bills vs acc.balance!)
            let resolvedBalance = parseFloat(acc.balance) || 0;
            let autoInvestBal = parseFloat(acc.bankData?.automaticallyInvestedBalance) || 0;
            let resolvedUpdatedAt = acc.updatedAt || null;
            let billSource = isCreditCard ? 'account_balance' : 'accounts_api';
            const creditLimitNum = typeof acc.creditData?.creditLimit === 'number' ? acc.creditData.creditLimit : null;
            const availLimitNum = typeof acc.creditData?.availableCreditLimit === 'number' ? acc.creditData.availableCreditLimit : null;
            const rawCardBal = Math.abs(parseFloat(acc.balance) || 0);
            const limitDiffUsed = (creditLimitNum !== null && availLimitNum !== null && creditLimitNum >= availLimitNum)
                ? parseFloat((creditLimitNum - availLimitNum).toFixed(2))
                : null;
            let totalUsedCredit = isCreditCard ? (rawCardBal > 0 ? rawCardBal : (limitDiffUsed ?? 0)) : null;
            let resolvedDueDate = acc.creditData?.balanceDueDate ? String(acc.creditData.balanceDueDate).split('T')[0] : null;
            let resolvedCloseDate = acc.creditData?.balanceCloseDate ? String(acc.creditData.balanceCloseDate).split('T')[0] : null;
            let lastClosedBillAmount = null;
            let lastClosedBillDue = null;
            let openCycleCharges = null;
            let openCyclePaid = 0;
            let unpostedInstallments = 0;
            let billsSummary = [];

            if (!isCreditCard && liveBal && !isNaN(liveBal.balance)) {
                resolvedBalance = liveBal.balance;
                if (liveBal.automaticallyInvestedBalance > 0) autoInvestBal = liveBal.automaticallyInvestedBalance;
                if (liveBal.updatedAt) resolvedUpdatedAt = liveBal.updatedAt;
                billSource = 'live_balance_api';
            }

            if (isCreditCard && cardBills.length > 0) {
                // Ordena faturas por dueDate ascendente para encontrar a próxima fatura em aberto/a vencer
                const validBills = cardBills
                    .filter(b => b.dueDate && typeof b.totalAmount === 'number')
                    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));

                billsSummary = validBills.slice(-3).map(b => ({
                    id: b.id,
                    dueDate: String(b.dueDate).split('T')[0],
                    closeDate: b.billClosingDate ? String(b.billClosingDate).split('T')[0] : null,
                    totalAmount: parseFloat(Math.abs(b.totalAmount).toFixed(2))
                }));

                const upcomingBill = validBills.find(b => String(b.dueDate).split('T')[0] >= todayIso && b.totalAmount > 0);
                const pastBills = validBills.filter(b => String(b.dueDate).split('T')[0] < todayIso);
                const closedBillIds = new Set(pastBills.map(b => b.id).filter(Boolean));
                const latestPast = pastBills.length ? pastBills[pastBills.length - 1] : null;

                if (latestPast) {
                    lastClosedBillAmount = Math.abs(parseFloat(latestPast.totalAmount) || 0);
                    lastClosedBillDue = String(latestPast.dueDate).split('T')[0];
                }

                if (upcomingBill) {
                    resolvedBalance = Math.abs(parseFloat(upcomingBill.totalAmount) || 0);
                    resolvedDueDate = String(upcomingBill.dueDate).split('T')[0];
                    if (upcomingBill.billClosingDate) resolvedCloseDate = String(upcomingBill.billClosingDate).split('T')[0];
                    billSource = 'bills_upcoming';
                    openCycleCharges = resolvedBalance;
                } else {
                    // Sem objeto futuro em /bills: calcula ciclo aberto usando billId != faturas fechadas OU data >= fechamento
                    const closeCutoff = latestPast?.billClosingDate
                        ? String(latestPast.billClosingDate).split('T')[0]
                        : (resolvedCloseDate || null);

                    const cardTxs = allTransactions.filter(t => t.accountId === acc.id);
                    const isInOpenCycle = (t) => {
                        if (t.billId && closedBillIds.has(t.billId)) return false;
                        // Se tem billId novo (não está nas faturas vencidas), pertence ao ciclo aberto independente da data!
                        if (t.billId && !closedBillIds.has(t.billId)) return true;
                        // Sem billId: considera compras no fechamento ou após (>= closeCutoff)
                        if (closeCutoff && closeCutoff <= todayIso) return t.data >= closeCutoff;
                        if (lastClosedBillDue) return t.data > lastClosedBillDue;
                        return true;
                    };

                    const openTxs = cardTxs.filter(t => !t.isBillPayment && isInOpenCycle(t));
                    // Pagamentos de fatura feitos após o fechamento quitam a fatura FECHADA anterior (não abatem compras do ciclo aberto!)
                    const billPaymentTxs = cardTxs.filter(t => t.isBillPayment && (!closeCutoff || t.data >= closeCutoff));
                    const paidClosedSum = billPaymentTxs.reduce((s, t) => s + t.valor, 0);
                    openCyclePaid = parseFloat(Math.max(0, paidClosedSum).toFixed(2));

                    if (openTxs.length > 0) {
                        const chargesSum = openTxs.reduce((s, t) => s + (t.tipo === 'despesa' ? t.valor : -t.valor), 0);
                        openCycleCharges = parseFloat(Math.max(0, chargesSum).toFixed(2));

                        if (openCycleCharges > 0 && Math.abs(openCycleCharges - Math.abs(resolvedBalance)) > 0.05) {
                            if (Math.abs(resolvedBalance) > openCycleCharges * 1.05 || resolvedBalance === 0) {
                                resolvedBalance = openCycleCharges;
                                billSource = 'open_cycle_calc';
                            }
                        }
                        // Se o vencimento registrado já passou, projeta o próximo vencimento (+1 mês) para a Fatura Aberta
                        if (resolvedDueDate && resolvedDueDate < todayIso) {
                            resolvedDueDate = addOneMonthIso(resolvedDueDate);
                        }
                    }
                }
                if (totalUsedCredit !== null && resolvedBalance >= 0) {
                    unpostedInstallments = parseFloat(Math.max(0, totalUsedCredit - resolvedBalance).toFixed(2));
                }
            }

            normalizedAccounts.push({
                pluggyAccountId: acc.id,
                institution: accBankName,
                name: acc.marketingName || acc.name,
                type: acc.type, // BANK ou CREDIT
                subtype: acc.subtype,
                number: acc.number || '',
                balance: resolvedBalance,
                totalUsedCredit,
                billSource,
                lastClosedBillAmount,
                lastClosedBillDue,
                openCycleCharges,
                openCyclePaid,
                unpostedInstallments,
                billsSummary,
                automaticallyInvestedBalance: autoInvestBal,
                accountUpdatedAt: resolvedUpdatedAt,
                creditLimit: creditLimitNum,
                availableCreditLimit: availLimitNum,
                balanceCloseDate: resolvedCloseDate,
                balanceDueDate: resolvedDueDate
            });

            diagnostics.push({
                accountId: acc.id,
                institution: accBankName,
                name: acc.marketingName || acc.name || acc.type,
                type: acc.type,
                balance: resolvedBalance,
                totalUsedCredit,
                billSource,
                billsCount: cardBills.length,
                lastClosedBillAmount,
                lastClosedBillDue,
                unpostedInstallments,
                automaticallyInvestedBalance: autoInvestBal,
                accountUpdatedAt: resolvedUpdatedAt,
                endpoint: usedEndpoint,
                httpStatus: lastStatus,
                pagesFetched,
                truncated,
                createdAtAdded,
                txCount: accValidCount,
                newestDate: accNewest || null,
                oldestDate: accOldest || null,
                error: errorMsg
            });
        }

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
