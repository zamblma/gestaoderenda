import { verifyFirebaseUser, checkRateLimit, getClientIp, isValidPluggyItemId } from './_security.js';

// Vercel Serverless Function — Gera Connect Token oficial da Pluggy
// Variáveis de ambiente necessárias na Vercel:
//   PLUGGY_CLIENT_ID
//   PLUGGY_CLIENT_SECRET
//   ALLOWED_ORIGIN (opcional, padrão: https://zamblma.github.io)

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

export default async function handler(req, res) {
    setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(200).end();

    const authUser = await verifyFirebaseUser(req);
    if (!authUser.ok) {
        return res.status(authUser.status).json({ error: authUser.error });
    }
    const rl = checkRateLimit(`connect:${authUser.uid}:${getClientIp(req)}`, 20, 60 * 1000);
    if (!rl.allowed) {
        return res.status(429).json({ error: `Muitas requisições. Aguarde ${rl.retryAfterSec}s e tente novamente.` });
    }

    const clientId = process.env.PLUGGY_CLIENT_ID;
    const clientSecret = process.env.PLUGGY_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        return res.status(500).json({
            error: 'Configure PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET nas variáveis de ambiente da Vercel.'
        });
    }

    try {
        const authRes = await fetch('https://api.pluggy.ai/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientId, clientSecret })
        });
        const authData = await authRes.json();
        if (!authRes.ok || !authData.apiKey) {
            return res.status(authRes.status || 401).json({
                error: 'Falha ao autenticar na Pluggy. Verifique PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET.',
                details: authData
            });
        }

        const rawItemId = req.body?.itemId || req.query?.itemId || '';
        const itemId = rawItemId ? String(rawItemId).trim() : undefined;
        if (itemId && !isValidPluggyItemId(itemId)) {
            return res.status(400).json({ error: 'Formato de itemId Pluggy inválido.' });
        }
        const tokenBody = itemId
            ? { itemId, options: { clientUserId: authUser.uid } }
            : { options: { clientUserId: authUser.uid } };

        const tokRes = await fetch('https://api.pluggy.ai/connect_token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-API-KEY': authData.apiKey
            },
            body: JSON.stringify(tokenBody)
        });
        const tokData = await tokRes.json();
        if (!tokRes.ok || !tokData.accessToken) {
            return res.status(tokRes.status || 500).json({
                error: 'Não foi possível gerar o Connect Token da Pluggy.',
                details: tokData
            });
        }

        return res.status(200).json({
            ok: true,
            accessToken: tokData.accessToken
        });
    } catch (err) {
        return res.status(500).json({ error: 'Erro interno no proxy Pluggy: ' + err.message });
    }
}
