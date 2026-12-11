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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

async function callGemini(apiKey, systemText, history, question) {
    const contents = [
        ...history.map(h => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: String(h.text || '').slice(0, 1000) }]
        })),
        { role: 'user', parts: [{ text: question }] }
    ];

    const isVertexExpress = apiKey.startsWith('AQ.');
    const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'];
    let lastErr = '';
    for (const model of models) {
        const endpoint = isVertexExpress
            ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
            : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemInstruction: { role: 'system', parts: [{ text: systemText }] },
                    contents,
                    generationConfig: { temperature: 0.45, maxOutputTokens: 700 }
                })
            });
            if (!res.ok) {
                const errTxt = await res.text().catch(() => '');
                lastErr = `${model}:HTTP_${res.status}:${errTxt.slice(0, 120)}`;
                continue;
            }
            const data = await res.json();
            const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (reply) return { ok: true, provider: 'gemini', model, reply };
        } catch (err) {
            lastErr = `${model}:${err.message}`;
        }
    }
    return { ok: false, error: lastErr || 'gemini_failed' };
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
