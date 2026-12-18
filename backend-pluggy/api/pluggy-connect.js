import { setSecureCors, verifyFirebaseUser, checkRateLimit, getClientIp, isValidPluggyItemId } from './_security.js';

// Vercel Serverless Function — Gera Connect Token oficial da Pluggy
// Variáveis de ambiente necessárias na Vercel:
//   PLUGGY_CLIENT_ID
//   PLUGGY_CLIENT_SECRET
//   ALLOWED_ORIGIN (opcional, padrão: https://zamblma.github.io)

export default async function handler(req, res) {
    setSecureCors(req, res, 'GET, POST, OPTIONS');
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

        const requestToken = async (bodyObj) => {
            const r = await fetch('https://api.pluggy.ai/connect_token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-API-KEY': authData.apiKey
                },
                body: JSON.stringify(bodyObj)
            });
            const d = await r.json().catch(() => ({}));
            return { r, d };
        };

        let { r: tokRes, d: tokData } = await requestToken(tokenBody);
        // Fallback sem `options` caso alguma conta Pluggy restrinja o campo `options.clientUserId`
        if (!tokRes.ok && tokRes.status === 400) {
            ({ r: tokRes, d: tokData } = await requestToken(itemId ? { itemId } : {}));
        }

        if (!tokRes.ok || !tokData.accessToken) {
            const pluggyDetail = tokData?.message || tokData?.error || tokData?.code || `HTTP ${tokRes.status}`;
            const isLimit = /limit|quota|maximum|plan|upgrade|items/i.test(String(pluggyDetail));
            return res.status(tokRes.status || 500).json({
                error: isLimit
                    ? `Limite do plano gratuito da Pluggy atingido (${pluggyDetail}).`
                    : `Não foi possível gerar o Connect Token da Pluggy (${pluggyDetail}).`,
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
