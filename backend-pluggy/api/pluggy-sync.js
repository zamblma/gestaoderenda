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

export default async function handler(req, res) {
    setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(200).end();

    const itemId = (req.query?.itemId || req.body?.itemId || '').trim();
    const days = Math.min(180, Math.max(7, parseInt(req.query?.days || '60', 10) || 60));

    if (!itemId) {
        return res.status(400).json({ error: 'Informe o parâmetro itemId da conexão Pluggy.' });
    }

    try {
        const apiKey = await getPluggyApiKey();
        const headers = { 'X-API-KEY': apiKey };

        // 1. Dados da instituição (Item)
        const itemRes = await fetch(`https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`, { headers });
        const itemData = await itemRes.json();
        if (!itemRes.ok) {
            return res.status(itemRes.status).json({ error: 'Item Pluggy não encontrado.', details: itemData });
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

        // 3. Busca extratos e lançamentos de cartão de cada conta
        for (const acc of accounts) {
            const txUrl = `https://api.pluggy.ai/transactions?accountId=${encodeURIComponent(acc.id)}&from=${fromIso}&pageSize=500`;
            const txRes = await fetch(txUrl, { headers });
            if (!txRes.ok) continue;
            const txData = await txRes.json();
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
                    data: (tx.date || '').split('T')[0],
                    descricao: (tx.description || tx.descriptionRaw || 'Lançamento Open Finance').trim(),
                    valor: Math.abs(rawAmount),
                    tipo,
                    metodo: isCreditCard ? 'Cartão de Crédito' : 'Open Finance',
                    status: tx.status === 'PENDING' ? 'Pendente' : 'Confirmado',
                    pluggyCategory: tx.category || ''
                });
            }
        }

        const normalizedAccounts = accounts.map(acc => ({
            pluggyAccountId: acc.id,
            name: acc.name,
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
            institution: itemData.connector?.name || 'Banco Open Finance',
            status: itemData.status || 'UPDATED',
            lastUpdatedAt: itemData.lastUpdatedAt || new Date().toISOString(),
            accounts: normalizedAccounts,
            transactions: allTransactions
        });
    } catch (err) {
        return res.status(500).json({ error: 'Erro ao sincronizar Pluggy: ' + err.message });
    }
}
