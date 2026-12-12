// Módulo interno de segurança compartilhado pelas Serverless Functions da Vercel
// (Prefixo "_" evita exposição como rota HTTP pública na Vercel)
// Verifica Firebase ID Token via Identity Toolkit + aplica Rate Limiting em memória.

const FIREBASE_WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyBfXsa-oT_gJJjhI42euD5HyBNoc3FHwkI';

// Cache curto de tokens verificados (3 min) para evitar latência extra em syncs seguidos
const verifiedTokenCache = new Map();
const TOKEN_CACHE_TTL_MS = 3 * 60 * 1000;

// Rate limit em janela deslizante (em memória por instância serverless)
const rateBuckets = new Map();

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

export async function verifyFirebaseUser(req) {
    const authHeader = String(req.headers.authorization || req.headers.Authorization || '').trim();
    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
    if (!match) {
        return { ok: false, status: 401, error: 'Sessão não autenticada. Faça login no Aureon para usar esta API.' };
    }
    const idToken = match[1];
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
