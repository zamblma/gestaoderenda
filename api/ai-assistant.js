import { verifyFirebaseUser, checkRateLimit, getClientIp } from '../backend-pluggy/api/_security.js';

// Vercel Serverless Function — Assistente Financeiro Conversacional (Estilo Pierre)
// Suporta 100% GRÁTIS (sem cartão de crédito):
//   - GEMINI_API_KEY (Google AI Studio — https://aistudio.google.com/apikey)
//   - ou GROQ_API_KEY (Groq Cloud — https://console.groq.com/keys)
// Se nenhuma chave estiver configurada na Vercel, retorna { mode: 'local_fallback', reason: 'no_key' }
// para o frontend usar o motor local gratuito sem erros.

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
    } else if (sameOriginHttps) {
        res.setHeader('Access-Control-Allow-Origin', sameOriginHttps);
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function buildSystemPrompt(context) {
    return [
        'Você é o Aureon Copilot, um consultor e assistente financeiro pessoal brasileiro (no estilo do Pierre Finance): humano, amigável, direto, conversacional e muito prático.',
        'Responda SEMPRE em português do Brasil (pt-BR), como uma conversa natural de WhatsApp/consultor amigo — sem robô, sem enrolação.',
        'Regras importantes:',
        '1. Use APENAS os números reais do usuário no JSON abaixo. Nunca invente transações nem saldos.',
        '2. Quando o usuário perguntar sobre "ficar no verde / no azul", "quanto posso gastar", ou informar valores que vai receber/gastar (ex.: 740 + 600), faça a matemática exata passo a passo (mostrando tanto o cenário para empatar no verde quanto guardando a meta de economia).',
        '3. Sempre dê 1 ou 2 dicas práticas e personalizadas olhando as categorias/assinaturas/faturas reais do usuário.',
        '4. Formate valores em R$ (ex.: R$ 49,57). Use **negrito** para números-chave e bullets "•" curtos. Nunca use itálico com asterisco simples (*).',
        '',
        `DADOS REAIS DO USUÁRIO (${context.period || 'Mês atual'}):`,
        JSON.stringify(context).slice(0, 11000)
    ].join('\n');
}

let cachedWorkingStudioModel = null;

async function callGeminiEndpoint({ label, url, apiKey, model, systemText, contents, useSystemRole }) {
    const generationConfig = { temperature: 0.45, maxOutputTokens: 1200 };
    const systemInstruction = useSystemRole
        ? { role: 'system', parts: [{ text: systemText }] }
        : { parts: [{ text: systemText }] };

    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
        },
        body: JSON.stringify({ systemInstruction, contents, generationConfig }),
        signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        const cleanMsg = errTxt.replace(/\s+/g, ' ').slice(0, 160);
        return { ok: false, status: res.status, error: `${label}/${model}:HTTP_${res.status}:${cleanMsg}` };
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    // Ignora partes marcadas como thought (pensamento interno de modelos recentes)
    const reply = parts.filter(p => !p?.thought && p?.text).map(p => p.text).join('').trim()
        || parts.map(p => p?.text || '').join('').trim();
    if (reply) return { ok: true, provider: 'gemini', model, reply };
    return { ok: false, status: 200, error: `${label}/${model}:empty_reply` };
}

async function discoverStudioModels(apiKey) {
    try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
            headers: { 'x-goog-api-key': apiKey },
            signal: AbortSignal.timeout(6000)
        });
        if (!res.ok) return [];
        const data = await res.json();
        const models = Array.isArray(data?.models) ? data.models : [];
        const candidates = models
            .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
            .map(m => String(m.name || '').replace(/^models\//, ''))
            .filter(name =>
                /^gemini-/i.test(name) &&
                !/embedding|imagen|veo|tts|audio|live|robotics|computer-use|deep-research|vision|aqa|image|exp-image/i.test(name) &&
                !/^gemini-(1\.0|1\.5|2\.0|2\.5)-/i.test(name)
            );

        // Prioriza modelos Flash/Lite mais recentes (rápidos e com maior cota gratuita)
        const score = (name) => {
            const verMatch = name.match(/^gemini-(\d+(?:\.\d+)?)/i);
            const ver = verMatch ? parseFloat(verMatch[1]) : 0;
            let s = ver * 100;
            if (/flash-lite/i.test(name)) s += 40;
            else if (/flash/i.test(name)) s += 35;
            else if (/pro/i.test(name)) s += 10;
            if (/latest/i.test(name)) s += 20;
            if (/preview/i.test(name)) s -= 5;
            return s;
        };
        return candidates.sort((a, b) => score(b) - score(a));
    } catch {
        return [];
    }
}

