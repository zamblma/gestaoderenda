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

    const question = String(req.body?.question || '').trim().slice(0, 500);
    const context = req.body?.context || {};
    if (!question) {
        return res.status(400).json({ error: 'Informe uma pergunta.' });
    }

    try {
        const prompt = [
            'Você é o Aureon Copilot, um assistente financeiro pessoal brasileiro (estilo Pierre Finance), direto, amigável e prático.',
            'Responda em português do Brasil (pt-BR), de forma concisa (máx. 6 linhas ou bullets curtos), usando APENAS os números reais fornecidos no resumo abaixo.',
            'Formate valores em R$ (ex.: R$ 1.250,00). Nunca invente números.',
            '',
            `RESUMO FINANCEIRO DO USUÁRIO (${context.period || 'Mês atual'}):`,
            JSON.stringify(context).slice(0, 6000),
            '',
            `PERGUNTA DO USUÁRIO: ${question}`
        ].join('\n');

        const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.35, maxOutputTokens: 450 }
                })
            }
        );

        if (!geminiRes.ok) {
            return res.status(200).json({ ok: true, mode: 'local_fallback', reason: `http_${geminiRes.status}` });
        }
        const data = await geminiRes.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!reply) {
            return res.status(200).json({ ok: true, mode: 'local_fallback' });
        }

        return res.status(200).json({ ok: true, mode: 'gemini', reply });
    } catch (err) {
        return res.status(200).json({ ok: true, mode: 'local_fallback', reason: err.message });
    }
}
