// Vercel Serverless Function (Opcional) — Assistente Financeiro via Gemini API (Cota Gratuita Google AI Studio)
// Se GEMINI_API_KEY não estiver configurada na Vercel, retorna { mode: 'local_fallback' } com HTTP 200
// para o frontend usar o motor local 100% gratuito e privado sem gerar nenhum erro.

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

export default async function handler(req, res) {
    setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        return res.status(200).json({ ok: true, mode: 'local_fallback' });
    }

    const question = String(req.body?.question || '').trim().slice(0, 600);
    const context = req.body?.context || {};
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    if (!question) {
        return res.status(400).json({ error: 'Informe uma pergunta.' });
    }

    const systemText = [
        'Você é o Aureon Copilot, um assistente financeiro pessoal brasileiro (estilo Pierre Finance), direto, inteligente, empático e extremamente preciso com números.',
        'Responda em português do Brasil (pt-BR), de forma clara e objetiva (use bullets curtos quando listar itens), usando APENAS os dados reais do usuário abaixo.',
        'Se o usuário informar valores futuros que vai receber (ex.: renda extra, bônus ou parcelas de salário) ou gastar, faça a soma exata e simule o novo saldo do mês e o novo limite diário com precisão.',
        'Formate valores em R$ (ex.: R$ 1.340,00). Nunca invente lançamentos nem use itálico com asterisco simples (*).',
        '',
        `DADOS REAIS DO USUÁRIO (${context.period || 'Mês atual'}):`,
        JSON.stringify(context).slice(0, 9000)
    ].join('\n');

    const contents = [
        ...history.map(h => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: String(h.text || '').slice(0, 800) }]
        })),
        { role: 'user', parts: [{ text: question }] }
    ];

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    for (const model of models) {
        try {
            const geminiRes = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        systemInstruction: { parts: [{ text: systemText }] },
                        contents,
                        generationConfig: { temperature: 0.3, maxOutputTokens: 550 }
                    })
                }
            );
            if (!geminiRes.ok) continue;
            const data = await geminiRes.json();
            const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (reply) {
                return res.status(200).json({ ok: true, mode: 'gemini', model, reply });
            }
        } catch (err) {
            // tenta próximo modelo
        }
    }

    return res.status(200).json({ ok: true, mode: 'local_fallback' });
}