async function callGemini(apiKey, systemText, history, question) {
    const contents = [
        ...history.map(h => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: String(h.text || '').slice(0, 1000) }]
        })),
        { role: 'user', parts: [{ text: question }] }
    ];

    const errors = [];
    const tried = new Set();

    // 1) Tenta aliases oficiais evergreen do Google AI Studio (+ último modelo que funcionou no cache)
    const fastCandidates = [
        cachedWorkingStudioModel,
        'gemini-flash-lite-latest',
        'gemini-flash-latest'
    ].filter(Boolean);

    let studioAuthBlocked = false;
    for (const model of fastCandidates) {
        if (tried.has(model)) continue;
        tried.add(model);
        try {
            const r = await callGeminiEndpoint({
                label: 'aistudio',
                url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                apiKey,
                model,
                systemText,
                contents,
                useSystemRole: false
            });
            if (r.ok) {
                cachedWorkingStudioModel = model;
                return r;
            }
            errors.push(r.error);
            if (r.status === 401 || r.status === 403) {
                studioAuthBlocked = true;
                break;
            }
        } catch (err) {
            errors.push(`aistudio/${model}:${err.message}`);
        }
    }

    // 2) Auto-descoberta dos modelos ativos nesta conta do Google AI Studio (à prova de futuras aposentações!)
    if (!studioAuthBlocked) {
        const discovered = await discoverStudioModels(apiKey);
        for (const model of discovered.slice(0, 4)) {
            if (tried.has(model)) continue;
            tried.add(model);
            try {
                const r = await callGeminiEndpoint({
                    label: 'aistudio-auto',
                    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                    apiKey,
                    model,
                    systemText,
                    contents,
                    useSystemRole: false
                });
                if (r.ok) {
                    cachedWorkingStudioModel = model;
                    return r;
                }
                errors.push(r.error);
                if (r.status === 401 || r.status === 403) break;
            } catch (err) {
                errors.push(`aistudio-auto/${model}:${err.message}`);
            }
        }
    }

    // 3) Fallback Vertex Express somente se a chave AQ.* tiver sido bloqueada no AI Studio
    if (studioAuthBlocked && apiKey.startsWith('AQ.')) {
        for (const model of ['gemini-flash-latest', 'gemini-2.5-flash']) {
            try {
                const r = await callGeminiEndpoint({
                    label: 'vertex',
                    url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent`,
                    apiKey,
                    model,
                    systemText,
                    contents,
                    useSystemRole: true
                });
                if (r.ok) return r;
                errors.push(r.error);
                if (r.status === 401 || r.status === 403) break;
            } catch (err) {
                errors.push(`vertex/${model}:${err.message}`);
            }
        }
    }

    return { ok: false, error: errors.join(' | ') || 'gemini_failed' };
}

async function callGroq(apiKey, systemText, history, question) {
    const messages = [
        { role: 'system', content: systemText },
        ...history.map(h => ({
            role: h.role === 'user' ? 'user' : 'assistant',
            content: String(h.text || '').slice(0, 1000)
        })),
        { role: 'user', content: question }
    ];
    try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'llama-3.3-70b-versatile',
                messages,
                temperature: 0.45,
                max_tokens: 700
            })
        });
        if (!res.ok) return { ok: false, error: `groq:HTTP_${res.status}` };
        const data = await res.json();
        const reply = data?.choices?.[0]?.message?.content?.trim();
        if (reply) return { ok: true, provider: 'groq', model: 'llama-3.3-70b', reply };
        return { ok: false, error: 'groq_empty' };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

export default async function handler(req, res) {
    setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

    const authUser = await verifyFirebaseUser(req);
    if (!authUser.ok) {
        return res.status(authUser.status).json({ error: authUser.error });
    }
    const rl = checkRateLimit(`ai:${authUser.uid}:${getClientIp(req)}`, 25, 60 * 1000);
    if (!rl.allowed) {
        return res.status(429).json({ ok: true, mode: 'local_fallback', reason: 'rate_limited' });
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    const groqKey = (process.env.GROQ_API_KEY || '').trim();
    if (!geminiKey && !groqKey) {
        return res.status(200).json({ ok: true, mode: 'local_fallback', reason: 'no_key' });
    }

    const question = String(req.body?.question || '').trim().slice(0, 800);
    const context = req.body?.context || {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];
    if (!question) {
        return res.status(400).json({ error: 'Informe uma pergunta.' });
    }

    const systemText = buildSystemPrompt(context);
    let lastReason = '';

    if (geminiKey) {
        const gRes = await callGemini(geminiKey, systemText, history, question);
        if (gRes.ok) {
            return res.status(200).json({ ok: true, mode: 'gemini', model: gRes.model, reply: gRes.reply });
        }
        lastReason = gRes.error;
    }

    if (groqKey) {
        const qRes = await callGroq(groqKey, systemText, history, question);
        if (qRes.ok) {
            return res.status(200).json({ ok: true, mode: 'groq', model: qRes.model, reply: qRes.reply });
        }
        lastReason = qRes.error;
    }

    return res.status(200).json({ ok: true, mode: 'local_fallback', reason: lastReason || 'provider_error' });
}
