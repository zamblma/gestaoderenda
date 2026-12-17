// Módulo interno de segurança compartilhado pelas Serverless Functions da Vercel
// (Prefixo "_" evita exposição como rota HTTP pública na Vercel)
// Verifica Firebase ID Token via Identity Toolkit + CORS consistente + Rate Limiting.

const FIREBASE_WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyBfXsa-oT_gJJjhI42euD5HyBNoc3FHwkI';

// Cache curto de tokens verificados (3 min) para evitar latência extra em syncs seguidos
const verifiedTokenCache = new Map();
const TOKEN_CACHE_TTL_MS = 3 * 60 * 1000;

// Rate limit em janela deslizante (em memória por instância serverless)
const rateBuckets = new Map();

export function setSecureCors(req, res, methods = 'GET, POST, OPTIONS') {
    const allowedList = String(process.env.ALLOWED_ORIGIN || 'https://zamblma.github.io')
        .split(',')
        .map(s => s.trim().replace(/\/+$/, ''))
        .filter(Boolean);
    const origin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const rawHost = String(req.headers.host || '').trim();
    const sameOrigins = new Set([
        fwdHost ? `https://${fwdHost}` : '',
        rawHost ? `https://${rawHost}` : ''
    ].filter(Boolean));

    const isAllowedVercel = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin);
    if (
        origin && (
            sameOrigins.has(origin) ||
            allowedList.includes(origin) ||
            origin === 'https://zamblma.github.io' ||
            isAllowedVercel ||
            origin.startsWith('http://localhost:') ||
            origin.startsWith('http://127.0.0.1:')
        )
    ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    } else if (!origin && fwdHost) {
        res.setHeader('Access-Control-Allow-Origin', `https://${fwdHost}`);
    } else {
        res.setHeader('Access-Control-Allow-Origin', allowedList[0] || (fwdHost ? `https://${fwdHost}` : 'https://zamblma.github.io'));
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Firebase-Token');
}

export function getClientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(bucketKey, maxRequests = 30, windowMs = 60 * 1000) {
    const now = Date.now();
    const entry = rateBuckets.get(bucketKey);
    if (!entry || now >= entry.resetAt) {
        rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
        if (rateBuckets.size > 2000) {
            for (const [k, v] of rateBuckets.entries()) {
                if (now >= v.resetAt) rateBuckets.delete(k);
            }
        }
        return { allowed: true, remaining: maxRequests - 1 };
    }
    if (entry.count >= maxRequests) {
        return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
    }
    entry.count += 1;
    return { allowed: true, remaining: maxRequests - entry.count };
}

export function isValidPluggyItemId(id) {
    return typeof id === 'string' && /^[0-9a-f-]{32,64}$/i.test(id.trim());
}

function extractBearerToken(req) {
    const authHeader = String(req.headers.authorization || req.headers.Authorization || '').trim();
    const bearerMatch = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
    if (bearerMatch) return bearerMatch[1];

    const altHeader = String(req.headers['x-firebase-token'] || req.headers['X-Firebase-Token'] || '').trim();
    if (/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(altHeader)) return altHeader;

    return '';
}

export async function verifyFirebaseUser(req) {
    const idToken = extractBearerToken(req);
    if (!idToken) {
        return { ok: false, status: 401, error: 'Sessão não autenticada. Recarregue a página (Ctrl+F5) e faça login no Aureon.' };
    }

    const cacheKey = idToken.slice(-48);
    const cached = verifiedTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.token === idToken) {
        return { ok: true, uid: cached.uid, email: cached.email, emailVerified: cached.emailVerified };
    }

    try {
        const res = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
                signal: AbortSignal.timeout(5000)
            }
        );
        if (!res.ok) {
            return { ok: false, status: 401, error: 'Token de autenticação inválido ou expirado. Recarregue o Aureon.' };
        }
        const data = await res.json();
        const user = Array.isArray(data?.users) ? data.users[0] : null;
        if (!user || !user.localId || user.disabled) {
            return { ok: false, status: 401, error: 'Conta de usuário inválida ou desativada.' };
        }
        const info = {
            token: idToken,
            uid: user.localId,
            email: user.email || '',
            emailVerified: !!user.emailVerified,
            expiresAt: Date.now() + TOKEN_CACHE_TTL_MS
        };
        verifiedTokenCache.set(cacheKey, info);
        if (verifiedTokenCache.size > 500) {
            const now = Date.now();
            for (const [k, v] of verifiedTokenCache.entries()) {
                if (v.expiresAt <= now) verifiedTokenCache.delete(k);
            }
        }
        return { ok: true, uid: info.uid, email: info.email, emailVerified: info.emailVerified };
    } catch (err) {
        return { ok: false, status: 503, error: 'Não foi possível validar sua sessão no Firebase agora.' };
    }
}
