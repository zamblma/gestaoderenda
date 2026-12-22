/* ============================================================
   AUREON — Gestão Inteligente de Renda & Patrimônio
   ============================================================ */

/* ---------- FIREBASE CONFIG ---------- */
const firebaseConfig = {
    apiKey: "AIzaSyBfXsa-oT_gJJjhI42euD5HyBNoc3FHwkI",
    authDomain: "projetoderenda-9a4f1.firebaseapp.com",
    projectId: "projetoderenda-9a4f1",
    storageBucket: "projetoderenda-9a4f1.firebasestorage.app",
    messagingSenderId: "400536033296",
    appId: "1:400536033296:web:a060b620c5d53e03a69295"
};

let auth = null;
let db = null;
try {
    if (typeof firebase !== 'undefined') {
        firebase.initializeApp(firebaseConfig);
        auth = firebase.auth();
        db = firebase.firestore();
    }
} catch (e) {
    console.warn('Firebase init fallback to local mode:', e.message);
}

/* ---------- GLOBAL STATE ---------- */
const renderedPages = {};
const chartInstances = {};
let currentUser = null;
let isDemoMode = localStorage.getItem('aureonDemoMode') === 'true' || localStorage.getItem('nexusDemoMode') === 'true';
let profiles = [];
let currentProfileId = localStorage.getItem('aureonProfileId') || localStorage.getItem('nexusProfileId') || 'default';
let isSessionLocked = false;
let inactivityTimer = null;
let sessionApiSecret = '';

const _now = new Date();
let selectedYear = _now.getFullYear();
let selectedMonth = _now.getMonth();

let incomeClassFilter = 'todas';
let parsedStatementRows = [];
let confirmCallback = null;

let marketRates = {
    selic: 11.25,
    cdi: 11.15,
    ipca: 4.50,
    usd: 5.78,
    eur: 6.18,
    btc: 512000
};

const DEFAULT_USER_PREFS = {
    currency: 'BRL',
    theme: 'dark',
    privacy: false,
    budgetAlerts: true,
    autoLockMinutes: 15,
    experienceMode: 'simple',
    onboardingDone: false,
    hideGettingStarted: false,
    pluggyAutoSyncHourly: true,
    savingsTargetPct: 20
};

const _core = window.AureonCore || {};
const safeGetJSON = (k, fb) => (_core.safeStorageGetJSON ? _core.safeStorageGetJSON(k, fb) : (() => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? fb; } catch { return fb; } })());
const safeSetJSON = (k, v) => (_core.safeStorageSetJSON ? _core.safeStorageSetJSON(k, v) : (() => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } })());
const roundCents = (v) => (_core.roundCents ? _core.roundCents(v) : (Math.round(((parseFloat(v) || 0) + Number.EPSILON) * 100) / 100));
const addMoney = (a, b) => (_core.addMoney ? _core.addMoney(a, b) : roundCents((parseFloat(a) || 0) + (parseFloat(b) || 0)));
const subMoney = (a, b) => (_core.subMoney ? _core.subMoney(a, b) : roundCents((parseFloat(a) || 0) - (parseFloat(b) || 0)));
const sumMoney = (items, fn) => (_core.sumMoney ? _core.sumMoney(items, fn) : roundCents((items || []).reduce((s, x) => s + (parseFloat(fn ? fn(x) : x) || 0), 0)));

let userPrefs = {
    ...DEFAULT_USER_PREFS,
    ...(safeGetJSON('aureonPrefs', null) || safeGetJSON('nexusPrefs', null) || {})
};
if (typeof userPrefs.autoLockMinutes === 'undefined') userPrefs.autoLockMinutes = 15;
if (!userPrefs.experienceMode) userPrefs.experienceMode = 'simple';
if (typeof userPrefs.pluggyAutoSyncHourly === 'undefined') userPrefs.pluggyAutoSyncHourly = true;
if (typeof userPrefs.savingsTargetPct === 'undefined') userPrefs.savingsTargetPct = 20;

function isInternalTransfer(t) {
    return !!(t && (t.ignorarNosTotais === true || t.categoria === 'Transferência Interna'));
}

const BANK_BRANDS = {
    // Digitais & Carteiras
    'Nubank': { abbr: 'NU', color: '#8A05BE', gradient: 'linear-gradient(135deg, #8A05BE, #530082)' },
    'Banco Inter': { abbr: 'IN', color: '#FF7A00', gradient: 'linear-gradient(135deg, #FF7A00, #E65100)' },
    'C6 Bank': { abbr: 'C6', color: '#334155', gradient: 'linear-gradient(135deg, #334155, #0F172A)' },
    'Mercado Pago': { abbr: 'MP', color: '#009EE3', gradient: 'linear-gradient(135deg, #009EE3, #006494)' },
    'PicPay': { abbr: 'PP', color: '#11C76F', gradient: 'linear-gradient(135deg, #11C76F, #059669)' },
    'PagBank': { abbr: 'PB', color: '#00A868', gradient: 'linear-gradient(135deg, #00A868, #047857)' },
    'Neon': { abbr: 'NE', color: '#00B8D4', gradient: 'linear-gradient(135deg, #00D2DF, #0284C7)' },
    'Next': { abbr: 'NX', color: '#00C853', gradient: 'linear-gradient(135deg, #00C853, #0F766E)' },
    'Will Bank': { abbr: 'WB', color: '#EAB308', gradient: 'linear-gradient(135deg, #FACC15, #CA8A04)' },
    'Cora': { abbr: 'CO', color: '#FE3E6D', gradient: 'linear-gradient(135deg, #FE3E6D, #BE123C)' },
    'Asaas': { abbr: 'AS', color: '#0030B9', gradient: 'linear-gradient(135deg, #1D4ED8, #1E3A8A)' },
    'Stone': { abbr: 'ST', color: '#00A868', gradient: 'linear-gradient(135deg, #10B981, #065F46)' },
    'Efí Bank': { abbr: 'EF', color: '#F37021', gradient: 'linear-gradient(135deg, #F37021, #007A87)' },
    'InfinitePay': { abbr: 'IP', color: '#4F46E5', gradient: 'linear-gradient(135deg, #4F46E5, #1E1B4B)' },
    'RecargaPay': { abbr: 'RP', color: '#2563EB', gradient: 'linear-gradient(135deg, #3B82F6, #1E40AF)' },
    // Tradicionais
    'Itaú': { abbr: 'IT', color: '#EC7000', gradient: 'linear-gradient(135deg, #EC7000, #B44B00)' },
    'Bradesco': { abbr: 'BR', color: '#CC092F', gradient: 'linear-gradient(135deg, #CC092F, #88001B)' },
    'Santander': { abbr: 'SA', color: '#EC0000', gradient: 'linear-gradient(135deg, #EC0000, #990000)' },
    'Banco do Brasil': { abbr: 'BB', color: '#CA8A04', gradient: 'linear-gradient(135deg, #EAB308, #1D4ED8)' },
    'Caixa': { abbr: 'CX', color: '#005CA9', gradient: 'linear-gradient(135deg, #005CA9, #F39200)' },
    'Banrisul': { abbr: 'BS', color: '#0055A5', gradient: 'linear-gradient(135deg, #0055A5, #003566)' },
    'Banco Safra': { abbr: 'SF', color: '#B45309', gradient: 'linear-gradient(135deg, #1E293B, #B45309)' },
    'Banco Original': { abbr: 'OR', color: '#16A34A', gradient: 'linear-gradient(135deg, #16A34A, #14532D)' },
    'Banco Pan': { abbr: 'PN', color: '#00AEEF', gradient: 'linear-gradient(135deg, #00AEEF, #0369A1)' },
    'Banco BMG': { abbr: 'BM', color: '#F97316', gradient: 'linear-gradient(135deg, #F97316, #C2410C)' },
    'Banco Daycoval': { abbr: 'DY', color: '#0F3D6E', gradient: 'linear-gradient(135deg, #1E40AF, #0F172A)' },
    'BRB': { abbr: 'BRB', color: '#0284C7', gradient: 'linear-gradient(135deg, #0284C7, #1E3A8A)' },
    // Cooperativas
    'Sicredi': { abbr: 'SI', color: '#3FA110', gradient: 'linear-gradient(135deg, #3FA110, #166534)' },
    'Sicoob': { abbr: 'SC', color: '#00AE9D', gradient: 'linear-gradient(135deg, #003641, #00AE9D)' },
    'Unicred': { abbr: 'UC', color: '#065F46', gradient: 'linear-gradient(135deg, #059669, #064E3B)' },
    'Ailos': { abbr: 'AI', color: '#0284C7', gradient: 'linear-gradient(135deg, #0284C7, #0F766E)' },
    // Corretoras & Internacional
    'XP Investimentos': { abbr: 'XP', color: '#EAB308', gradient: 'linear-gradient(135deg, #EAB308, #854D0E)' },
    'BTG Pactual': { abbr: 'BTG', color: '#003682', gradient: 'linear-gradient(135deg, #003682, #001B44)' },
    'Rico': { abbr: 'RC', color: '#FF5900', gradient: 'linear-gradient(135deg, #FF5900, #312E81)' },
    'Clear': { abbr: 'CL', color: '#0EA5E9', gradient: 'linear-gradient(135deg, #0EA5E9, #0369A1)' },
    'Ágora': { abbr: 'AG', color: '#047857', gradient: 'linear-gradient(135deg, #10B981, #064E3B)' },
    'Genial': { abbr: 'GN', color: '#0284C7', gradient: 'linear-gradient(135deg, #38BDF8, #1D4ED8)' },
    'Toro': { abbr: 'TR', color: '#7C3AED', gradient: 'linear-gradient(135deg, #7C3AED, #4C1D95)' },
    'Nomad': { abbr: 'NM', color: '#EAB308', gradient: 'linear-gradient(135deg, #EAB308, #18181B)' },
    'Avenue': { abbr: 'AV', color: '#1D4ED8', gradient: 'linear-gradient(135deg, #2563EB, #0F172A)' },
    'Wise': { abbr: 'WS', color: '#65A30D', gradient: 'linear-gradient(135deg, #84CC16, #365314)' },
    // Cripto
    'Binance': { abbr: 'BN', color: '#D97706', gradient: 'linear-gradient(135deg, #F59E0B, #92400E)' },
    'Mercado Bitcoin': { abbr: 'MB', color: '#EA580C', gradient: 'linear-gradient(135deg, #F97316, #9A3412)' },
    'Coinbase': { abbr: 'CB', color: '#0052FF', gradient: 'linear-gradient(135deg, #0052FF, #1E3A8A)' },
    // Extras Open Finance Brasil
    'Banco Sofisa': { abbr: 'SO', color: '#059669', gradient: 'linear-gradient(135deg, #10B981, #0369A1)' },
    'Banco BV': { abbr: 'BV', color: '#1D4ED8', gradient: 'linear-gradient(135deg, #2563EB, #1E3A8A)' },
    'Digio': { abbr: 'DG', color: '#1E3A8A', gradient: 'linear-gradient(135deg, #2563EB, #0F172A)' },
    'Porto Bank': { abbr: 'PB', color: '#00A1FC', gradient: 'linear-gradient(135deg, #00A1FC, #0369A1)' },
    '99Pay': { abbr: '99', color: '#EAB308', gradient: 'linear-gradient(135deg, #FACC15, #CA8A04)' },
    'Banco Carrefour': { abbr: 'CF', color: '#1D4ED8', gradient: 'linear-gradient(135deg, #2563EB, #DC2626)' },
    'Ame Digital': { abbr: 'AM', color: '#EC4899', gradient: 'linear-gradient(135deg, #EC4899, #7C3AED)' },
    'BS2': { abbr: 'BS2', color: '#0284C7', gradient: 'linear-gradient(135deg, #0284C7, #0F172A)' }
};

const BANK_DETECTION_RULES = [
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

function resolveBankName(rawInstituicao, accountLabel = '') {
    const clean = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const isAgg = s => /meupluggy|pluggy|open finance|open banking/.test(s);
    const rawStr = String(rawInstituicao || '').trim();
    const accStr = String(accountLabel || '').trim();
    const normRaw = clean(rawStr);
    const normAcc = clean(accStr);

    // Se já bate exato com uma marca conhecida (ex: "Santander", "PicPay", "Itaú")
    if (BANK_BRANDS[rawStr]) return rawStr;

    // Quando o conector é agregador ("MeuPluggy"), prioriza identificar pelo nome da conta/cartão!
    const primary = isAgg(normRaw) ? normAcc : `${normRaw} ${normAcc}`;
    for (const [rx, canonical] of BANK_DETECTION_RULES) {
        if (rx.test(primary)) return canonical;
    }
    const combined = `${normAcc} ${normRaw}`;
    for (const [rx, canonical] of BANK_DETECTION_RULES) {
        if (rx.test(combined)) return canonical;
    }
    return rawStr || accStr || 'Banco';
}

const BANK_SVG_LOGOS = {
    'PicPay': '<svg viewBox="0 0 28 28" fill="none"><rect x="4" y="4" width="12.5" height="12.5" rx="3.2" stroke="#fff" stroke-width="2.3"/><rect x="13" y="13" width="10.5" height="10.5" rx="2.6" fill="#fff"/><path d="M9.5 8.2v4.6M7.2 10.5h4.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
    'Santander': '<svg viewBox="0 0 28 28" fill="none"><path d="M14.2 5.2c1.2 2.4 3.4 3.8 3.4 6.6 0 1.8-1 3-2.2 3.8.5-1.1.3-2.4-.7-3.4-1.3-1.4-2.8-2.6-2.8-4.7 0-.9.4-1.7.9-2.3.5 0 1 0 1.4 0Z" fill="#fff"/><path d="M9.5 11.4c-.9 1.3-1.5 2.6-1.5 4.2 0 3.3 2.7 5.7 6 5.7s6-2.4 6-5.7c0-1.6-.6-2.9-1.5-4.1-.2 2.4-2 4.1-4.5 4.1s-4.3-1.7-4.5-4.2Z" fill="#fff"/></svg>',
    'Itaú': '<svg viewBox="0 0 28 28" fill="none"><rect x="3" y="3" width="22" height="22" rx="6" fill="#003399" fill-opacity="0.35"/><text x="14" y="18.2" text-anchor="middle" fill="#FFEB3B" font-family="Plus Jakarta Sans,Inter,sans-serif" font-weight="800" font-size="10.5" letter-spacing="-0.4">Itaú</text></svg>',
    'Nubank': '<svg viewBox="0 0 28 28" fill="none"><path d="M5.5 19V11.8c0-2.1 1.4-3.4 3.2-3.4 1.9 0 3.2 1.3 3.2 3.4V19" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><path d="M16.1 9v7.2c0 2.1 1.4 3.4 3.2 3.4 1.9 0 3.2-1.3 3.2-3.4V9" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>',
    'Banco Inter': '<svg viewBox="0 0 28 28" fill="none"><circle cx="14" cy="7.5" r="2.1" fill="#fff"/><path d="M14 11.5v9.2M8.5 14.5c1.5-1.5 3.3-2.2 5.5-2.2s4 .7 5.5 2.2" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
    'Bradesco': '<svg viewBox="0 0 28 28" fill="none"><path d="M6.5 18.5c1.8-4.5 4.6-6.8 7.5-6.8s5.7 2.3 7.5 6.8" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M9.5 20.5c1.3-3 2.8-4.5 4.5-4.5s3.2 1.5 4.5 4.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M14 7v14" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
    'Banco do Brasil': '<svg viewBox="0 0 28 28" fill="none"><path d="M14 4.5 22 10l-8 5.5L6 10l8-5.5Z" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 12.5 22 18l-8 5.5L6 18l8-5.5Z" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    'Caixa': '<svg viewBox="0 0 28 28" fill="none"><path d="M7 7.5 14 14l-7 6.5" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 7.5 14 14l7 6.5" stroke="#F97316" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'C6 Bank': '<svg viewBox="0 0 28 28" fill="none"><text x="14" y="18.5" text-anchor="middle" fill="#fff" font-family="Plus Jakarta Sans,Inter,sans-serif" font-weight="800" font-size="13" letter-spacing="-0.8">C6</text></svg>',
    'Mercado Pago': '<svg viewBox="0 0 28 28" fill="none"><ellipse cx="14" cy="14" rx="9.5" ry="6.5" stroke="#fff" stroke-width="2.1"/><path d="M8.5 14.2c1.8-1.8 3.6-1.8 5.5 0s3.7 1.8 5.5 0" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>',
    'PagBank': '<svg viewBox="0 0 28 28" fill="none"><circle cx="14" cy="14" r="8.2" stroke="#fff" stroke-width="2.2"/><circle cx="14" cy="14" r="3.6" fill="#FDE047"/></svg>',
    'XP Investimentos': '<svg viewBox="0 0 28 28" fill="none"><text x="14" y="18.5" text-anchor="middle" fill="#fff" font-family="Plus Jakarta Sans,Inter,sans-serif" font-weight="900" font-size="13" letter-spacing="-0.6">XP</text></svg>',
    'BTG Pactual': '<svg viewBox="0 0 28 28" fill="none"><text x="14" y="17.8" text-anchor="middle" fill="#fff" font-family="Plus Jakarta Sans,Inter,sans-serif" font-weight="800" font-size="10.2" letter-spacing="0.4">BTG</text></svg>',
    'Sicredi': '<svg viewBox="0 0 28 28" fill="none"><path d="M14 5v18M5 14h18M7.6 7.6l12.8 12.8M20.4 7.6 7.6 20.4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
    'Sicoob': '<svg viewBox="0 0 28 28" fill="none"><path d="M14 5.5 22.5 20.5h-17L14 5.5Z" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 11.5 18 18.5h-8l4-7Z" fill="#A3E635"/></svg>',
    'Neon': '<svg viewBox="0 0 28 28" fill="none"><path d="M8 20V8l12 12V8" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'Next': '<svg viewBox="0 0 28 28" fill="none"><text x="14" y="17.5" text-anchor="middle" fill="#fff" font-family="Plus Jakarta Sans,Inter,sans-serif" font-weight="800" font-size="9.5">next</text></svg>',
    'Will Bank': '<svg viewBox="0 0 28 28" fill="none"><path d="M5.5 9.5 9.2 19.5 14 11.5l4.8 8 3.7-10" stroke="#18181B" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'Cora': '<svg viewBox="0 0 28 28" fill="none"><path d="M19.5 10.2a6.5 6.5 0 1 0 0 7.6" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg>',
    'Stone': '<svg viewBox="0 0 28 28" fill="none"><path d="M19 9.5c-1.4-1.3-3.5-1.6-5.5-1.2-2.6.5-4.2 2.2-3.8 4.1.4 1.8 2.4 2.3 5 2.7 2.8.4 4.4 1.4 4.4 3.3 0 2.2-2.3 3.7-5.4 3.7-2.2 0-4-.7-5.2-1.8" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>',
    'Binance': '<svg viewBox="0 0 28 28" fill="none"><path d="M14 5.5 18.5 10 14 14.5 9.5 10 14 5.5Z" fill="#fff"/><path d="M14 13.5 18.5 18 14 22.5 9.5 18 14 13.5Z" fill="#fff" fill-opacity="0.7"/><circle cx="6.5" cy="14" r="2" fill="#fff"/><circle cx="21.5" cy="14" r="2" fill="#fff"/></svg>',
    'Wise': '<svg viewBox="0 0 28 28" fill="none"><path d="M7 9h14l-4 5 4 5H7l4-5-4-5Z" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    'Nomad': '<svg viewBox="0 0 28 28" fill="none"><path d="M14 5 21 14l-7 9-7-9 7-9Z" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><circle cx="14" cy="14" r="2.2" fill="#fff"/></svg>'
};

function getBankLogoHTML(rawInstituicao, accountLabel = '', size = 'md') {
    const { name, brand } = getBankBrandInfo(rawInstituicao, accountLabel);
    const svg = BANK_SVG_LOGOS[name] || `<span class="bank-logo-abbr">${esc(brand.abbr)}</span>`;
    const cls = size === 'xs' ? 'bank-logo-mini' : 'bank-logo-badge';
    return `<div class="${cls}" style="background:${brand.gradient};" title="${esc(name)}">${svg}</div>`;
}

function getBankBrandInfo(rawInstituicao, accountLabel = '') {
    const resolvedName = resolveBankName(rawInstituicao, accountLabel);
    const brand = BANK_BRANDS[resolvedName] || {
        abbr: resolvedName.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'BK',
        color: '#38BDF8',
        gradient: 'linear-gradient(135deg, var(--accent), var(--indigo))'
    };
    return { name: resolvedName, brand };
}

/* ---------- UTILITY & FORMATTERS ---------- */
function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatMoney(v) {
    const cur = userPrefs.currency || 'BRL';
    if (_core.formatCurrencyBRL) {
        return _core.formatCurrencyBRL(v, cur, marketRates);
    }
    let num = roundCents(v);
    if (cur === 'USD' && marketRates.usd > 0) num = roundCents(num / marketRates.usd);
    if (cur === 'EUR' && marketRates.eur > 0) num = roundCents(num / marketRates.eur);
    if (Math.abs(num) < 0.005) num = 0;
    const locale = cur === 'USD' ? 'en-US' : cur === 'EUR' ? 'de-DE' : 'pt-BR';
    return new Intl.NumberFormat(locale, { style: 'currency', currency: cur }).format(num);
}

function formatBRL(v) {
    return formatMoney(v);
}

function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + (String(dateStr).includes('T') ? '' : 'T12:00:00'));
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('pt-BR');
}

function getCurrentTimeHHMM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function normalizeTimeHHMM(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/(\d{2}):(\d{2})/);
    if (!m) return '';
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (isNaN(hh) || isNaN(mm) || hh > 23 || mm > 59) return '';
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatDateTimeCell(dateStr, timeStr) {
    const dt = formatDate(dateStr);
    const tm = normalizeTimeHHMM(timeStr);
    if (!tm) return `<div class="tx-datetime-cell">${esc(dt)}</div>`;
    return `<div class="tx-datetime-cell"><div>${esc(dt)}</div><span class="tx-time-pill"><i class="fa-regular fa-clock"></i>${esc(tm)}</span></div>`;
}

function formatDateTimeInline(dateStr, timeStr) {
    const dt = formatDate(dateStr);
    const tm = normalizeTimeHHMM(timeStr);
    return tm ? `${dt} às ${tm}` : dt;
}

function txSortKey(t) {
    return `${String(t?.data || '')} ${normalizeTimeHHMM(t?.hora) || '00:00'}`;
}

function parseTxDate(dateStr) {
    if (!dateStr) return new Date();
    return new Date(dateStr + (String(dateStr).includes('T') ? '' : 'T12:00:00'));
}

function getMonthName(monthIndex) {
    const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    return months[((monthIndex % 12) + 12) % 12];
}

function getShortMonthName(monthIndex) {
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    return months[((monthIndex % 12) + 12) % 12];
}

function getTodayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
}

function isFutureDateIso(dateStr) {
    if (!dateStr) return false;
    const clean = String(dateStr).split('T')[0];
    return clean > getTodayIsoDate();
}

function isoDateOffset(monthsAgo, day) {
    const d = new Date(_now.getFullYear(), _now.getMonth() - monthsAgo, day);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const icons = {
        success: 'fa-circle-check',
        error: 'fa-circle-exclamation',
        warning: 'fa-triangle-exclamation',
        info: 'fa-circle-info'
    };
    const colors = {
        success: 'var(--success)',
        error: 'var(--error)',
        warning: 'var(--warning)',
        info: 'var(--accent)'
    };
    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}" style="color:${colors[type] || colors.info}; font-size:16px;"></i><span>${esc(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(20px)';
        toast.style.transition = 'all 0.2s ease';
        setTimeout(() => toast.remove(), 220);
    }, 3600);
}

/* ---------- THEME, PRIVACY, SIDEBAR & PERIOD ---------- */
function animateMoneyValue(el, targetValue, duration = 460) {
    if (!el) return;
    if (el._animRaf) {
        cancelAnimationFrame(el._animRaf);
        el._animRaf = null;
    }
    const target = roundCents(targetValue);
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || document.body.classList.contains('privacy-mode')) {
        el.dataset.animVal = String(target);
        el.textContent = formatMoney(target);
        return;
    }
    const startVal = roundCents(el.dataset.animVal || '0');
    el.dataset.animVal = String(target);
    if (Math.abs(target - startVal) < 0.01) {
        el.textContent = formatMoney(target);
        return;
    }
    const startTime = performance.now();
    function step(now) {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = formatMoney(startVal + (target - startVal) * eased);
        if (t < 1) {
            el._animRaf = requestAnimationFrame(step);
        } else {
            el._animRaf = null;
            el.textContent = formatMoney(target);
        }
    }
    el._animRaf = requestAnimationFrame(step);
}

function getChartTooltipOptions() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
        backgroundColor: isLight ? 'rgba(15, 23, 42, 0.92)' : 'rgba(9, 14, 28, 0.94)',
        titleColor: '#F8FAFC',
        bodyColor: '#CBD5E1',
        borderColor: 'rgba(56, 189, 248, 0.35)',
        borderWidth: 1,
        padding: 11,
        cornerRadius: 10,
        callbacks: {
            label: ctx => {
                const raw = typeof ctx.parsed === 'object' ? (ctx.parsed.y ?? ctx.parsed) : ctx.parsed;
                const val = typeof raw === 'number' ? raw : Number(ctx.raw || 0);
                return ` ${ctx.dataset.label || ctx.label || ''}: ${formatMoney(val)}`;
            }
        }
    };
}

function createAreaGradient(canvasEl, colorTop, colorBottom) {
    if (!canvasEl) return colorTop;
    const ctx = canvasEl.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, canvasEl.parentElement?.clientHeight || 240);
    grad.addColorStop(0, colorTop);
    grad.addColorStop(1, colorBottom);
    return grad;
}

function persistPrefs() {
    safeSetJSON('aureonPrefs', userPrefs);
}

function applyExperienceModeUI() {
    const mode = userPrefs.experienceMode === 'advanced' ? 'advanced' : 'simple';
    document.body.setAttribute('data-experience', mode);

    const btnSimple = document.getElementById('btnModeSimple');
    const btnAdv = document.getElementById('btnModeAdvanced');
    if (btnSimple) btnSimple.classList.toggle('active', mode === 'simple');
    if (btnAdv) btnAdv.classList.toggle('active', mode === 'advanced');

    const selExp = document.getElementById('prefExperienceMode');
    if (selExp) selExp.value = mode;

    // Update human-friendly vs technical labels
    document.querySelectorAll('[data-simple-label][data-adv-label]').forEach(el => {
        el.textContent = mode === 'simple' ? el.getAttribute('data-simple-label') : el.getAttribute('data-adv-label');
    });

    const dashTitle = document.getElementById('dashMainTitle');
    const dashSub = document.getElementById('dashMainSubtitle');
    if (dashTitle && dashSub) {
        if (mode === 'simple') {
            const firstName = (currentUser?.displayName || '').split(' ')[0];
            dashTitle.textContent = firstName ? `Olá, ${firstName}! Seu Resumo do Mês` : 'Seu Resumo Financeiro';
            dashSub.textContent = 'Veja de forma simples quanto entrou, quanto saiu e se o mês está equilibrado.';
        } else {
            dashTitle.textContent = 'Visão Executiva de Renda & Patrimônio';
            dashSub.textContent = 'Monitoramento consolidado de fluxo de caixa, contas bancárias, investimentos e renda passiva.';
        }
    }

    const recentCard = document.getElementById('dashRecentCard');
    if (recentCard) {
        recentCard.style.gridColumn = mode === 'simple' ? '1 / -1' : '';
    }

    // If user switched to simple mode while viewing an advanced-only page, go to Dashboard
    const activePage = document.querySelector('.page.active');
    const advancedPages = ['investimentos', 'dividas', 'relatorios', 'simulacoes'];
    if (mode === 'simple' && activePage && advancedPages.includes(activePage.id)) {
        navigate('dashboard', document.querySelector('.nav-item[data-page="dashboard"]'));
    }
}

function setExperienceMode(mode, silent = false) {
    userPrefs.experienceMode = mode === 'advanced' ? 'advanced' : 'simple';
    userPrefs.onboardingDone = true;
    persistPrefs();
    applyExperienceModeUI();
    invalidateAndRefreshCurrent();
    if (!silent) {
        showToast(
            userPrefs.experienceMode === 'simple'
                ? 'Modo Essencial ativado — tela limpa e guiada para o dia a dia.'
                : 'Modo Avançado ativado — Investimentos, DRE, Dívidas, FIRE e Open Finance liberados!',
            'success'
        );
    }
}

function openOnboardingModal() {
    userPrefs.hideGettingStarted = false;
    persistPrefs();
    const gs = document.getElementById('gettingStartedCard');
    if (gs) gs.style.display = '';
    const m = document.getElementById('onboardingModal');
    if (m) m.classList.add('open');
}

function completeOnboarding(mode) {
    const m = document.getElementById('onboardingModal');
    if (m) m.classList.remove('open');
    setExperienceMode(mode, false);
}

function maybeShowOnboarding() {
    if (!userPrefs.onboardingDone) {
        setTimeout(() => {
            if (currentUser && !isSessionLocked) {
                const m = document.getElementById('onboardingModal');
                if (m) m.classList.add('open');
            }
        }, 350);
    }
}

function dismissGettingStarted() {
    userPrefs.hideGettingStarted = true;
    persistPrefs();
    const gs = document.getElementById('gettingStartedCard');
    if (gs) gs.style.display = 'none';
    showToast('Guia inicial ocultado. Você pode reexibi-lo em Segurança & Config.', 'info');
}

function applyPreferencesUI() {
    const theme = userPrefs.theme || 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#050811' : '#F3F6FB');

    const themeIcon = document.getElementById('themeToggleIcon');
    if (themeIcon) themeIcon.className = theme === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
    const prefDark = document.getElementById('prefDarkMode');
    if (prefDark) prefDark.checked = theme === 'dark';

    const prefCur = document.getElementById('prefCurrency');
    if (prefCur) prefCur.value = userPrefs.currency || 'BRL';

    const prefPriv = document.getElementById('prefPrivacyDefault');
    if (prefPriv) prefPriv.checked = !!userPrefs.privacy;

    const prefAlerts = document.getElementById('prefBudgetAlerts');
    if (prefAlerts) prefAlerts.checked = userPrefs.budgetAlerts !== false;

    const prefAutoLock = document.getElementById('prefAutoLock');
    if (prefAutoLock) prefAutoLock.value = String(userPrefs.autoLockMinutes ?? 15);

    if (userPrefs.privacy) {
        document.body.classList.add('privacy-mode');
    } else {
        document.body.classList.remove('privacy-mode');
    }
    const privIcon = document.getElementById('privacyToggleIcon');
    const isPriv = document.body.classList.contains('privacy-mode');
    if (privIcon) {
        privIcon.className = isPriv ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    }
    const essPrivIcon = document.getElementById('essPrivacyIcon');
    const essPrivTxt = document.getElementById('essPrivacyText');
    if (essPrivIcon) essPrivIcon.className = isPriv ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    if (essPrivTxt) essPrivTxt.textContent = isPriv ? 'Mostrar' : 'Ocultar';
    applyExperienceModeUI();
}

function toggleTheme(forceDark) {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = typeof forceDark === 'boolean' ? (forceDark ? 'dark' : 'light') : (current === 'dark' ? 'light' : 'dark');
    userPrefs.theme = next;
    persistPrefs();
    applyPreferencesUI();
    invalidateAndRefreshCurrent();
}

function togglePrivacyMode() {
    const active = document.body.classList.toggle('privacy-mode');
    userPrefs.privacy = active;
    persistPrefs();
    applyPreferencesUI();
    showToast(active ? 'Modo privacidade ativado (valores ocultos).' : 'Valores financeiros visíveis.', 'info');
}

function savePreferences() {
    const cur = document.getElementById('prefCurrency')?.value || 'BRL';
    const priv = document.getElementById('prefPrivacyDefault')?.checked || false;
    const alerts = document.getElementById('prefBudgetAlerts')?.checked ?? true;
    const autoLock = parseInt(document.getElementById('prefAutoLock')?.value ?? '15', 10);
    userPrefs.currency = cur;
    userPrefs.privacy = priv;
    userPrefs.budgetAlerts = alerts;
    userPrefs.autoLockMinutes = isNaN(autoLock) ? 15 : autoLock;
    persistPrefs();
    applyPreferencesUI();
    resetInactivityTimer();
    invalidateAndRefreshCurrent();
    showToast('Preferências atualizadas.', 'success');
}

function toggleSidebar(force) {
    const sb = document.getElementById('appSidebar');
    const ov = document.getElementById('sidebarOverlay');
    if (!sb || !ov) return;
    const open = typeof force === 'boolean' ? force : !sb.classList.contains('open');
    sb.classList.toggle('open', open);
    ov.classList.toggle('open', open);
}

function updatePeriodLabel() {
    const lbl = document.getElementById('currentPeriodLabel');
    if (lbl) lbl.textContent = `${getShortMonthName(selectedMonth)} ${selectedYear}`;
    const essLbl = document.getElementById('essPeriodLabel');
    if (essLbl) essLbl.textContent = `${getMonthName(selectedMonth)} ${selectedYear}`;
}

function changeMonth(delta) {
    if (delta < 0) prevMonth();
    else nextMonth();
}

function prevMonth() {
    selectedMonth--;
    if (selectedMonth < 0) { selectedMonth = 11; selectedYear--; }
    updatePeriodLabel();
    invalidateAndRefreshCurrent();
}

function nextMonth() {
    selectedMonth++;
    if (selectedMonth > 11) { selectedMonth = 0; selectedYear++; }
    updatePeriodLabel();
    invalidateAndRefreshCurrent();
}

function chartDefaults() {
    if (typeof Chart === 'undefined') return;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    Chart.defaults.color = isLight ? '#475569' : '#94A3B8';
    Chart.defaults.font.family = "'Plus Jakarta Sans', 'Inter', sans-serif";
    Chart.defaults.borderColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.1)';
}

function destroyChart(id) {
    if (chartInstances[id]) {
        chartInstances[id].destroy();
        delete chartInstances[id];
    }
}

function navigate(pageId, el) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.querySelectorAll('.mob-nav-item').forEach(n => n.classList.remove('active'));
    const targetPage = document.getElementById(pageId);
    if (targetPage) targetPage.classList.add('active');
    if (el) {
        el.classList.add('active');
    } else {
        const match = document.querySelector(`.nav-item[data-page="${pageId}"]`);
        if (match) match.classList.add('active');
    }
    const mobMatch = document.querySelector(`.mob-nav-item[data-mob-page="${pageId}"]`);
    if (mobMatch) mobMatch.classList.add('active');
    const contentArea = document.querySelector('.content-area');
    if (contentArea) contentArea.scrollTop = 0;
    toggleSidebar(false);
    chartDefaults();
    renderPage(pageId);
}

function invalidateAndRefreshCurrent() {
    for (const k in renderedPages) delete renderedPages[k];
    const active = document.querySelector('.page.active');
    renderPage(active ? active.id : 'dashboard');
    updateNotifications();
}

/* ---------- LIVE MARKET DATA (BrasilAPI + AwesomeAPI) ---------- */
async function fetchLiveMarketData() {
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4500);
        const [taxasRes, fxRes] = await Promise.allSettled([
            fetch('https://brasilapi.com.br/api/taxas/v1', { signal: ctrl.signal }),
            fetch('https://economia.awesomeapi.com.br/last/USD-BRL,EUR-BRL,BTC-BRL', { signal: ctrl.signal })
        ]);
        clearTimeout(timer);

        if (taxasRes.status === 'fulfilled' && taxasRes.value.ok) {
            const taxas = await taxasRes.value.json();
            taxas.forEach(item => {
                const name = (item.nome || '').toUpperCase();
                if (name === 'SELIC') marketRates.selic = parseFloat(item.valor) || marketRates.selic;
                if (name === 'CDI') marketRates.cdi = parseFloat(item.valor) || marketRates.cdi;
                if (name === 'IPCA') marketRates.ipca = parseFloat(item.valor) || marketRates.ipca;
            });
        }

        if (fxRes.status === 'fulfilled' && fxRes.value.ok) {
            const fx = await fxRes.value.json();
            if (fx.USDBRL) marketRates.usd = parseFloat(fx.USDBRL.bid) || marketRates.usd;
            if (fx.EURBRL) marketRates.eur = parseFloat(fx.EURBRL.bid) || marketRates.eur;
            if (fx.BTCBRL) marketRates.btc = parseFloat(fx.BTCBRL.bid) || marketRates.btc;
        }
    } catch (err) {
        console.warn('Usando cotações de referência offline:', err.message);
    }
    renderMarketTicker();
}

function renderMarketTicker() {
    const elSelic = document.getElementById('tickerSelic');
    const elCdi = document.getElementById('tickerCdi');
    const elUsd = document.getElementById('tickerUsd');
    const elBtc = document.getElementById('tickerBtc');

    if (elSelic) elSelic.textContent = marketRates.selic.toFixed(2) + '%';
    if (elCdi) elCdi.textContent = marketRates.cdi.toFixed(2) + '%';
    if (elUsd) elUsd.textContent = 'R$ ' + marketRates.usd.toFixed(2).replace('.', ',');
    if (elBtc) elBtc.textContent = 'R$ ' + Math.round(marketRates.btc / 1000) + 'k';

    const bSelic = document.getElementById('invBenchSelic');
    const bCdi = document.getElementById('invBenchCdi');
    const bIpca = document.getElementById('invBenchIpca');
    const bUsd = document.getElementById('invBenchUsd');
    if (bSelic) bSelic.textContent = marketRates.selic.toFixed(2) + '% a.a.';
    if (bCdi) bCdi.textContent = marketRates.cdi.toFixed(2) + '% a.a.';
    if (bIpca) bIpca.textContent = marketRates.ipca.toFixed(2) + '% a.a.';
    if (bUsd) bUsd.textContent = 'R$ ' + marketRates.usd.toFixed(2).replace('.', ',');
}

/* ---------- DEMO DATA SEEDER & LOCAL STORE ---------- */
function buildDefaultDemoDataset() {
    return {
        banks: [
            {
                id: 'bank_nubank',
                instituicao: 'Nubank',
                tipoConta: 'Conta Corrente',
                metodo: 'Open Finance (Pluggy OAuth2)',
                agenciaConta: 'Ag 0001 • CC 94821-0',
                saldo: 14850.00,
                apiKey: 'item_pluggy_nu_88a12f',
                autoSync: true,
                status: 'Conectada',
                lastSync: new Date().toISOString()
            },
            {
                id: 'bank_inter_pj',
                instituicao: 'Banco Inter',
                tipoConta: 'Conta PJ',
                metodo: 'API Direta (Client Key / mTLS)',
                agenciaConta: 'Ag 0001 • CC 33019-4',
                saldo: 28400.00,
                apiKey: 'inter_mtls_prod_491c',
                autoSync: true,
                status: 'Conectada',
                lastSync: new Date().toISOString()
            },
            {
                id: 'bank_itau',
                instituicao: 'Itaú',
                tipoConta: 'Conta Corrente',
                metodo: 'Open Finance (Pluggy OAuth2)',
                agenciaConta: 'Ag 4210 • CC 11842-9',
                saldo: 8230.00,
                apiKey: 'item_pluggy_itau_310d',
                autoSync: true,
                status: 'Conectada',
                lastSync: new Date().toISOString()
            },
            {
                id: 'bank_xp',
                instituicao: 'XP Investimentos',
                tipoConta: 'Corretora / Investimentos',
                metodo: 'Open Finance (Belvo)',
                agenciaConta: 'Conta 774120',
                saldo: 12100.00,
                apiKey: 'belvo_xp_902b',
                autoSync: true,
                status: 'Conectada',
                lastSync: new Date().toISOString()
            }
        ],
        transactions: [
            // Current month incomes
            { id: 'tx_1', tipo: 'receita', classificacao: 'Ativa', descricao: 'Pró-labore & Salário Executivo', valor: 14500, data: isoDateOffset(0, 5), categoria: 'Salário', conta: 'Itaú', metodo: 'TED / DOC', recorrencia: 'Mensal', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_2', tipo: 'receita', classificacao: 'Ativa', descricao: 'Consultoria Arquitetura Cloud (PJ)', valor: 8400, data: isoDateOffset(0, 12), categoria: 'Pró-labore / PJ', conta: 'Banco Inter', metodo: 'PIX', recorrencia: 'Mensal', status: 'Confirmado', source: 'API Inter' },
            { id: 'tx_3', tipo: 'receita', classificacao: 'Passiva', descricao: 'Dividendos FIIs (HGLG11 / MXRF11)', valor: 540, data: isoDateOffset(0, 15), categoria: 'Aluguéis / FIIs', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Mensal', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_4', tipo: 'receita', classificacao: 'Passiva', descricao: 'Rendimentos Tesouro & CDB 110% CDI', valor: 1160, data: isoDateOffset(0, 18), categoria: 'Rendimentos Renda Fixa', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Mensal', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_5', tipo: 'receita', classificacao: 'Passiva', descricao: 'JCP & Dividendos Ações (ITUB4 / TAEE11)', valor: 320, data: isoDateOffset(0, 22), categoria: 'Dividendos / JCP', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Pendente', source: 'Manual' },
            // Current month expenses
            { id: 'tx_6', tipo: 'despesa', descricao: 'Aluguel Residencial + Condomínio', valor: 3450, data: isoDateOffset(0, 6), categoria: 'Moradia', conta: 'Nubank', metodo: 'PIX', recorrencia: 'Mensal', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_7', tipo: 'despesa', descricao: 'Supermercado Pão de Açúcar & Hortifruti', valor: 1480, data: isoDateOffset(0, 10), categoria: 'Alimentação', conta: 'Nubank', metodo: 'Cartão de Crédito', recorrencia: 'Única', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_8', tipo: 'despesa', descricao: 'DAS Simples Nacional + Contabilidade PJ', valor: 980, data: isoDateOffset(0, 20), categoria: 'Impostos', conta: 'Banco Inter', metodo: 'Boleto', recorrencia: 'Mensal', status: 'Confirmado', source: 'API Inter' },
            { id: 'tx_9', tipo: 'despesa', descricao: 'Energia Enel + Fibra Óptica 1Gb', valor: 490, data: isoDateOffset(0, 14), categoria: 'Utilidades', conta: 'Itaú', metodo: 'Débito', recorrencia: 'Mensal', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_10', tipo: 'despesa', descricao: 'Combustível Shell & Mobilidade', valor: 620, data: isoDateOffset(0, 16), categoria: 'Transporte', conta: 'Nubank', metodo: 'Cartão de Crédito', recorrencia: 'Única', status: 'Confirmado', source: 'Open Finance' },
            { id: 'tx_11', tipo: 'despesa', descricao: 'Plano de Saúde Corporativo', valor: 790, data: isoDateOffset(0, Math.min(28, _now.getDate() + 2)), categoria: 'Saúde', conta: 'Banco Inter', metodo: 'Boleto', recorrencia: 'Mensal', status: 'Pendente', source: 'API Inter' },
            { id: 'tx_12', tipo: 'despesa', descricao: 'Gastronomia & Lazer Fim de Semana', valor: 680, data: isoDateOffset(0, 17), categoria: 'Lazer', conta: 'Nubank', metodo: 'Cartão de Crédito', recorrencia: 'Única', status: 'Confirmado', source: 'Open Finance' },
            // Historical 5 months for charts
            { id: 'tx_h1a', tipo: 'receita', classificacao: 'Ativa', descricao: 'Pró-labore + Consultoria PJ', valor: 21500, data: isoDateOffset(1, 5), categoria: 'Salário', conta: 'Banco Inter', metodo: 'TED / DOC', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h1b', tipo: 'receita', classificacao: 'Passiva', descricao: 'Dividendos & Renda Fixa', valor: 1580, data: isoDateOffset(1, 15), categoria: 'Dividendos / JCP', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h1c', tipo: 'despesa', descricao: 'Despesas Consolidadas Mês Anterior', valor: 9120, data: isoDateOffset(1, 18), categoria: 'Moradia', conta: 'Nubank', metodo: 'PIX', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h2a', tipo: 'receita', classificacao: 'Ativa', descricao: 'Pró-labore + Projetos PJ', valor: 20200, data: isoDateOffset(2, 5), categoria: 'Salário', conta: 'Itaú', metodo: 'TED / DOC', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h2b', tipo: 'receita', classificacao: 'Passiva', descricao: 'Proventos Mensais Carteira', valor: 1490, data: isoDateOffset(2, 15), categoria: 'Aluguéis / FIIs', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h2c', tipo: 'despesa', descricao: 'Custos Fixos e Cartão', valor: 8640, data: isoDateOffset(2, 20), categoria: 'Alimentação', conta: 'Nubank', metodo: 'Cartão de Crédito', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h3a', tipo: 'receita', classificacao: 'Ativa', descricao: 'Salário + Bônus Trimestral', valor: 24800, data: isoDateOffset(3, 5), categoria: 'Salário', conta: 'Itaú', metodo: 'TED / DOC', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h3b', tipo: 'receita', classificacao: 'Passiva', descricao: 'Proventos Trimestrais', valor: 1720, data: isoDateOffset(3, 15), categoria: 'Dividendos / JCP', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h3c', tipo: 'despesa', descricao: 'Despesas Operacionais & Casa', valor: 9850, data: isoDateOffset(3, 12), categoria: 'Moradia', conta: 'Nubank', metodo: 'PIX', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h4a', tipo: 'receita', classificacao: 'Ativa', descricao: 'Pró-labore + Consultoria', valor: 19400, data: isoDateOffset(4, 5), categoria: 'Pró-labore / PJ', conta: 'Banco Inter', metodo: 'PIX', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h4b', tipo: 'receita', classificacao: 'Passiva', descricao: 'Rendimentos Renda Fixa & FIIs', valor: 1380, data: isoDateOffset(4, 15), categoria: 'Rendimentos Renda Fixa', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h4c', tipo: 'despesa', descricao: 'Despesas Gerais', valor: 8190, data: isoDateOffset(4, 21), categoria: 'Utilidades', conta: 'Itaú', metodo: 'Débito', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h5a', tipo: 'receita', classificacao: 'Ativa', descricao: 'Salário & Projetos', valor: 18900, data: isoDateOffset(5, 5), categoria: 'Salário', conta: 'Itaú', metodo: 'TED / DOC', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h5b', tipo: 'receita', classificacao: 'Passiva', descricao: 'Dividendos Carteira', valor: 1290, data: isoDateOffset(5, 15), categoria: 'Dividendos / JCP', conta: 'XP Investimentos', metodo: 'Crédito em Conta', recorrencia: 'Única', status: 'Confirmado' },
            { id: 'tx_h5c', tipo: 'despesa', descricao: 'Gastos Mensais', valor: 7950, data: isoDateOffset(5, 16), categoria: 'Moradia', conta: 'Nubank', metodo: 'PIX', recorrencia: 'Única', status: 'Confirmado' }
        ],
        investments: [
            { id: 'inv_1', nome: 'Tesouro Selic 2029', classe: 'Renda Fixa', corretora: 'XP Investimentos', valor: 85000, rentabilidade: 11.25, dividendos: 750 },
            { id: 'inv_2', nome: 'CDB Banco Inter 110% CDI', classe: 'Renda Fixa', corretora: 'Banco Inter', valor: 42000, rentabilidade: 12.20, dividendos: 410 },
            { id: 'inv_3', nome: 'HGLG11 (Logística)', classe: 'Fundos Imobiliários', corretora: 'XP Investimentos', valor: 34500, rentabilidade: 10.80, dividendos: 285 },
            { id: 'inv_4', nome: 'MXRF11 (Papel)', classe: 'Fundos Imobiliários', corretora: 'XP Investimentos', valor: 22000, rentabilidade: 11.90, dividendos: 215 },
            { id: 'inv_5', nome: 'IVVB11 (S&P 500)', classe: 'Internacional', corretora: 'BTG Pactual', valor: 38000, rentabilidade: 15.40, dividendos: 65 },
            { id: 'inv_6', nome: 'ITUB4 & TAEE11', classe: 'Ações', corretora: 'XP Investimentos', valor: 29500, rentabilidade: 14.10, dividendos: 245 },
            { id: 'inv_7', nome: 'Bitcoin (BTC)', classe: 'Cripto', corretora: 'Binance', valor: 18500, rentabilidade: 28.00, dividendos: 0 }
        ],
        budgets: [
            { id: 'bud_1', categoria: 'Moradia', limite: 4000 },
            { id: 'bud_2', categoria: 'Alimentação', limite: 2200 },
            { id: 'bud_3', categoria: 'Transporte', limite: 900 },
            { id: 'bud_4', categoria: 'Utilidades', limite: 750 },
            { id: 'bud_5', categoria: 'Lazer', limite: 1200 },
            { id: 'bud_6', categoria: 'Impostos', limite: 1500 }
        ],
        goals: [
            { id: 'goal_1', titulo: 'Reserva de Emergência (12m)', valorAlvo: 96000, valorAtual: 78000, prazo: isoDateOffset(-6, 1), icone: 'fa-shield-halved' },
            { id: 'goal_2', titulo: 'Aporte Liberdade Financeira', valorAlvo: 350000, valorAtual: 269500, prazo: isoDateOffset(-18, 1), icone: 'fa-gem' },
            { id: 'goal_3', titulo: 'Viagem Europa em Família', valorAlvo: 28000, valorAtual: 18400, prazo: isoDateOffset(-9, 15), icone: 'fa-plane' }
        ],
        debts: [
            { id: 'debt_1', nome: 'Financiamento Veículo SUV', valorTotal: 28400, valorOriginal: 58000, taxaJuros: 1.35, pagamentoMensal: 1480 }
        ]
    };
}

function getLocalStoreKey(pid) {
    return 'aureon_demo_store_' + (pid || currentProfileId || 'default');
}

function getLocalDataset(pid) {
    const key = getLocalStoreKey(pid);
    const legacyKey = 'nexus_local_store_' + (pid || currentProfileId || 'default');
    const existing = safeGetJSON(key, null) || safeGetJSON(legacyKey, null);
    if (existing && typeof existing === 'object') return existing;
    const seeded = buildDefaultDemoDataset();
    safeSetJSON(key, seeded);
    return seeded;
}

function saveLocalDataset(data, pid) {
    safeSetJSON(getLocalStoreKey(pid), data);
}

function shouldUseLocalOnly() {
    return isDemoMode || !currentUser || !db;
}

/* ---------- SECURITY HELPERS & AUTHENTICATION ---------- */
function togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    const icon = btn?.querySelector('i');
    if (icon) icon.className = showing ? 'fa-regular fa-eye' : 'fa-regular fa-eye-slash';
}

function evaluatePasswordStrength(pwd) {
    const val = String(pwd || '');
    let score = 0;
    if (val.length >= 8) score++;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score++;
    if (/\d/.test(val)) score++;
    if (/[^A-Za-z0-9]/.test(val) || val.length >= 12) score++;
    const labels = [
        { text: 'Muito fraca — mínimo 8 caracteres.', color: 'var(--error)' },
        { text: 'Fraca — adicione maiúsculas e números.', color: 'var(--error)' },
        { text: 'Razoável — inclua símbolos para ficar forte.', color: 'var(--warning)' },
        { text: 'Boa senha — proteção adequada.', color: 'var(--accent)' },
        { text: 'Senha excelente e forte!', color: 'var(--success)' }
    ];
    return { score, ...labels[score] };
}

function updatePasswordStrengthUI(pwd) {
    const bars = document.querySelectorAll('#pwdStrengthBars .pwd-strength-bar');
    const textEl = document.getElementById('pwdStrengthText');
    if (!bars.length || !textEl) return;
    if (!pwd) {
        bars.forEach(b => { b.style.background = 'var(--border-color)'; });
        textEl.textContent = 'Use 8+ caracteres com maiúsculas, números e símbolos.';
        textEl.style.color = 'var(--text-muted)';
        return;
    }
    const res = evaluatePasswordStrength(pwd);
    bars.forEach((b, idx) => {
        b.style.background = idx < res.score ? res.color : 'var(--border-color)';
    });
    textEl.textContent = res.text;
    textEl.style.color = res.color;
}

function translateFirebaseError(err) {
    const code = err?.code || '';
    const map = {
        'auth/invalid-credential': 'E-mail ou senha incorretos.',
        'auth/wrong-password': 'Senha incorreta.',
        'auth/user-not-found': 'Conta não encontrada para este e-mail.',
        'auth/email-already-in-use': 'Este e-mail já está cadastrado.',
        'auth/weak-password': 'A senha precisa ser mais forte (mínimo 8 caracteres).',
        'auth/invalid-email': 'Informe um endereço de e-mail válido.',
        'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
        'auth/network-request-failed': 'Sem conexão com a internet.',
        'permission-denied': 'Acesso negado pelas regras de segurança do Firebase. Verifique se seu e-mail está verificado e autorizado.'
    };
    return map[code] || err?.message || 'Erro inesperado na autenticação.';
}

function getUserStorageScope() {
    const uid = (currentUser && currentUser.uid) ? currentUser.uid : 'anon';
    return `${uid}_${currentProfileId || 'default'}`;
}

async function getAureonApiAuthHeaders(extra = {}, forceRefresh = false) {
    const headers = { ...extra };
    try {
        const fbUser = (auth && auth.currentUser && typeof auth.currentUser.getIdToken === 'function')
            ? auth.currentUser
            : (currentUser && typeof currentUser.getIdToken === 'function' ? currentUser : null);
        if (fbUser) {
            const token = await fbUser.getIdToken(!!forceRefresh);
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
                headers['X-Firebase-Token'] = token;
            }
        }
    } catch (e) {
        console.warn('Falha ao obter token de autenticação:', e.message);
    }
    return headers;
}

async function fetchAureonApi(url, options = {}) {
    const baseHeaders = options.headers || {};
    const headers1 = await getAureonApiAuthHeaders(baseHeaders, false);
    const res1 = await fetch(url, { ...options, headers: headers1 });
    if (res1.status === 401) {
        const headers2 = await getAureonApiAuthHeaders(baseHeaders, true);
        if (headers2['Authorization'] && headers2['Authorization'] !== headers1['Authorization']) {
            return await fetch(url, { ...options, headers: headers2 });
        }
    }
    return res1;
}

function dismissMeuPluggyGuide() {
    const el = document.getElementById('meuPluggyGuideBanner');
    if (el) el.style.display = 'none';
    try { localStorage.setItem(`aureon_hide_meupluggy_${currentUser?.uid || 'anon'}`, '1'); } catch (e) {}
}

function updateMeuPluggyGuideVisibility() {
    const el = document.getElementById('meuPluggyGuideBanner');
    if (!el) return;
    let hidden = false;
    try { hidden = localStorage.getItem(`aureon_hide_meupluggy_${currentUser?.uid || 'anon'}`) === '1'; } catch (e) {}
    el.style.display = hidden ? 'none' : '';
}

function clearSensitiveUI() {
    Object.keys(chartInstances).forEach(destroyChart);
    ['recentTransactionsBody', 'incomeTableBody', 'expenseTableBody', 'investmentsTableBody', 'debtsTableBody', 'dreTableBody', 'budgetsContainer', 'goalsContainer', 'connectedBanksGrid', 'dashboardBanksStrip', 'aiChatMessages', 'apiConsoleLog', 'essTimelineList', 'essTopCatsList'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
    ['execNetWorth', 'kpiSaldoVal', 'kpiReceitaVal', 'kpiDespesaVal', 'kpiEconomiaVal', 'essBalanceVal', 'essInVal', 'essOutVal', 'essBankLiquidityVal'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.textContent = 'R$ 0,00'; el.dataset.animVal = '0'; }
    });
    const banner = document.getElementById('emailVerifyBanner');
    if (banner) banner.classList.remove('visible');
    sessionApiSecret = '';
    parsedStatementRows = [];
    if (typeof aiChatHistory !== 'undefined' && Array.isArray(aiChatHistory)) aiChatHistory.length = 0;
    if (typeof latestFinancialSnapshot !== 'undefined') latestFinancialSnapshot = null;
    if (typeof lastDetectedTransfers !== 'undefined' && Array.isArray(lastDetectedTransfers)) lastDetectedTransfers.length = 0;
    for (const k in renderedPages) delete renderedPages[k];
}

function showLogin() {
    document.getElementById('loginForm').style.display = 'block';
    document.getElementById('registerForm').style.display = 'none';
    const resetForm = document.getElementById('resetPasswordForm');
    if (resetForm) resetForm.style.display = 'none';
}

function showRegister() {
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'block';
    const resetForm = document.getElementById('resetPasswordForm');
    if (resetForm) resetForm.style.display = 'none';
}

function showResetPassword() {
    document.getElementById('loginForm').style.display = 'none';
    document.getElementById('registerForm').style.display = 'none';
    const resetForm = document.getElementById('resetPasswordForm');
    if (resetForm) resetForm.style.display = 'block';
    const loginEmail = document.getElementById('loginEmail')?.value.trim();
    const resetEmail = document.getElementById('resetEmail');
    if (resetEmail && loginEmail) resetEmail.value = loginEmail;
}

function handlePasswordReset() {
    if (!auth) { showToast('Firebase indisponível no momento.', 'warning'); return; }
    const email = document.getElementById('resetEmail')?.value.trim();
    if (!email) { showToast('Informe o e-mail da sua conta.', 'warning'); return; }
    auth.sendPasswordResetEmail(email)
        .then(() => {
            showToast('Se o e-mail estiver cadastrado, enviamos um link de redefinição!', 'success');
            showLogin();
        })
        .catch(err => showToast(translateFirebaseError(err), 'error'));
}

function enterDemoMode() {
    isDemoMode = true;
    localStorage.setItem('aureonDemoMode', 'true');
    localStorage.removeItem('nexusDemoMode');
    currentUser = {
        uid: 'demo_user',
        displayName: 'Alexandre Ferreira',
        email: 'alexandre@aureon.app',
        emailVerified: true,
        isDemo: true
    };
    document.body.classList.remove('app-locked');
    document.getElementById('authOverlay').style.display = 'none';
    updateUserBadges();
    updateSecurityUI();
    applyExperienceModeUI();
    loadProfiles();
    loadAllData();
    setupSearch();
    setupNotifications();
    resetInactivityTimer();
    maybeShowOnboarding();
    showToast('Modo Demonstração ativo no Aureon (dados locais).', 'success');
}

function handleLogin() {
    if (!auth) { showToast('Firebase indisponível. Use o Modo Demonstração.', 'warning'); return; }
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const remember = document.getElementById('rememberMe').checked;
    if (!email || !password) { showToast('Preencha e-mail e senha.', 'warning'); return; }

    isDemoMode = false;
    localStorage.setItem('aureonDemoMode', 'false');
    localStorage.removeItem('nexusDemoMode');
    const persistence = remember ? firebase.auth.Auth.Persistence.LOCAL : firebase.auth.Auth.Persistence.SESSION;
    auth.setPersistence(persistence)
        .then(() => auth.signInWithEmailAndPassword(email, password))
        .then(() => {
            document.getElementById('loginPassword').value = '';
        })
        .catch(err => showToast(translateFirebaseError(err), 'error'));
}

function handleRegister() {
    if (!auth) { showToast('Firebase indisponível. Use o Modo Demonstração.', 'warning'); return; }
    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    const confirmPwd = document.getElementById('regPasswordConfirm')?.value ?? password;

    if (!name || !email || !password) { showToast('Preencha todos os campos.', 'warning'); return; }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        showToast('A senha deve ter no mínimo 8 caracteres, incluindo letras e números.', 'warning');
        return;
    }
    if (password !== confirmPwd) {
        showToast('As senhas digitadas não conferem.', 'warning');
        return;
    }

    isDemoMode = false;
    localStorage.setItem('aureonDemoMode', 'false');
    localStorage.removeItem('nexusDemoMode');

    auth.createUserWithEmailAndPassword(email, password)
        .then(async result => {
            currentUser = result.user;
            await result.user.updateProfile({ displayName: name });
            await criarPerfilPadrao(result.user.uid);
            result.user.sendEmailVerification().catch(() => {});
            document.getElementById('regPassword').value = '';
            const cEl = document.getElementById('regPasswordConfirm');
            if (cEl) cEl.value = '';
            showToast('Conta criada! Enviamos um link de verificação para seu e-mail.', 'success');
        })
        .catch(err => showToast(translateFirebaseError(err), 'error'));
}

function handleLogout() {
    const lockOverlay = document.getElementById('lockScreenOverlay');
    if (lockOverlay) lockOverlay.classList.remove('open');
    isSessionLocked = false;
    clearTimeout(inactivityTimer);

    clearSensitiveUI();
    document.body.classList.add('app-locked');

    if (isDemoMode) {
        isDemoMode = false;
        localStorage.setItem('aureonDemoMode', 'false');
        localStorage.removeItem('nexusDemoMode');
        currentUser = null;
        document.getElementById('authOverlay').style.display = 'flex';
        showLogin();
        return;
    }
    if (auth) auth.signOut();
}

function resendEmailVerification() {
    if (!auth || !auth.currentUser) return;
    auth.currentUser.sendEmailVerification()
        .then(() => showToast('E-mail de verificação reenviado! Confira sua caixa de entrada e spam.', 'success'))
        .catch(err => showToast(translateFirebaseError(err), 'error'));
}

async function refreshEmailVerificationStatus() {
    if (!auth || !auth.currentUser) return;
    try {
        await auth.currentUser.reload();
        currentUser = auth.currentUser;
        updateSecurityUI();
        if (currentUser.emailVerified) {
            showToast('E-mail verificado com sucesso! Conta protegida.', 'success');
        } else {
            showToast('E-mail ainda não confirmado. Clique no link enviado na sua caixa de entrada.', 'warning');
        }
    } catch (err) {
        showToast(translateFirebaseError(err), 'error');
    }
}

async function handleChangePassword() {
    if (shouldUseLocalOnly() || !auth || !auth.currentUser) {
        showToast('Disponível apenas para contas conectadas ao Firebase.', 'info');
        return;
    }
    const currentPwd = document.getElementById('secCurrentPwd')?.value || '';
    const newPwd = document.getElementById('secNewPwd')?.value || '';
    const confirmPwd = document.getElementById('secConfirmPwd')?.value || '';

    if (!currentPwd || !newPwd || !confirmPwd) {
        showToast('Preencha a senha atual, a nova senha e a confirmação.', 'warning');
        return;
    }
    if (newPwd.length < 8 || !/[A-Za-z]/.test(newPwd) || !/\d/.test(newPwd)) {
        showToast('A nova senha deve ter no mínimo 8 caracteres com letras e números.', 'warning');
        return;
    }
    if (newPwd !== confirmPwd) {
        showToast('A confirmação da nova senha não confere.', 'warning');
        return;
    }

    try {
        const cred = firebase.auth.EmailAuthProvider.credential(auth.currentUser.email, currentPwd);
        await auth.currentUser.reauthenticateWithCredential(cred);
        await auth.currentUser.updatePassword(newPwd);
        document.getElementById('secCurrentPwd').value = '';
        document.getElementById('secNewPwd').value = '';
        document.getElementById('secConfirmPwd').value = '';
        showToast('Senha atualizada com segurança!', 'success');
    } catch (err) {
        showToast(translateFirebaseError(err), 'error');
    }
}

/* ---------- AUTO-LOCK / SESSION PRIVACY SHIELD ---------- */
function lockSessionManual(reasonText) {
    if (!currentUser || isSessionLocked) return;
    isSessionLocked = true;
    document.body.classList.add('app-locked');
    const overlay = document.getElementById('lockScreenOverlay');
    const pwdWrap = document.getElementById('lockPasswordWrap');
    const desc = document.getElementById('lockScreenDesc');
    const pwdInput = document.getElementById('unlockPasswordInput');

    if (pwdInput) pwdInput.value = '';
    if (pwdWrap) pwdWrap.style.display = (!isDemoMode && auth && auth.currentUser) ? 'block' : 'none';
    if (desc) {
        desc.textContent = reasonText || ((!isDemoMode && auth && auth.currentUser)
            ? 'Sessão protegida. Confirme sua senha Firebase para voltar aos seus dados.'
            : 'Tela bloqueada no Modo Demonstração. Clique abaixo para continuar.');
    }
    if (overlay) overlay.classList.add('open');
}

async function unlockSession() {
    if (!isSessionLocked) return;
    if (!isDemoMode && auth && auth.currentUser) {
        const pwd = document.getElementById('unlockPasswordInput')?.value || '';
        if (!pwd) { showToast('Digite sua senha para desbloquear.', 'warning'); return; }
        try {
            const cred = firebase.auth.EmailAuthProvider.credential(auth.currentUser.email, pwd);
            await auth.currentUser.reauthenticateWithCredential(cred);
            document.getElementById('unlockPasswordInput').value = '';
        } catch (err) {
            showToast(translateFirebaseError(err), 'error');
            return;
        }
    }
    isSessionLocked = false;
    document.body.classList.remove('app-locked');
    const overlay = document.getElementById('lockScreenOverlay');
    if (overlay) overlay.classList.remove('open');
    resetInactivityTimer();
    showToast('Sessão desbloqueada.', 'success');
}

function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    const mins = parseInt(userPrefs.autoLockMinutes ?? 15, 10);
    if (!currentUser || isSessionLocked || !mins || mins <= 0) return;
    inactivityTimer = setTimeout(() => {
        lockSessionManual(`Sessão bloqueada automaticamente após ${mins} minutos de inatividade.`);
    }, mins * 60 * 1000);
}

let inactivityBound = false;
function setupInactivityAutoLock() {
    if (inactivityBound) return;
    inactivityBound = true;
    ['mousemove', 'keydown', 'click', 'touchstart'].forEach(evt => {
        document.addEventListener(evt, () => {
            if (currentUser && !isSessionLocked) resetInactivityTimer();
        }, { passive: true });
    });
}

function updateSecurityUI() {
    const banner = document.getElementById('emailVerifyBanner');
    const verifyBadge = document.getElementById('configEmailVerifyBadge');
    const verifyDesc = document.getElementById('configEmailVerifyDesc');
    const resendBtn = document.getElementById('btnConfigResendVerify');
    const pwdSec = document.getElementById('changePasswordSection');
    const resetDemoBtn = document.getElementById('btnResetDemoData');
    const sbTitle = document.getElementById('sidebarSecurityTitle');

    if (isDemoMode || !currentUser || currentUser.isDemo) {
        if (banner) banner.classList.remove('visible');
        if (verifyBadge) { verifyBadge.className = 'status-badge status-warning'; verifyBadge.textContent = 'Modo Demo'; }
        if (verifyDesc) verifyDesc.textContent = 'Dados armazenados localmente apenas neste navegador.';
        if (resendBtn) resendBtn.style.display = 'none';
        if (pwdSec) pwdSec.style.display = 'none';
        if (resetDemoBtn) resetDemoBtn.style.display = 'inline-flex';
        if (sbTitle) sbTitle.textContent = 'Modo Demo Local';
        return;
    }

    if (pwdSec) pwdSec.style.display = 'block';
    if (resetDemoBtn) resetDemoBtn.style.display = 'none';
    if (sbTitle) sbTitle.textContent = 'Nuvem Firebase TLS';

    if (currentUser.emailVerified) {
        if (banner) banner.classList.remove('visible');
        if (verifyBadge) { verifyBadge.className = 'status-badge status-success'; verifyBadge.textContent = 'Verificado'; }
        if (verifyDesc) verifyDesc.textContent = 'E-mail confirmado e protegido no Firebase Auth.';
        if (resendBtn) resendBtn.style.display = 'none';
    } else {
        if (banner) banner.classList.add('visible');
        if (verifyBadge) { verifyBadge.className = 'status-badge status-warning'; verifyBadge.textContent = 'Pendente'; }
        if (verifyDesc) verifyDesc.textContent = 'Confirme seu e-mail para proteger sua conta.';
        if (resendBtn) resendBtn.style.display = 'inline-flex';
    }
}

function updateUserBadges() {
    if (!currentUser) return;
    const name = currentUser.displayName || 'Usuário';
    const initials = name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'AU';
    const topAv = document.getElementById('topbarAvatar');
    const cfgAv = document.getElementById('configAvatar');
    const cfgName = document.getElementById('configName');
    const cfgEmail = document.getElementById('configEmail');
    const cfgTag = document.getElementById('configProfileModeTag');
    if (topAv) topAv.textContent = initials;
    if (cfgAv) cfgAv.textContent = initials;
    if (cfgName) cfgName.value = name;
    if (cfgEmail) cfgEmail.value = currentUser.email || '';
    if (cfgTag) cfgTag.textContent = isDemoMode ? 'Modo Demonstração (Local)' : 'Conta Nuvem Firebase';
}

function checkAuth() {
    if (isDemoMode) {
        enterDemoMode();
        return;
    }
    if (!auth) {
        document.body.classList.add('app-locked');
        document.getElementById('authOverlay').style.display = 'flex';
        return;
    }
    auth.onAuthStateChanged(async user => {
        if (isDemoMode) return;
        if (user) {
            currentUser = user;
            document.body.classList.remove('app-locked');
            document.getElementById('authOverlay').style.display = 'none';
            updateUserBadges();
            updateSecurityUI();
            applyExperienceModeUI();
            await loadProfiles();
            await loadAllData();
            setupSearch();
            setupNotifications();
            resetInactivityTimer();
            maybeShowOnboarding();
        } else {
            currentUser = null;
            clearSensitiveUI();
            document.body.classList.add('app-locked');
            document.getElementById('authOverlay').style.display = 'flex';
            showLogin();
        }
    });
}

/* ---------- PROFILE SYSTEM ---------- */
async function criarPerfilPadrao(explicitUid) {
    if (shouldUseLocalOnly()) {
        const localProfs = [{ id: 'default', nome: 'Pessoal', tipo: 'Pessoal' }, { id: 'pj', nome: 'Empresa PJ', tipo: 'PJ' }];
        localStorage.setItem('aureon_local_profiles', JSON.stringify(localProfs));
        currentProfileId = 'default';
        localStorage.setItem('aureonProfileId', 'default');
        return;
    }
    const uid = explicitUid || currentUser?.uid;
    if (!uid) return;
    const ref = db.collection('users').doc(uid).collection('profiles');
    const snap = await ref.get();
    const activeDocs = snap.docs.filter(d => !d.data()?.archived);
    if (activeDocs.length === 0) {
        await ref.doc('default').set({ nome: 'Pessoal', tipo: 'Pessoal', archived: false, createdAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }
    currentProfileId = 'default';
    localStorage.setItem('aureonProfileId', 'default');
}

async function loadProfiles() {
    if (shouldUseLocalOnly()) {
        let raw = localStorage.getItem('aureon_local_profiles') || localStorage.getItem('nexus_local_profiles');
        if (!raw) {
            await criarPerfilPadrao();
            raw = localStorage.getItem('aureon_local_profiles');
        }
        profiles = JSON.parse(raw || '[{"id":"default","nome":"Pessoal","tipo":"Pessoal"}]').filter(p => !p.archived);
    } else {
        try {
            const ref = db.collection('users').doc(currentUser.uid).collection('profiles');
            const snap = await ref.get();
            profiles = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => !p.archived);
            if (profiles.length === 0) {
                await criarPerfilPadrao(currentUser.uid);
                return loadProfiles();
            }
        } catch (e) {
            showToast(translateFirebaseError(e), 'error');
            profiles = [{ id: 'default', nome: 'Pessoal', tipo: 'Pessoal' }];
        }
    }

    if (!profiles.find(p => p.id === currentProfileId)) {
        currentProfileId = profiles[0].id;
        localStorage.setItem('aureonProfileId', currentProfileId);
    }
    renderProfileUI();
}

function renderProfileUI() {
    const current = profiles.find(p => p.id === currentProfileId);
    const lbl = document.getElementById('currentProfileName');
    if (lbl) lbl.textContent = current ? current.nome : 'Perfil';

    // Seletor rápido na barra lateral (visível no celular e desktop)
    const sbSelect = document.getElementById('sidebarProfileSelect');
    if (sbSelect) {
        sbSelect.innerHTML = profiles.map(p =>
            `<option value="${esc(p.id)}" ${p.id === currentProfileId ? 'selected' : ''}>${esc(p.nome)}${p.tipo ? ' (' + esc(p.tipo) + ')' : ''}</option>`
        ).join('');
    }
    const sbDelBtn = document.getElementById('btnSidebarDeleteProfile');
    if (sbDelBtn) {
        sbDelBtn.style.display = profiles.length > 1 ? 'inline-flex' : 'none';
    }

    const list = document.getElementById('profileList');
    if (!list) return;
    list.innerHTML = '';
    const colors = { Pessoal: 'var(--success)', PJ: 'var(--accent)', Investidor: 'var(--purple)', Outro: 'var(--warning)' };
    profiles.forEach(p => {
        const dotColor = colors[p.tipo] || 'var(--text-sec)';
        const isActive = p.id === currentProfileId;
        const canDelete = profiles.length > 1;
        const div = document.createElement('div');
        div.className = 'profile-dropdown-item' + (isActive ? ' active' : '');
        div.innerHTML = `
            <span class="profile-dot" style="background:${dotColor};"></span>
            <div class="profile-item-info">
                <span class="profile-item-name">${esc(p.nome)}</span>
                <span class="profile-item-type">${esc(p.tipo || 'Pessoal')}${isActive ? ' · Ativo' : ''}</span>
            </div>
            <div class="profile-item-actions">
                <button type="button" class="action-btn" onclick="event.stopPropagation(); openProfileModal('${esc(p.id)}')" title="Editar perfil"><i class="fa-solid fa-pen-to-square"></i></button>
                ${canDelete ? `<button type="button" class="action-btn danger" onclick="event.stopPropagation(); deleteCustomProfile('${esc(p.id)}')" title="Remover perfil"><i class="fa-solid fa-trash-can"></i></button>` : ''}
            </div>
        `;
        if (!isActive) {
            div.onclick = () => switchProfile(p.id);
        }
        list.appendChild(div);
    });
}

function toggleProfileDropdown() {
    const dd = document.getElementById('profileDropdown');
    if (dd) dd.style.display = dd.style.display === 'block' ? 'none' : 'block';
}

document.addEventListener('click', function (e) {
    const sel = document.getElementById('profileSelector');
    const dd = document.getElementById('profileDropdown');
    if (sel && dd && !sel.contains(e.target)) {
        dd.style.display = 'none';
    }
});

function switchProfile(profileId) {
    if (!profileId || profileId === currentProfileId) return;
    currentProfileId = profileId;
    localStorage.setItem('aureonProfileId', profileId);
    const dd = document.getElementById('profileDropdown');
    if (dd) dd.style.display = 'none';
    toggleSidebar(false);
    renderProfileUI();
    invalidateAndRefreshCurrent();
    const pName = profiles.find(p => p.id === profileId)?.nome || 'Perfil';
    showToast(`Perfil alterado para "${pName}".`, 'info');
}

/* ---------- HYBRID DATA LAYER (Firestore isolado por UID / Demo Local) ---------- */
function getUserRef() {
    if (shouldUseLocalOnly()) return null;
    return db.collection('users').doc(currentUser.uid).collection('profiles').doc(currentProfileId);
}

async function fetchCollection(colName) {
    if (shouldUseLocalOnly()) {
        return getLocalDataset()[colName] || [];
    }
    try {
        const ref = getUserRef();
        const snap = await ref.collection(colName).get();
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        console.error(`Erro ao ler ${colName} no Firestore:`, e);
        showToast(translateFirebaseError(e), 'error');
        return [];
    }
}

function getBankMeta(b, key, fallback = null) {
    if (!b) return fallback;
    if (b.meta && b.meta[key] !== undefined && b.meta[key] !== null) return b.meta[key];
    if (b[key] !== undefined && b[key] !== null) return b[key];
    return fallback;
}

function getTxMeta(t, key, fallback = null) {
    if (!t) return fallback;
    if (t.meta && t.meta[key] !== undefined && t.meta[key] !== null) return t.meta[key];
    if (t[key] !== undefined && t[key] !== null) return t[key];
    return fallback;
}

async function upsertDoc(colName, payload, options = {}) {
    if (shouldUseLocalOnly()) {
        const ds = getLocalDataset();
        if (!ds[colName]) ds[colName] = [];
        if (payload.id) {
            const idx = ds[colName].findIndex(item => item.id === payload.id);
            if (idx >= 0) ds[colName][idx] = options.replace ? { ...payload } : { ...ds[colName][idx], ...payload };
            else ds[colName].unshift(payload);
        } else {
            payload.id = colName.slice(0, 3) + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            ds[colName].unshift(payload);
        }
        saveLocalDataset(ds);
        return payload.id;
    }
    try {
        const ref = getUserRef();
        const clean = { ...payload };
        const docId = clean.id;
        delete clean.id;
        if (docId) {
            if (options.replace) {
                await ref.collection(colName).doc(docId).set(clean);
            } else {
                await ref.collection(colName).doc(docId).set(clean, { merge: true });
            }
            return docId;
        } else {
            clean.createdAt = firebase.firestore.FieldValue.serverTimestamp();
            const docRef = await ref.collection(colName).add(clean);
            return docRef.id;
        }
    } catch (e) {
        console.error(`Erro ao gravar ${colName} no Firestore:`, e);
        showToast(translateFirebaseError(e), 'error');
        throw e;
    }
}

async function removeDoc(colName, id) {
    if (shouldUseLocalOnly()) {
        const ds = getLocalDataset();
        ds[colName] = (ds[colName] || []).filter(item => item.id !== id);
        saveLocalDataset(ds);
        return;
    }
    try {
        const ref = getUserRef();
        await ref.collection(colName).doc(id).delete();
    } catch (e) {
        console.error(`Erro ao excluir ${colName}/${id} no Firestore:`, e);
        showToast(translateFirebaseError(e), 'error');
        throw e;
    }
}

async function loadTransactions() {
    const raw = await fetchCollection('transactions');
    raw.sort((a, b) => txSortKey(b).localeCompare(txSortKey(a)));

    const extras = [];
    // Gera projeções mensais para o mês selecionado e os 5 meses anteriores (para gráficos e resumo)
    const targetMonths = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(selectedYear, selectedMonth - i, 1);
        targetMonths.push({ yr: d.getFullYear(), mo: d.getMonth() });
    }

    raw.forEach(t => {
        if (t.recorrencia !== 'Mensal') return;
        const orig = parseTxDate(t.data);
        const origDay = Math.min(28, orig.getDate());

        targetMonths.forEach(({ yr, mo }) => {
            const monthsSince = (yr - orig.getFullYear()) * 12 + (mo - orig.getMonth());
            if (monthsSince <= 0) return;

            const alreadyExists = raw.some(e => {
                const ed = parseTxDate(e.data);
                if (ed.getMonth() !== mo || ed.getFullYear() !== yr) return false;
                if (e.parentRecurringId && e.parentRecurringId === t.id) return true;
                return e.tipo === t.tipo && normalizeStr(e.descricao) === normalizeStr(t.descricao);
            });
            if (alreadyExists) return;

            const virtualDate = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(origDay).padStart(2, '0')}`;
            // Receitas mensais (como Salário): entram como Confirmado a partir do dia do recebimento;
            // se a data ainda for futura, ficam como Pendente até o dia chegar!
            const autoConfirmed = t.tipo === 'receita' && !isFutureDateIso(virtualDate);
            extras.push({
                ...t,
                id: `virt_${t.id}_${yr}_${mo + 1}`,
                parentRecurringId: t.id,
                data: virtualDate,
                status: autoConfirmed ? 'Confirmado' : 'Pendente',
                virtual: true
            });
        });
    });

    const combined = [...extras, ...raw];
    combined.sort((a, b) => txSortKey(b).localeCompare(txSortKey(a)));
    return combined;
}

async function loadBanks() { return fetchCollection('banks'); }
async function loadBudgets() { return fetchCollection('budgets'); }
async function loadGoals() { return fetchCollection('goals'); }
async function loadInvestments() { return fetchCollection('investments'); }
async function loadDebts() { return fetchCollection('debts'); }

/* ---------- LOAD ALL & RENDER DISPATCHER ---------- */
async function loadAllData() {
    updatePeriodLabel();
    const activePage = document.querySelector('.page.active');
    const activeId = activePage ? activePage.id : 'dashboard';
    for (const k in renderedPages) delete renderedPages[k];
    await renderPage(activeId);
    await updateNotifications();
    calcularJurosCompostos();
    calcularEmprestimo();
    calcularFIRE();
    autoSyncConnectedPluggyBanks();
}

async function renderPage(pageId) {
    if (renderedPages[pageId]) return;
    renderedPages[pageId] = true;
    chartDefaults();
    if (pageId === 'dashboard') await renderDashboard();
    if (pageId === 'bancos') await renderBancos();
    if (pageId === 'receitas') await renderReceitas();
    if (pageId === 'despesas') await renderDespesas();
    if (pageId === 'investimentos') await renderInvestimentos();
    if (pageId === 'orcamentos') await renderOrcamentos();
    if (pageId === 'metas') await renderMetas();
    if (pageId === 'dividas') await renderDividas();
    if (pageId === 'relatorios') await renderRelatorios();
    if (pageId === 'calendario') await renderCalendario();
    if (pageId === 'simulacoes') {
        calcularJurosCompostos();
        calcularEmprestimo();
        calcularFIRE();
    }
    if (pageId === 'config') await renderConfig();
    if (pageId === 'tutorial') {
        /* static interactive guide ready */
    }
}

/* ---------- TUTORIAL HELPERS ---------- */
function switchTutorialTab(tab, btn) {
    document.querySelectorAll('#tutorialTabPills .filter-pill').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    const csvPanel = document.getElementById('tutorialTabCsv');
    const apiPanel = document.getElementById('tutorialTabApi');
    if (csvPanel) csvPanel.classList.toggle('active', tab === 'csv');
    if (apiPanel) apiPanel.classList.toggle('active', tab === 'api');
}

async function copyTextSnippet(elementId, successMsg = 'Copiado para a área de transferência!') {
    const el = document.getElementById(elementId);
    if (!el) return;
    const text = el.textContent || '';
    try {
        await navigator.clipboard.writeText(text);
        showToast(successMsg, 'success');
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(successMsg, 'success');
    }
}

function openCsvImporterFromTutorial(loadExample = false) {
    navigate('bancos', document.querySelector('.nav-item[data-page="bancos"]'));
    setTimeout(() => {
        const card = document.getElementById('statementImporterCard');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (loadExample) loadSampleStatement();
    }, 180);
}

function openApiConfigFromTutorial() {
    navigate('bancos', document.querySelector('.nav-item[data-page="bancos"]'));
    setTimeout(() => {
        const el = document.getElementById('apiProviderSelect');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 180);
}

function getMonthTransactions(transactions, yr = selectedYear, mo = selectedMonth) {
    return transactions.filter(t => {
        const d = parseTxDate(t.data);
        return d.getMonth() === mo && d.getFullYear() === yr;
    });
}

function isPassiveIncome(tx) {
    if (tx.classificacao === 'Passiva') return true;
    if (tx.classificacao === 'Ativa') return false;
    const cat = (tx.categoria || '').toLowerCase();
    return cat.includes('dividendo') || cat.includes('fii') || cat.includes('alug') || cat.includes('rendimento');
}

/* ---------- RENDER: DASHBOARD ---------- */
function updateGettingStartedChecklist(transactions, budgets, goals) {
    const card = document.getElementById('gettingStartedCard');
    if (!card) return;
    if (userPrefs.hideGettingStarted) {
        card.style.display = 'none';
        return;
    }
    card.style.display = '';
    const hasIncome = transactions.some(t => t.tipo === 'receita');
    const hasExpense = transactions.some(t => t.tipo === 'despesa');
    const hasBudget = budgets.length > 0;
    const hasGoal = goals.length > 0;

    const steps = [
        ['stepAddIncome', hasIncome],
        ['stepAddExpense', hasExpense],
        ['stepAddBudget', hasBudget],
        ['stepAddGoal', hasGoal]
    ];
    let doneCount = 0;
    steps.forEach(([id, done]) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('done', done);
        if (done) doneCount++;
    });
    const badge = document.getElementById('checklistCountBadge');
    const sub = document.getElementById('checklistProgressSubtitle');
    if (badge) badge.textContent = `${doneCount} / 4 feitos`;
    if (sub) {
        sub.textContent = doneCount === 4
            ? 'Parabéns! Sua base financeira está organizada. Você já pode ocultar este guia ou testar o Modo Avançado.'
            : 'Complete os passos abaixo para ter clareza total do seu dinheiro.';
    }
}

/* ---------- ABA ESSENCIAL: O GIRO EM 3 SEGUNDOS ---------- */
let essTimelineFilter = 'todos';
let essLastMonthTxs = [];

function setEssTimelineFilter(filter) {
    essTimelineFilter = filter || 'todos';
    document.querySelectorAll('#essTimelineFilterPills .ess-filter-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === essTimelineFilter);
    });
    renderEssencialTimeline(essLastMonthTxs);
}

function formatRelativeShortDate(isoStr) {
    if (!isoStr) return '—';
    const clean = String(isoStr).split('T')[0];
    const today = getTodayIsoDate();
    if (clean === today) return 'Hoje';
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yestIso = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;
    if (clean === yestIso) return 'Ontem';
    const parts = clean.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
    return formatDate(clean);
}

function getEssCategoryVisual(cat, tipo) {
    if (tipo === 'receita') return { icon: 'fa-arrow-trend-up', cls: 'in' };
    const c = normalizeStr(cat || '');
    if (c.includes('aliment') || c.includes('mercado')) return { icon: 'fa-utensils', cls: 'cat-food' };
    if (c.includes('moradia') || c.includes('utilid')) return { icon: 'fa-house', cls: 'cat-home' };
    if (c.includes('transp')) return { icon: 'fa-car', cls: 'cat-trans' };
    if (c.includes('cartao')) return { icon: 'fa-credit-card', cls: 'cat-card' };
    if (c.includes('saude')) return { icon: 'fa-heart-pulse', cls: 'cat-health' };
    if (c.includes('lazer')) return { icon: 'fa-film', cls: 'cat-card' };
    if (c.includes('educa')) return { icon: 'fa-graduation-cap', cls: 'cat-trans' };
    return { icon: 'fa-bag-shopping', cls: 'out' };
}

function renderEssencialTimeline(monthTxs) {
    const listEl = document.getElementById('essTimelineList');
    const subEl = document.getElementById('essTimelineSub');
    if (!listEl) return;

    const visibleTxs = (monthTxs || [])
        .filter(t => !isInternalTransfer(t))
        .filter(t => essTimelineFilter === 'todos' || t.tipo === essTimelineFilter)
        .sort(compareTxDateTimeDesc);

    if (subEl) {
        const label = essTimelineFilter === 'receita' ? 'entradas' : (essTimelineFilter === 'despesa' ? 'gastos' : 'movimentos');
        subEl.textContent = `${visibleTxs.length} ${label} em ${getMonthName(selectedMonth)}`;
    }

    if (!visibleTxs.length) {
        listEl.innerHTML = `
            <div class="ess-empty-state">
                <i class="fa-regular fa-face-smile"></i>
                Nenhum movimento encontrado neste filtro.<br>
                Toque em <strong>+ Nova Renda</strong> ou <strong>+ Novo Gasto</strong> acima para registrar em segundos.
            </div>
        `;
        return;
    }

    listEl.innerHTML = visibleTxs.slice(0, 14).map(t => {
        const isInc = t.tipo === 'receita';
        const vis = getEssCategoryVisual(t.categoria, t.tipo);
        const relDate = formatRelativeShortDate(t.data);
        const tm = normalizeTimeHHMM(t.hora);
        const statusDot = (t.status === 'Pendente') ? ' · <span style="color:var(--warning); font-weight:600;">Pendente</span>' : '';
        return `
            <div class="ess-tx-item">
                <span class="ess-tx-icon ${vis.cls}"><i class="fa-solid ${vis.icon}"></i></span>
                <div class="ess-tx-body" onclick="editTransaction('${esc(t.id)}')" title="Clique para editar">
                    <div class="ess-tx-name">${esc(t.descricao)}</div>
                    <div class="ess-tx-meta">
                        <span>${esc(relDate)}${tm ? ' · ' + esc(tm) : ''}</span>
                        <span>· ${esc(t.categoria || 'Outros')}</span>${statusDot}
                    </div>
                </div>
                <div class="ess-tx-right">
                    <span class="ess-tx-amount sensitive-val ${isInc ? 'in' : 'out'}">${isInc ? '+ ' : '- '}${formatMoney(t.valor)}</span>
                    <div class="ess-tx-actions">
                        <button type="button" class="action-btn" onclick="editTransaction('${esc(t.id)}')" title="Editar"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="action-btn danger" onclick="deleteTransaction('${esc(t.id)}')" title="Excluir"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function renderEssencialDashboard(monthTxs, monthConfirmed, totalIncome, totalExpense, bankTotal) {
    essLastMonthTxs = monthTxs || [];
    const firstName = (currentUser?.displayName || '').split(' ')[0];
    const greetEl = document.getElementById('essGreetingTitle');
    if (greetEl) {
        greetEl.textContent = firstName ? `Olá, ${firstName}! Veja o giro do seu dinheiro` : 'Veja o giro do seu dinheiro';
    }
    const essPeriodEl = document.getElementById('essPeriodLabel');
    if (essPeriodEl) essPeriodEl.textContent = `${getMonthName(selectedMonth)} ${selectedYear}`;

    const sobrou = subMoney(totalIncome, totalExpense);
    const incCount = monthConfirmed.filter(t => t.tipo === 'receita').length;
    const expCount = monthConfirmed.filter(t => t.tipo === 'despesa').length;
    const usagePct = totalIncome > 0 ? Math.round((totalExpense / totalIncome) * 100) : (totalExpense > 0 ? 100 : 0);
    const clampedBar = Math.max(0, Math.min(100, usagePct));
    const savedPct = totalIncome > 0 ? Math.max(0, Math.round((sobrou / totalIncome) * 100)) : 0;

    // Estado dinâmico do Cartão Principal (Economia / Saldo do Mês)
    const heroCard = document.getElementById('essHeroCard');
    const heroBadge = document.getElementById('essHeroBadge');
    const heroLabel = document.getElementById('essHeroLabel');
    const phraseEl = document.getElementById('essContextPhrase');

    if (heroCard) {
        heroCard.classList.remove('ess-state-positive', 'ess-state-warning', 'ess-state-danger');
        if (sobrou < 0) {
            heroCard.classList.add('ess-state-danger');
            if (heroBadge) heroBadge.textContent = 'No aperto';
            if (heroLabel) heroLabel.textContent = 'Saiu a mais no mês';
            if (phraseEl) phraseEl.innerHTML = `Atenção: seus gastos passaram da sua renda em <strong>${formatMoney(Math.abs(sobrou))}</strong> neste mês.`;
        } else if (totalIncome > 0 && usagePct >= 80) {
            heroCard.classList.add('ess-state-warning');
            if (heroBadge) heroBadge.textContent = 'Atenção';
            if (heroLabel) heroLabel.textContent = 'Sobrou (Sua Economia)';
            if (phraseEl) phraseEl.innerHTML = `Atenção: seus gastos já passaram de <strong>${usagePct}%</strong> da sua renda este mês.`;
        } else if (totalIncome > 0) {
            heroCard.classList.add('ess-state-positive');
            if (heroBadge) heroBadge.textContent = savedPct >= 20 ? 'Ótimo ritmo' : 'No azul';
            if (heroLabel) heroLabel.textContent = 'Sobrou (Sua Economia)';
            if (phraseEl) phraseEl.innerHTML = `Você economizou <strong>${savedPct}%</strong> do que ganhou em ${getMonthName(selectedMonth)} — excelente controle!`;
        } else {
            heroCard.classList.add('ess-state-positive');
            if (heroBadge) heroBadge.textContent = 'Comece agora';
            if (heroLabel) heroLabel.textContent = 'Sobrou (Sua Economia)';
            if (phraseEl) phraseEl.textContent = 'Cadastre o que entrou e o que saiu este mês para ver sua economia na hora.';
        }
    }

    animateMoneyValue(document.getElementById('essBalanceVal'), sobrou);
    animateMoneyValue(document.getElementById('essBankLiquidityVal'), bankTotal);
    animateMoneyValue(document.getElementById('essInVal'), totalIncome);
    animateMoneyValue(document.getElementById('essOutVal'), totalExpense);

    const inSub = document.getElementById('essInSub');
    const outSub = document.getElementById('essOutSub');
    if (inSub) inSub.textContent = `${incCount} recebimento${incCount === 1 ? '' : 's'} confirmado${incCount === 1 ? '' : 's'}`;
    if (outSub) outSub.textContent = `${expCount} gasto${expCount === 1 ? '' : 's'} no período`;

    // Bloco 3: Barra de progresso do Giro / Uso da Renda
    const usagePctEl = document.getElementById('essUsagePct');
    const usageFill = document.getElementById('essUsageBarFill');
    const usageTrack = document.getElementById('essUsageBarTrack');
    const usageSub = document.getElementById('essUsageSub');
    if (usagePctEl) usagePctEl.textContent = `${usagePct}%`;
    if (usageTrack) usageTrack.setAttribute('aria-valuenow', String(clampedBar));
    if (usageFill) {
        usageFill.style.width = `${clampedBar}%`;
        usageFill.style.background = usagePct >= 95
            ? 'linear-gradient(90deg, #F43F5E, #E11D48)'
            : usagePct >= 75
                ? 'linear-gradient(90deg, #F59E0B, #FBBF24)'
                : 'linear-gradient(90deg, #10B981, #34D399)';
    }
    if (usageSub) {
        usageSub.textContent = totalIncome > 0
            ? (usagePct > 100
                ? `Passou ${usagePct - 100}% acima do que entrou no mês`
                : `${usagePct}% da sua renda comprometida`)
            : 'Adicione sua renda para ver o giro em %';
    }

    // Donut Minimalista: Seus Gastos vs. Sua Economia
    const savedVisual = Math.max(0, sobrou);
    const legOut = document.getElementById('essLegendOutVal');
    const legSave = document.getElementById('essLegendSaveVal');
    const legSaveTitle = document.getElementById('essLegendSaveTitle');
    const centerPct = document.getElementById('essDonutCenterPct');
    const centerLbl = document.getElementById('essDonutCenterLabel');

    if (legOut) legOut.textContent = formatMoney(totalExpense);
    if (legSave) legSave.textContent = formatMoney(Math.abs(sobrou));
    if (legSaveTitle) legSaveTitle.textContent = sobrou < 0 ? 'Diferença negativa' : 'Sua Economia';
    if (centerPct) centerPct.textContent = sobrou < 0 ? `${Math.min(999, usagePct)}%` : `${savedPct}%`;
    if (centerLbl) centerLbl.textContent = sobrou < 0 ? 'da renda gasta' : 'guardado';

    const donutCanvas = document.getElementById('essGiroDonutChart');
    if (donutCanvas && typeof Chart !== 'undefined') {
        destroyChart('essGiroDonutChart');
        const hasValues = totalExpense > 0 || savedVisual > 0;
        chartInstances['essGiroDonutChart'] = new Chart(donutCanvas, {
            type: 'doughnut',
            data: {
                labels: hasValues ? ['Seus Gastos', 'Sua Economia'] : ['Sem lançamentos'],
                datasets: [{
                    data: hasValues ? [totalExpense, savedVisual] : [1],
                    backgroundColor: hasValues ? ['#F43F5E', '#10B981'] : ['rgba(148,163,184,0.22)'],
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '72%',
                plugins: {
                    legend: { display: false },
                    tooltip: hasValues ? getChartTooltipOptions() : { enabled: false }
                }
            }
        });
    }

    // Top 3 categorias onde mais saiu dinheiro
    const topCatsEl = document.getElementById('essTopCatsList');
    if (topCatsEl) {
        const catTotals = {};
        monthConfirmed.filter(t => t.tipo === 'despesa').forEach(t => {
            const c = t.categoria || 'Outros';
            catTotals[c] = addMoney(catTotals[c] || 0, t.valor || 0);
        });
        const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]).slice(0, 3);
        if (!sortedCats.length) {
            topCatsEl.innerHTML = '<div style="font-size:12.5px; color:var(--text-sec);">Seus principais gastos aparecerão aqui automaticamente.</div>';
        } else {
            topCatsEl.innerHTML = sortedCats.map(([cat, val]) => {
                const pct = totalExpense > 0 ? Math.round((val / totalExpense) * 100) : 0;
                const vis = getEssCategoryVisual(cat, 'despesa');
                return `
                    <div class="ess-top-cat-row">
                        <div class="ess-top-cat-meta">
                            <span><i class="fa-solid ${vis.icon}" style="color:var(--accent); font-size:11px;"></i>${esc(cat)}</span>
                            <strong class="sensitive-val">${formatMoney(val)} · ${pct}%</strong>
                        </div>
                        <div class="ess-top-cat-bar"><div style="width:${Math.min(100, pct)}%;"></div></div>
                    </div>
                `;
            }).join('');
        }
    }

    renderEssencialTimeline(monthTxs);
}

function renderRule503020(monthConfirmed, totalIncome, totalExpense) {
    const needsCats = ['Moradia', 'Alimentação', 'Saúde', 'Utilidades', 'Educação', 'Impostos'];
    const expenses = monthConfirmed.filter(t => t.tipo === 'despesa');
    const needsVal = expenses.filter(t => needsCats.includes(t.categoria)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const wantsVal = expenses.filter(t => !needsCats.includes(t.categoria)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const saveVal = Math.max(0, totalIncome - totalExpense);

    const needsPct = totalIncome > 0 ? (needsVal / totalIncome) * 100 : 0;
    const wantsPct = totalIncome > 0 ? (wantsVal / totalIncome) * 100 : 0;
    const savePct = totalIncome > 0 ? (saveVal / totalIncome) * 100 : 0;

    const setEl = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setEl('ruleNeedsVal', formatMoney(needsVal));
    setEl('ruleWantsVal', formatMoney(wantsVal));
    setEl('ruleSaveVal', formatMoney(saveVal));
    setEl('ruleNeedsPct', needsPct.toFixed(0) + '%');
    setEl('ruleWantsPct', wantsPct.toFixed(0) + '%');
    setEl('ruleSavePct', savePct.toFixed(0) + '%');

    const nBar = document.getElementById('ruleNeedsBar');
    const wBar = document.getElementById('ruleWantsBar');
    const sBar = document.getElementById('ruleSaveBar');
    if (nBar) { nBar.style.width = Math.min(100, needsPct).toFixed(1) + '%'; nBar.style.background = needsPct > 55 ? 'var(--error)' : needsPct > 50 ? 'var(--warning)' : 'var(--accent)'; }
    if (wBar) { wBar.style.width = Math.min(100, wantsPct).toFixed(1) + '%'; wBar.style.background = wantsPct > 35 ? 'var(--error)' : wantsPct > 30 ? 'var(--warning)' : 'var(--purple)'; }
    if (sBar) { sBar.style.width = Math.min(100, savePct).toFixed(1) + '%'; sBar.style.background = savePct >= 20 ? 'var(--success)' : savePct > 0 ? 'var(--warning)' : 'var(--error)'; }

    const statusBadge = document.getElementById('rule503020StatusBadge');
    const tipBox = document.getElementById('rule503020Tip');
    if (!statusBadge || !tipBox) return;

    let badgeText = 'Comece agora';
    let badgeClass = 'status-info';
    let tip = 'Clique em "Recebi dinheiro" e "Gastei dinheiro" acima para acompanhar o equilíbrio do seu mês automaticamente.';

    if (totalIncome > 0) {
        if (totalExpense > totalIncome) {
            badgeText = 'Atenção: gastou mais que ganhou';
            badgeClass = 'status-error';
            tip = `Seus gastos superaram suas entradas em ${formatMoney(totalExpense - totalIncome)}. Vale revisar as maiores categorias abaixo e criar um limite de gasto.`;
        } else if (savePct >= 20 && needsPct <= 55 && wantsPct <= 35) {
            badgeText = 'Mês muito equilibrado!';
            badgeClass = 'status-success';
            tip = `Excelente! Você está guardando ${savePct.toFixed(0)}% da sua renda (${formatMoney(saveVal)}). Que tal direcionar parte disso para sua Reserva de Emergência em Metas?`;
        } else if (needsPct > 55) {
            badgeText = 'Essenciais acima de 50%';
            badgeClass = 'status-warning';
            tip = `Seus custos essenciais estão em ${needsPct.toFixed(0)}% da renda. Aos poucos, tente reduzir contas fixas ou buscar uma fonte de renda extra.`;
        } else if (wantsPct > 35) {
            badgeText = 'Estilo de vida acima de 30%';
            badgeClass = 'status-warning';
            tip = `Gastos com lazer/cartão/outros chegaram a ${wantsPct.toFixed(0)}%. Criar um teto em "Limites de Gasto" ajuda muito a frear sem sofrimento.`;
        } else {
            badgeText = 'No caminho certo';
            badgeClass = 'status-info';
            tip = `Você já está fechando no azul com ${savePct.toFixed(0)}% de sobra (${formatMoney(saveVal)}). A meta ideal da regra é chegar a 20% guardados!`;
        }
    }
    statusBadge.className = 'status-badge ' + badgeClass;
    statusBadge.textContent = badgeText;
    tipBox.innerHTML = `<i class="fa-solid fa-lightbulb" style="color:var(--gold); font-size:16px; flex-shrink:0;"></i><span>${esc(tip)}</span>`;
}

async function renderDashboard() {
    const [transactions, banks, investments, debts, budgets, goals] = await Promise.all([
        loadTransactions(), loadBanks(), loadInvestments(), loadDebts(), loadBudgets(), loadGoals()
    ]);

    const isCreditCardBank = b => b.tipoConta === 'Cartão de Crédito' || b.pluggyAccountType === 'CREDIT';
    const bankTotal = sumMoney(banks.filter(b => !isCreditCardBank(b)), b => b.saldo);
    const invTotal = sumMoney(investments, i => i.valor);
    const debtTotal = sumMoney(debts, d => d.valorTotal);
    const netWorth = subMoney(addMoney(bankTotal, invTotal), debtTotal);

    const monthTxs = getMonthTransactions(transactions);
    const monthConfirmed = monthTxs.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));
    const totalIncome = sumMoney(monthConfirmed.filter(t => t.tipo === 'receita'), t => t.valor);
    const totalExpense = sumMoney(monthConfirmed.filter(t => t.tipo === 'despesa'), t => t.valor);
    const cashGen = subMoney(totalIncome, totalExpense);
    const savingsRate = totalIncome > 0 ? (cashGen / totalIncome) * 100 : 0;

    updateGettingStartedChecklist(transactions, budgets, goals);
    renderEssencialDashboard(monthTxs, monthConfirmed, totalIncome, totalExpense, bankTotal);
    renderRule503020(monthConfirmed, totalIncome, totalExpense);
    renderSafeToSpendAndInsights(transactions, banks, monthTxs, monthConfirmed, totalIncome, totalExpense, bankTotal);
    renderRecurringRadar(transactions);
    updateDashboardAuditBanner(transactions);

    const activeIncome = monthConfirmed.filter(t => t.tipo === 'receita' && !isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const passiveTxIncome = monthConfirmed.filter(t => t.tipo === 'receita' && isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const invDividends = investments.reduce((s, i) => s + (parseFloat(i.dividendos) || 0), 0);
    const passiveMonthly = Math.max(passiveTxIncome, invDividends);
    const fireCoverage = totalExpense > 0 ? Math.min(100, (passiveMonthly / totalExpense) * 100) : (passiveMonthly > 0 ? 100 : 0);

    // Financial Score (0 - 1000)
    let score = 450;
    if (savingsRate >= 30) score += 220;
    else if (savingsRate >= 15) score += 140;
    else if (savingsRate > 0) score += 70;
    if (bankTotal >= totalExpense * 3) score += 130;
    else if (bankTotal > totalExpense) score += 70;
    if (invTotal > debtTotal * 2) score += 120;
    if (fireCoverage >= 20) score += 80;
    score = Math.min(990, Math.max(250, Math.round(score)));
    const scorePct = Math.round((score / 1000) * 100);
    const scoreLabel = score >= 800 ? 'Excelente' : score >= 650 ? 'Saudável' : score >= 500 ? 'Moderado' : 'Atenção';

    animateMoneyValue(document.getElementById('execNetWorth'), netWorth);
    document.getElementById('execNetWorthBreakdown').textContent = `Bancos ${formatMoney(bankTotal)} + Investimentos ${formatMoney(invTotal)} − Dívidas ${formatMoney(debtTotal)}`;
    document.getElementById('execFirePct').textContent = fireCoverage.toFixed(1) + '%';
    document.getElementById('execFireBar').style.width = Math.min(100, fireCoverage).toFixed(1) + '%';
    document.getElementById('execPassiveMonthly').textContent = formatMoney(passiveMonthly);
    document.getElementById('execExpenseMonthly').textContent = formatMoney(totalExpense);

    document.getElementById('execScoreVal').textContent = score;
    document.getElementById('execScoreLabel').textContent = scoreLabel;
    document.getElementById('execScoreCircle').style.setProperty('--score-pct', scorePct + '%');

    animateMoneyValue(document.getElementById('kpiSaldoVal'), bankTotal);
    document.getElementById('kpiSaldoTrend').innerHTML = `<i class="fa-solid fa-building-columns" style="color:var(--accent);"></i> ${banks.length} instituições conectadas`;
    animateMoneyValue(document.getElementById('kpiReceitaVal'), totalIncome);
    document.getElementById('kpiReceitaTrend').innerHTML = `<i class="fa-solid fa-arrow-up"></i> Passiva: <span class="sensitive-val">${formatMoney(passiveTxIncome)}</span>`;
    animateMoneyValue(document.getElementById('kpiDespesaVal'), totalExpense);
    document.getElementById('kpiDespesaTrend').innerHTML = `<i class="fa-solid fa-arrow-down"></i> ${monthConfirmed.filter(t => t.tipo === 'despesa').length} lançamentos no mês`;
    animateMoneyValue(document.getElementById('kpiEconomiaVal'), cashGen);
    document.getElementById('kpiEconomiaTrend').innerHTML = `<span class="${savingsRate >= 0 ? 'trend-up' : 'trend-down'}">${savingsRate.toFixed(1)}% taxa de poupança</span>`;

    const sbStatus = document.getElementById('sidebarSyncStatus');
    if (sbStatus) sbStatus.textContent = `${banks.length} bancos via Open Finance`;

    // Connected Banks Strip
    const strip = document.getElementById('dashboardBanksStrip');
    if (strip) {
        strip.innerHTML = '';
        banks.forEach(b => {
            const { name: bankDisplayName, brand } = getBankBrandInfo(b.instituicao, b.agenciaConta);
            const div = document.createElement('div');
            div.className = 'bank-mini-card';
            div.onclick = () => navigate('bancos', document.querySelector('[data-page="bancos"]'));
            div.innerHTML = `
                ${getBankLogoHTML(b.instituicao, b.agenciaConta, 'md')}
                <div style="min-width:0; flex:1;">
                    <div style="font-size:13px; font-weight:700; color:var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(bankDisplayName)}</div>
                    <div style="font-size:11px; color:var(--text-sec);">${esc(b.tipoConta || 'Conta')}</div>
                </div>
                <div class="sensitive-val" style="font-size:13.5px; font-weight:700; color:var(--text-main);">${formatMoney(b.saldo)}</div>
            `;
            strip.appendChild(div);
        });
        const addBtn = document.createElement('div');
        addBtn.className = 'bank-mini-card';
        addBtn.style.borderStyle = 'dashed';
        addBtn.style.justifyContent = 'center';
        addBtn.onclick = () => openBankModal();
        addBtn.innerHTML = `<i class="fa-solid fa-plus" style="color:var(--accent);"></i><span style="font-size:13px; font-weight:600; color:var(--accent);">Conectar Banco API</span>`;
        strip.appendChild(addBtn);
    }

    // Recent Transactions (com edição e exclusão direta!)
    const recentBody = document.getElementById('recentTransactionsBody');
    if (recentBody) {
        recentBody.innerHTML = '';
        if (!transactions.length) {
            recentBody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align:center; padding:32px 16px; color:var(--text-sec); white-space:normal;">
                        <div style="font-size:22px; color:var(--accent); margin-bottom:8px;"><i class="fa-solid fa-seedling"></i></div>
                        <strong style="display:block; color:var(--text-main); margin-bottom:4px;">Nenhum lançamento ainda</strong>
                        <span style="display:block; font-size:12.5px; margin-bottom:12px;">Comece anotando seu salário ou seu primeiro gasto — leva menos de 10 segundos.</span>
                        <button class="btn btn-primary btn-sm" onclick="openTransactionModal('receita')"><i class="fa-solid fa-plus"></i> Fazer primeiro lançamento</button>
                    </td>
                </tr>
            `;
        } else {
            transactions.slice(0, 12).forEach(t => {
                const isIncome = t.tipo === 'receita';
                const isTransfer = isInternalTransfer(t);
                const st = t.status || 'Confirmado';
                const stClass = isTransfer ? 'status-info' : (st === 'Confirmado' ? 'status-success' : 'status-warning');
                const row = document.createElement('tr');
                if (isTransfer) row.className = 'tx-row-transfer';
                row.style.cursor = 'pointer';
                row.title = 'Clique para editar valor, tipo ou categoria';
                row.onclick = (e) => {
                    if (e.target.closest('button')) return;
                    editTransaction(t.id);
                };
                const iconHtml = isTransfer
                    ? '<span class="tx-icon-pill transfer"><i class="fa-solid fa-right-left"></i></span>'
                    : `<span class="tx-icon-pill ${isIncome ? 'income' : 'expense'}"><i class="fa-solid fa-${isIncome ? 'arrow-trend-up' : 'arrow-trend-down'}"></i></span>`;
                const valColor = isTransfer ? 'var(--text-sec)' : (isIncome ? 'var(--success)' : 'var(--error)');
                const valPrefix = isTransfer ? '⇄ ' : (isIncome ? '+ ' : '- ');
                row.innerHTML = `
                    <td class="tx-desc-cell">
                        <div class="tx-row-head">
                            ${iconHtml}
                            <div style="min-width:0; flex:1;">
                                <div class="tx-desc-title" title="${esc(t.descricao)}">${esc(t.descricao)}</div>
                                <div class="tx-submeta">
                                    ${t.conta ? getBankLogoHTML(t.conta, '', 'xs') : ''}
                                    <span>${esc(t.conta || 'Manual')} · ${esc(t.metodo || 'PIX')}</span>
                                    ${isTransfer ? '<span class="tag tag-transfer" style="padding:1px 6px; font-size:10px;">Não soma</span>' : ''}
                                </div>
                            </div>
                        </div>
                    </td>
                    <td class="sensitive-val tx-amount-cell" style="color:${valColor};">${valPrefix}${formatMoney(t.valor)}</td>
                    <td><span class="tag ${isTransfer ? 'tag-transfer' : ''}">${esc(isTransfer ? 'Transferência Interna' : (t.categoria || 'Outros'))}</span></td>
                    <td>${formatDateTimeCell(t.data, t.hora)}</td>
                    <td><span class="status-badge ${stClass}">${esc(isTransfer ? 'Interna' : st)}</span></td>
                    <td>
                        <button class="action-btn" onclick="toggleTxInternalTransfer('${esc(t.id)}')" title="${isTransfer ? 'Voltar a somar nos totais' : 'Marcar como transferência entre minhas contas'}"><i class="fa-solid fa-right-left"></i></button>
                        <button class="action-btn" onclick="editTransaction('${esc(t.id)}')" title="Editar lançamento"><i class="fa-solid fa-pen-to-square"></i></button>
                        <button class="action-btn danger" onclick="deleteTransaction('${esc(t.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
                    </td>
                `;
                recentBody.appendChild(row);
            });
        }
    }

    // Cash Flow Chart (6 months ending at selectedYear/selectedMonth)
    destroyChart('cashFlowChart');
    const months = [];
    const incomeByMonth = [];
    const expenseByMonth = [];
    const confirmedAll = transactions.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));
    for (let i = 5; i >= 0; i--) {
        const mDate = new Date(selectedYear, selectedMonth - i, 1);
        months.push(`${getShortMonthName(mDate.getMonth())}/${String(mDate.getFullYear()).slice(-2)}`);
        const ms = getMonthTransactions(confirmedAll, mDate.getFullYear(), mDate.getMonth());
        incomeByMonth.push(ms.filter(t => t.tipo === 'receita').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0));
        expenseByMonth.push(ms.filter(t => t.tipo === 'despesa').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0));
    }

    const cashFlowCanvas = document.getElementById('cashFlowChart');
    chartInstances['cashFlowChart'] = new Chart(cashFlowCanvas, {
        type: 'line',
        data: {
            labels: months,
            datasets: [
                {
                    label: 'Receitas',
                    data: incomeByMonth,
                    borderColor: '#10B981',
                    backgroundColor: createAreaGradient(cashFlowCanvas, 'rgba(16, 185, 129, 0.28)', 'rgba(16, 185, 129, 0.0)'),
                    tension: 0.38,
                    fill: true,
                    borderWidth: 2.5,
                    pointRadius: 3,
                    pointHoverRadius: 6
                },
                {
                    label: 'Despesas',
                    data: expenseByMonth,
                    borderColor: '#F43F5E',
                    backgroundColor: createAreaGradient(cashFlowCanvas, 'rgba(244, 63, 94, 0.24)', 'rgba(244, 63, 94, 0.0)'),
                    tension: 0.38,
                    fill: true,
                    borderWidth: 2.5,
                    pointRadius: 3,
                    pointHoverRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { position: 'bottom' }, tooltip: getChartTooltipOptions() },
            scales: { y: { beginAtZero: true }, x: { grid: { display: false } } }
        }
    });

    // Expense Category Doughnut
    destroyChart('expenseCategoryChart');
    const expMap = {};
    monthConfirmed.filter(t => t.tipo === 'despesa').forEach(t => {
        expMap[t.categoria || 'Outros'] = (expMap[t.categoria || 'Outros'] || 0) + (parseFloat(t.valor) || 0);
    });
    const catLabels = Object.keys(expMap);
    const catData = Object.values(expMap);
    chartInstances['expenseCategoryChart'] = new Chart(document.getElementById('expenseCategoryChart'), {
        type: 'doughnut',
        data: {
            labels: catLabels.length ? catLabels : ['Sem despesas'],
            datasets: [{ data: catData.length ? catData : [1], backgroundColor: ['#6366F1', '#38BDF8', '#F59E0B', '#F43F5E', '#10B981', '#A78BFA', '#94A3B8'], borderWidth: 0, hoverOffset: 6 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '66%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, padding: 10 } }, tooltip: getChartTooltipOptions() } }
    });

    // Income Split Chart (Ativa vs Passiva)
    document.getElementById('dashActiveIncomeVal').textContent = formatMoney(activeIncome);
    document.getElementById('dashPassiveIncomeVal').textContent = formatMoney(passiveTxIncome);
    const passiveShare = totalIncome > 0 ? ((passiveTxIncome / totalIncome) * 100).toFixed(1) : '0.0';
    document.getElementById('dashPassiveRatio').textContent = passiveShare + '%';

    destroyChart('incomeSplitChart');
    chartInstances['incomeSplitChart'] = new Chart(document.getElementById('incomeSplitChart'), {
        type: 'doughnut',
        data: {
            labels: ['Renda Ativa', 'Renda Passiva'],
            datasets: [{ data: (activeIncome + passiveTxIncome) > 0 ? [activeIncome, passiveTxIncome] : [1, 0], backgroundColor: ['#38BDF8', '#10B981'], borderWidth: 0, hoverOffset: 6 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: getChartTooltipOptions() } }
    });
}

/* ---------- RENDER: OPEN FINANCE & BANCOS ---------- */
async function renderBancos() {
    const [banks, transactions] = await Promise.all([loadBanks(), loadTransactions()]);
    const totalLiquidity = banks.filter(b => b.tipoConta !== 'Cartão de Crédito' && b.pluggyAccountType !== 'CREDIT').reduce((s, b) => s + (parseFloat(b.saldo) || 0), 0);
    const syncedTxsCount = transactions.filter(t => t.source && t.source !== 'Manual').length;

    document.getElementById('kpiBankLiquidity').textContent = formatMoney(totalLiquidity);
    document.getElementById('kpiBankLiquidityTrend').textContent = 'Disponível imediato em contas';
    document.getElementById('kpiBankCount').textContent = banks.length;
    document.getElementById('kpiBankCountTrend').textContent = '100% autenticadas via API/Open Finance';
    document.getElementById('kpiBankSyncedTxs').textContent = syncedTxsCount;
    document.getElementById('kpiBankSyncedTrend').textContent = 'Conciliadas automaticamente';

    const grid = document.getElementById('connectedBanksGrid');
    grid.innerHTML = '';

    banks.forEach(b => {
        const { name: bankDisplayName, brand } = getBankBrandInfo(b.instituicao, b.agenciaConta);
        // Auto-corrige silenciosamente bancos salvos anteriormente como "MeuPluggy" ou nome bruto
        if (b.id && bankDisplayName && bankDisplayName !== b.instituicao && /meupluggy|pluggy|unibanco|s\.?a\.?/i.test(b.instituicao || '')) {
            b.instituicao = bankDisplayName;
            upsertDoc('banks', { id: b.id, instituicao: bankDisplayName }).catch(() => {});
        }
        const syncTime = b.lastSync ? new Date(b.lastSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Nunca';
        const lastCheckedRaw = getBankMeta(b, 'lastCheckedAt', '');
        const checkedTime = lastCheckedRaw ? new Date(lastCheckedRaw).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
        const card = document.createElement('div');
        card.className = 'bank-card';
        const isCard = b.tipoConta === 'Cartão de Crédito' || b.pluggyAccountType === 'CREDIT';
        const pluggyItemId = b.pluggyItemId || (/^[0-9a-f-]{32,}$/i.test(b.apiKey || '') ? b.apiKey : '');
        const stText = b.status || 'Conectada';
        const stBadgeCls = /reautorizar|erro|expirad/i.test(stText)
            ? 'status-error'
            : /atualiz|pendente|aguard/i.test(stText)
                ? 'status-warning'
                : 'status-success';
        const bDisplayMode = getBankMeta(b, 'billDisplayMode', 'open');
        const bTotalUsed = getBankMeta(b, 'totalUsedCredit', null);
        const bBillSource = getBankMeta(b, 'billSource', null);
        const bLastClosedAmt = parseFloat(getBankMeta(b, 'lastClosedBillAmount', 0)) || 0;
        const bLastClosedDue = getBankMeta(b, 'lastClosedBillDue', null);
        const bAvailLimit = getBankMeta(b, 'availableCreditLimit', null);
        const bAutoInvest = parseFloat(getBankMeta(b, 'automaticallyInvestedBalance', 0)) || 0;

        const showTotalCardMode = isCard && bDisplayMode === 'total' && typeof bTotalUsed === 'number';
        const displayedCardVal = showTotalCardMode ? bTotalUsed : (parseFloat(b.saldo) || 0);
        const balanceLabel = isCard
            ? (showTotalCardMode ? 'Total Usado no Cartão' : (bBillSource === 'open_cycle_calc' ? 'Fatura Aberta' : 'Fatura Atual'))
            : 'Saldo Sincronizado';
        const otherBillNote = (isCard && typeof bTotalUsed === 'number' && Math.abs(bTotalUsed - (parseFloat(b.saldo) || 0)) >= 0.5)
            ? (showTotalCardMode
                ? ` · Fatura aberta: ${formatMoney(b.saldo)}`
                : ` · Usado total: ${formatMoney(bTotalUsed)}`)
            : '';
        const closedBillNote = (isCard && bLastClosedAmt > 0 && bLastClosedDue)
            ? `<div style="font-size:10.5px; color:var(--text-sec); margin-top:2px;">Última fechada: ${formatMoney(bLastClosedAmt)} (venc. ${formatDate(bLastClosedDue)})</div>`
            : '';
        const availNote = (isCard && typeof bAvailLimit === 'number')
            ? ` · Disp.: ${formatMoney(bAvailLimit)}`
            : '';
        const cardExtra = (isCard && b.creditLimit)
            ? `<div style="font-size:11px; color:var(--text-sec); margin-top:3px; line-height:1.4;">Limite: ${formatMoney(b.creditLimit)}${availNote}${b.balanceDueDate ? ' · Venc. ' + formatDate(b.balanceDueDate) : ''}${otherBillNote}</div>${closedBillNote}`
            : (!isCard && bAutoInvest > 0)
                ? `<div style="font-size:11px; color:var(--success); margin-top:3px;">Aplicação automática: ${formatMoney(bAutoInvest)}</div>`
                : '';
        card.innerHTML = `
            <div class="bank-card-accent" style="background:${brand.gradient};"></div>
            <div class="bank-card-header">
                <div class="bank-card-identity">
                    ${getBankLogoHTML(b.instituicao, b.agenciaConta, 'md')}
                    <div class="bank-card-title-wrap">
                        <strong>${esc(bankDisplayName)}</strong>
                        <span title="${esc(b.tipoConta)} · ${esc(b.agenciaConta || 'Conta API')}">${esc(b.tipoConta)} · ${esc(b.agenciaConta || 'Conta API')}</span>
                    </div>
                </div>
                <span class="status-badge ${stBadgeCls}"><span class="status-dot"></span> ${esc(stText)}</span>
            </div>
            <div class="bank-card-balance">
                <div>
                    <small>${balanceLabel}</small>
                    <div class="val sensitive-val" style="${isCard ? 'color:var(--error);' : ''}">${formatMoney(displayedCardVal)}</div>
                    ${cardExtra}
                </div>
                <span class="tag"><i class="fa-solid fa-shield-halved" style="color:var(--accent);"></i> ${esc((b.metodo || 'Open Finance').split(' ')[0])}</span>
            </div>
            <div class="bank-card-meta">
                <span>Método: <strong>${esc(b.metodo || 'Open Finance')}</strong></span>
                <span title="${checkedTime ? `Última coleta no banco: ${syncTime} · Verificado pelo app às ${checkedTime}` : `Última coleta no banco: ${syncTime}`}">Banco: ${esc(syncTime)}${checkedTime ? ` · App: ${esc(checkedTime)}` : ''}</span>
            </div>
            <div class="bank-card-actions">
                <button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="syncBankAccount('${esc(b.id)}')"><i class="fa-solid fa-arrows-rotate"></i> Sincronizar API</button>
                ${isCard ? `<button class="btn btn-outline btn-sm" onclick="openCardBillModal('${esc(b.id)}')" title="Raio-X da Fatura e filtros do cartão"><i class="fa-solid fa-file-invoice-dollar"></i></button>` : ''}
                ${pluggyItemId ? `<button class="btn btn-outline btn-sm" onclick="reconnectPluggyBank('${esc(b.id)}')" title="Reautorizar / Forçar nova coleta pelo Pluggy Connect"><i class="fa-solid fa-plug-circle-bolt"></i></button>` : ''}
                <button class="btn btn-outline btn-sm" onclick="openBankModal('${esc(b.id)}')" title="Configurar API / Editar"><i class="fa-solid fa-key"></i></button>
                <button class="btn btn-outline btn-sm" style="color:var(--error);" onclick="deleteBankConnection('${esc(b.id)}')" title="Desconectar"><i class="fa-solid fa-link-slash"></i></button>
            </div>
        `;
        grid.appendChild(card);
    });

    if (!banks.length) {
        grid.innerHTML = '<div class="card" style="grid-column:1/-1; text-align:center; padding:40px; color:var(--text-sec);">Nenhuma instituição conectada. Clique em "Conectar Instituição" para vincular seu banco via Open Finance.</div>';
    }

    // Populate statement bank selector & gateway config
    const stSelect = document.getElementById('statementBankSelect');
    if (stSelect) {
        stSelect.innerHTML = banks.map(b => `<option value="${esc(b.instituicao)}">${esc(b.instituicao)} (${esc(b.tipoConta)})</option>`).join('') || '<option value="Conta Principal">Conta Principal</option>';
    }

    loadApiGatewayConfigUI();
    initStatementDropzone();
    updatePluggyAutoSyncUI();
    renderCsvCleanupBar(transactions);
}

function isCsvImportedTx(t) {
    if (!t || t.virtual) return false;
    if (t.pluggyTxId || t.source === 'Pluggy Open Finance') return false;
    return t.source === 'Importação OFX/CSV' || t.metodo === 'Extrato OFX/CSV';
}

function renderCsvCleanupBar(transactions) {
    const bar = document.getElementById('csvCleanupBar');
    const summaryEl = document.getElementById('csvCleanupSummary');
    const actionsEl = document.getElementById('csvCleanupActions');
    if (!bar || !summaryEl || !actionsEl) return;

    const csvTxs = (transactions || []).filter(isCsvImportedTx);
    if (!csvTxs.length) {
        bar.style.display = 'none';
        return;
    }

    const byBank = {};
    csvTxs.forEach(t => {
        const b = t.conta || 'Sem banco';
        byBank[b] = (byBank[b] || 0) + 1;
    });
    const bankEntries = Object.entries(byBank).sort((a, b) => b[1] - a[1]);
    const detailTxt = bankEntries.map(([b, c]) => `${b}: ${c}`).join(' · ');

    summaryEl.textContent = `Você tem ${csvTxs.length} lançamento(s) importado(s) via CSV/OFX (${detailTxt}). Apagar esses dados não afeta lançamentos da Pluggy nem manuais — e ressincroniza o Pluggy logo em seguida.`;
    let btnsHtml = bankEntries.map(([bankName, count]) =>
        `<button type="button" class="btn btn-outline btn-sm" style="color:var(--error); border-color:rgba(244,63,94,0.38);" onclick="purgeCsvImportedTransactions('${esc(bankName)}')"><i class="fa-solid fa-trash-can"></i> Apagar CSV de ${esc(bankName)} (${count})</button>`
    ).join('');
    if (bankEntries.length > 1) {
        btnsHtml += `<button type="button" class="btn btn-outline btn-sm" style="color:var(--error); border-color:rgba(244,63,94,0.38);" onclick="purgeCsvImportedTransactions('')"><i class="fa-solid fa-broom"></i> Apagar todos CSV/OFX (${csvTxs.length})</button>`;
    }
    actionsEl.innerHTML = btnsHtml;
    bar.style.display = 'flex';
}

async function purgeCsvImportedTransactions(bankFilter = '') {
    const raw = await fetchCollection('transactions');
    const targets = raw.filter(t => isCsvImportedTx(t) && (!bankFilter || (t.conta || 'Sem banco') === bankFilter));
    if (!targets.length) {
        showToast('Nenhum lançamento CSV/OFX encontrado para remover.', 'info');
        return;
    }

    const label = bankFilter ? `do banco "${bankFilter}"` : 'de todos os bancos';
    showConfirm(
        `Apagar permanentemente ${targets.length} lançamento(s) importado(s) via CSV/OFX ${label}? Seus dados do Pluggy e lançamentos manuais NÃO serão apagados, e vamos sincronizar o Pluggy automaticamente logo depois.`,
        async () => {
            try {
                if (shouldUseLocalOnly()) {
                    const targetIds = new Set(targets.map(t => t.id));
                    const ds = getLocalDataset();
                    ds.transactions = (ds.transactions || []).filter(t => !targetIds.has(t.id));
                    saveLocalDataset(ds);
                } else {
                    const colRef = getUserRef().collection('transactions');
                    for (let i = 0; i < targets.length; i += 400) {
                        const batch = db.batch();
                        targets.slice(i, i + 400).forEach(t => batch.delete(colRef.doc(t.id)));
                        await batch.commit();
                    }
                }
                appendApiLog(`Limpeza concluída: ${targets.length} lançamento(s) CSV/OFX ${label} removido(s). Ressincronizando Pluggy...`, 'ok');
                invalidateAndRefreshCurrent();
                showToast(`${targets.length} lançamento(s) CSV removido(s)! Atualizando extrato via Pluggy...`, 'success');

                // Ressincroniza automaticamente contas Pluggy para preencher o histórico limpo sem duplicatas!
                const banks = await loadBanks();
                const pluggyItems = [...new Set(banks
                    .filter(b => !bankFilter || resolveBankName(b.instituicao, b.agenciaConta) === resolveBankName(bankFilter))
                    .map(b => b.pluggyItemId || (/^[0-9a-f-]{32,}$/i.test(b.apiKey || '') ? b.apiKey : ''))
                    .filter(Boolean))];
                for (const itemId of pluggyItems) {
                    await syncPluggyItem(itemId, false, false, 0);
                }
            } catch (err) {
                appendApiLog(`Erro ao limpar CSV/OFX: ${err.message}`, 'err');
                showToast('Erro ao limpar lançamentos CSV: ' + err.message, 'error');
            }
        }
    );
}

function appendApiLog(msg, level = 'info') {
    const el = document.getElementById('apiConsoleLog');
    if (!el) return;
    const nowStr = new Date().toLocaleTimeString('pt-BR');
    const cls = level === 'ok' ? 'log-ok' : level === 'err' ? 'log-err' : level === 'warn' ? 'log-warn' : 'log-info';
    const line = document.createElement('div');
    line.className = 'log-line';
    line.innerHTML = `<span class="log-time">[${nowStr}]</span><span class="${cls}">${esc(msg)}</span>`;
    el.appendChild(line);
    el.scrollTop = el.scrollHeight;
}

function clearApiConsole() {
    const el = document.getElementById('apiConsoleLog');
    if (el) el.innerHTML = '';
}

function getDefaultPluggyProxyUrl() {
    const host = (window.location.hostname || '').toLowerCase();
    // Quando hospedado na Vercel ou domínio próprio (fora do GitHub Pages/local), usa o mesmo domínio (zero CORS!)
    if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.endsWith('github.io') && window.location.protocol.startsWith('http')) {
        return window.location.origin;
    }
    return 'https://gestaoderenda-backend-pluggy.vercel.app';
}

function onProviderChange() {
    const p = document.getElementById('apiProviderSelect')?.value;
    const baseInput = document.getElementById('apiBaseUrl');
    if (!baseInput) return;
    const defaultProxy = getDefaultPluggyProxyUrl();
    const urls = {
        custom_proxy: defaultProxy,
        pluggy: defaultProxy,
        belvo: 'https://api.belvo.com/api',
        openfinance_br: 'https://data.directory.openbankingbrasil.org.br/participants',
        itau: 'https://secure.api.itau/pix_recebimentos/v2',
        bb: 'https://api.bb.com.br/extratos/v1',
        santander: 'https://trust-open.api.santander.com.br/bank_account_information/v1',
        bradesco: 'https://openapi.bradesco.com.br/v1',
        caixa: 'https://api.caixa.gov.br/open-banking/accounts/v2',
        safra: 'https://api.safra.com.br/open-banking/v1',
        banrisul: 'https://api.banrisul.com.br/open-banking/v1',
        inter: 'https://cdpj.partners.bancointer.com.br/banking/v2',
        c6: 'https://baas-api.c6bank.info/v2',
        cora: 'https://matls-clients.api.cora.com.br/v2',
        mercadopago: 'https://api.mercadopago.com/v1',
        asaas: 'https://api.asaas.com/v3',
        pagbank: 'https://api.pagseguro.com',
        stone: 'https://api.openbank.stone.com.br/api/v1',
        efi: 'https://pix.api.efipay.com.br/v2',
        sicoob: 'https://api.sicoob.com.br/conta-corrente/v2',
        sicredi: 'https://api-parceiro.sicredi.com.br/v2',
        btg: 'https://api.empresas.btgpactual.com/v1',
        binance: 'https://api.binance.com/api/v3'
    };
    baseInput.value = urls[p] || urls.custom_proxy;
}

function loadApiGatewayConfigUI() {
    const key = 'aureon_api_gateway_' + getUserStorageScope();
    const saved = safeGetJSON(key, null);
    const defaultProxy = getDefaultPluggyProxyUrl();
    const isSameOriginVercel = defaultProxy === window.location.origin;
    if (saved) {
        const prov = saved.provider === 'sandbox' ? 'custom_proxy' : (saved.provider || 'custom_proxy');
        if (document.getElementById('apiProviderSelect')) document.getElementById('apiProviderSelect').value = prov;
        const shouldResetToDefault = !saved.baseUrl ||
            saved.baseUrl.includes('seu-projeto.vercel.app') ||
            saved.baseUrl.includes('api.pluggy.ai') ||
            (isSameOriginVercel && /\.vercel\.app/i.test(saved.baseUrl));
        const savedUrl = shouldResetToDefault ? defaultProxy : saved.baseUrl;
        if (document.getElementById('apiBaseUrl')) document.getElementById('apiBaseUrl').value = savedUrl;
        if (document.getElementById('apiClientId')) document.getElementById('apiClientId').value = saved.clientId || '';
        if (document.getElementById('apiClientSecret')) document.getElementById('apiClientSecret').value = sessionApiSecret || '';
        if (document.getElementById('apiWebhookUrl')) {
            const rawWh = saved.webhookUrl || '';
            document.getElementById('apiWebhookUrl').value = (!rawWh || rawWh.includes('aureon.app'))
                ? `${defaultProxy}/api/webhooks/open-finance`
                : rawWh;
        }
    } else if (document.getElementById('apiBaseUrl')) {
        document.getElementById('apiBaseUrl').value = defaultProxy;
    }
    const consoleEl = document.getElementById('apiConsoleLog');
    if (consoleEl && !consoleEl.children.length) {
        appendApiLog('Gateway Open Finance pronto. Configure a URL do seu Backend Proxy para conexões automáticas.', 'ok');
        appendApiLog('Para importar extratos agora mesmo sem backend, use o Importador CSV/OFX ao lado.', 'info');
    }
    updateMeuPluggyGuideVisibility();
}

function saveApiGatewayConfig() {
    const cfg = {
        provider: document.getElementById('apiProviderSelect').value,
        baseUrl: document.getElementById('apiBaseUrl').value.trim(),
        clientId: document.getElementById('apiClientId').value.trim(),
        webhookUrl: document.getElementById('apiWebhookUrl').value.trim()
    };
    sessionApiSecret = document.getElementById('apiClientSecret').value.trim();
    localStorage.setItem('aureon_api_gateway_' + getUserStorageScope(), JSON.stringify(cfg));
    localStorage.removeItem('nexus_api_gateway_' + currentProfileId);
    appendApiLog(`Configuração [${cfg.provider.toUpperCase()}] salva (Client Secret mantido apenas em memória).`, 'ok');
    showToast('Configurações salvas sem expor segredos no navegador.', 'success');
}

/* ---------- PLUGGY CONNECT WIDGET & AUTO-SYNC REAL ---------- */
let pluggySdkPromise = null;
function loadPluggySdk() {
    if (typeof window.PluggyConnect !== 'undefined') return Promise.resolve();
    if (pluggySdkPromise) return pluggySdkPromise;
    const urls = [
        'https://cdn.pluggy.ai/pluggy-connect/v2.8.2/pluggy-connect.js',
        'https://cdn.pluggy.ai/pluggy-connect/v2.5.0/pluggy-connect.js'
    ];
    pluggySdkPromise = new Promise((resolve, reject) => {
        let idx = 0;
        const tryNext = () => {
            if (idx >= urls.length) {
                pluggySdkPromise = null;
                reject(new Error('Não foi possível carregar o widget oficial do Pluggy (CDN indisponível nesta rede).'));
                return;
            }
            const s = document.createElement('script');
            s.src = urls[idx++];
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => { s.remove(); tryNext(); };
            document.head.appendChild(s);
        };
        tryNext();
    });
    return pluggySdkPromise;
}

function getPluggyProxyBaseUrl() {
    const defaultProxy = getDefaultPluggyProxyUrl();
    const isSameOriginVercel = defaultProxy === window.location.origin;
    const inputVal = document.getElementById('apiBaseUrl')?.value?.trim();
    const saved = safeGetJSON('aureon_api_gateway_' + getUserStorageScope(), null);
    let raw = inputVal || saved?.baseUrl || defaultProxy;
    if (
        !raw ||
        raw.includes('seu-projeto.vercel.app') ||
        raw.includes('api.pluggy.ai') ||
        (isSameOriginVercel && /\.vercel\.app/i.test(raw))
    ) {
        raw = defaultProxy;
    }
    raw = raw.replace(/\/api\/pluggy-(auth|connect|sync)\/?$/i, '').replace(/\/+$/, '');
    return /^https?:\/\//i.test(raw) ? raw : '';
}

async function launchPluggyConnect(existingItemId) {
    if (isDemoMode || !currentUser || currentUser.isDemo) {
        showToast('Crie ou entre na sua conta (fora do Modo Demonstração) para conectar bancos via Pluggy.', 'warning');
        return;
    }
    const proxyBase = getPluggyProxyBaseUrl();
    if (!proxyBase) {
        appendApiLog('Configure primeiro a URL do seu Backend Proxy (pasta backend-pluggy publicada na Vercel).', 'warn');
        showToast('Cole primeiro a URL do seu proxy Vercel em "URL do seu Proxy". Veja o passo a passo no Tutorial!', 'warning');
        return;
    }

    try {
        const connectUrl = `${proxyBase}/api/pluggy-connect${existingItemId ? '?itemId=' + encodeURIComponent(existingItemId) : ''}`;
        appendApiLog(`Solicitando Connect Token seguro em ${connectUrl}...`, 'info');
        const res = await fetchAureonApi(connectUrl);
        const data = await res.json();
        if (!res.ok || !data.accessToken) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }

        appendApiLog('Connect Token recebido! Abrindo widget oficial do Pluggy Open Finance...', 'ok');
        await loadPluggySdk();

        const widgetOpts = {
            connectToken: data.accessToken,
            includeSandbox: false,
            onSuccess: async (itemData) => {
                const itemId = itemData?.item?.id || existingItemId;
                appendApiLog(`Banco autorizado/atualizado no Open Finance! Item ID: ${itemId}`, 'ok');
                showToast('Banco autorizado! Puxando contas, faturas e extratos atualizados...', 'success');
                if (itemId) await syncPluggyItem(itemId, false, false, 0);
            },
            onError: (err) => {
                const detail = err?.message || err?.data?.message || err?.error || 'conexão cancelada ou recusada';
                appendApiLog(`Erro no Pluggy Connect: ${detail}`, 'err');
                showToast(`Pluggy Connect: ${detail}`, 'warning');
            },
            onClose: () => {
                appendApiLog('Janela do Pluggy Connect fechada.', 'info');
            }
        };
        if (existingItemId) widgetOpts.updateItem = existingItemId;
        const pluggyConnect = new window.PluggyConnect(widgetOpts);
        pluggyConnect.init();
    } catch (err) {
        appendApiLog(`Falha ao iniciar Pluggy Connect: ${err.message}`, 'err');
        showToast('Erro ao conectar na Pluggy: ' + err.message, 'error');
    }
}

async function reconnectPluggyBank(bankId) {
    const banks = await loadBanks();
    const bank = banks.find(b => b.id === bankId);
    if (!bank) return;
    const itemId = bank.pluggyItemId || (/^[0-9a-f-]{32,}$/i.test(bank.apiKey || '') ? bank.apiKey : '');
    if (!itemId) {
        showToast('Esta conta não possui vínculo Pluggy. Use "Conectar via Pluggy" no topo.', 'warning');
        return;
    }
    appendApiLog(`Abrindo Pluggy Connect para atualizar/reautorizar ${bank.instituicao} (Item ${itemId})...`, 'info');
    await launchPluggyConnect(itemId);
}

async function syncPluggyItem(itemId, silent = false, forceRefresh = false, retryCount = 0) {
    const proxyBase = getPluggyProxyBaseUrl();
    if (!proxyBase || !itemId) return { imported: 0, skipped: 0, accounts: 0 };

    try {
        if (!silent) {
            appendApiLog(
                retryCount > 0
                    ? `Verificando se o banco concluiu a atualização na Pluggy (tentativa ${retryCount}/4)...`
                    : forceRefresh
                        ? `Solicitando coleta de novos PIX/extratos no banco via Pluggy (Item ${itemId})...`
                        : `Sincronizando extratos e faturas na Pluggy (Item ${itemId})...`,
                'info'
            );
        }
        const syncUrl = `${proxyBase}/api/pluggy-sync?itemId=${encodeURIComponent(itemId)}&days=60${forceRefresh ? '&refresh=1' : ''}&_t=${Date.now()}`;
        const res = await fetchAureonApi(syncUrl, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }

        const isItemHealthy = data.status === 'UPDATED' && (!data.executionStatus || ['SUCCESS', 'PARTIAL_SUCCESS'].includes(data.executionStatus));
        const needsReconnect = !isItemHealthy && (
            data.refreshStatus === 'needs_reconnect' ||
            ['LOGIN_ERROR', 'OUTDATED', 'WAITING_USER_INPUT'].includes(data.status)
        );
        const cardStatusLabel = needsReconnect ? 'Reautorizar' : (data.updating ? 'Atualizando' : 'Conectada');
        if (forceRefresh && (data.refreshStatus === 'triggered' || data.refreshStatus === 'cooldown')) {
            recordPluggyRefreshTime(itemId, Date.now());
        }

        const existingBanks = await loadBanks();
        const existingTxs = await fetchCollection('transactions');
        const existingPluggyIds = new Set(existingTxs.map(t => t.pluggyTxId).filter(Boolean));
        const existingByPluggyId = new Map();
        existingTxs.forEach(t => { if (t.pluggyTxId) existingByPluggyId.set(t.pluggyTxId, t); });
        getDeletedPluggyIds().forEach(delId => existingPluggyIds.add(delId));
        // Conta apenas transações sem pluggyTxId (ex.: importadas via CSV/manual) para não engolir
        // 2 PIX/compras idênticos no mesmo dia vindos com pluggyTxId diferentes!
        const manualKeyCounts = {};
        existingTxs.forEach(t => {
            if (t.pluggyTxId) return;
            const k = `${t.data}|${normalizeStr(t.descricao)}|${Number(parseFloat(t.valor) || 0).toFixed(2)}|${t.tipo}`;
            manualKeyCounts[k] = (manualKeyCounts[k] || 0) + 1;
        });

        // 1. Atualiza / cria contas bancárias e cartões de crédito com nome real da instituição
        const accounts = Array.isArray(data.accounts) ? data.accounts : [];
        for (const acc of accounts) {
            const isCard = acc.type === 'CREDIT';
            const resolvedInst = String(resolveBankName(acc.institution || data.institution, acc.name || acc.number || '')).slice(0, 78);
            const matchBank = existingBanks.find(b =>
                (b.pluggyAccountId && b.pluggyAccountId === acc.pluggyAccountId) ||
                (b.pluggyItemId === itemId && resolveBankName(b.instituicao, b.agenciaConta) === resolvedInst && b.tipoConta === (isCard ? 'Cartão de Crédito' : 'Conta Corrente'))
            );
            const prevBalance = matchBank ? (parseFloat(matchBank.saldo) || 0) : null;
            const newBalance = parseFloat(acc.balance) || 0;
            const prevDisplayMode = getBankMeta(matchBank, 'billDisplayMode', 'open');
            // Agrupa metadados extras em `meta` (1 única chave) para respeitar sempre o limite de <= 20 chaves das regras do Firestore!
            const bankPayload = {
                instituicao: resolvedInst,
                tipoConta: isCard ? 'Cartão de Crédito' : (acc.subtype === 'SAVINGS_ACCOUNT' ? 'Conta Poupança' : 'Conta Corrente'),
                metodo: 'Open Finance (Pluggy OAuth2)',
                agenciaConta: String(acc.name || acc.number || (isCard ? 'Cartão Open Finance' : 'Conta Open Finance')).slice(0, 120),
                saldo: newBalance,
                creditLimit: acc.creditLimit ?? null,
                balanceDueDate: acc.balanceDueDate ? String(acc.balanceDueDate).split('T')[0] : null,
                apiKey: itemId,
                pluggyItemId: itemId,
                pluggyAccountId: acc.pluggyAccountId,
                pluggyAccountType: acc.type,
                autoSync: true,
                status: cardStatusLabel,
                lastSync: acc.accountUpdatedAt || data.lastUpdatedAt || new Date().toISOString(),
                meta: {
                    automaticallyInvestedBalance: parseFloat(acc.automaticallyInvestedBalance) || 0,
                    availableCreditLimit: acc.availableCreditLimit ?? null,
                    totalUsedCredit: acc.totalUsedCredit ?? null,
                    billSource: acc.billSource || null,
                    lastClosedBillAmount: acc.lastClosedBillAmount ?? null,
                    lastClosedBillDue: acc.lastClosedBillDue || null,
                    openCycleCharges: acc.openCycleCharges ?? null,
                    openCyclePaid: acc.openCyclePaid ?? 0,
                    unpostedInstallments: acc.unpostedInstallments ?? 0,
                    billsSummary: Array.isArray(acc.billsSummary) ? acc.billsSummary : [],
                    billDisplayMode: prevDisplayMode,
                    balanceCloseDate: acc.balanceCloseDate ? String(acc.balanceCloseDate).split('T')[0] : null,
                    lastCheckedAt: new Date().toISOString()
                }
            };
            if (matchBank) {
                bankPayload.id = matchBank.id;
                if (matchBank.createdAt) bankPayload.createdAt = matchBank.createdAt;
            }
            await upsertDoc('banks', bankPayload, { replace: !!matchBank });
            if (prevBalance !== null && Math.abs(prevBalance - newBalance) >= 0.01) {
                appendApiLog(`Saldo atualizado [${resolvedInst}]: ${formatMoney(prevBalance)} → ${formatMoney(newBalance)}`, 'ok');
            }
        }

        // 2. Importa extratos bancários e compras/faturas de cartão sem duplicar (com proteção contra falha individual)
        const txs = Array.isArray(data.transactions) ? data.transactions : [];
        let imported = 0;
        let skipped = 0;
        let failedSaves = 0;
        let firstSaveErr = '';
        for (const tx of txs) {
            if (!tx.data || !tx.valor) continue;
            const safeDesc = String(tx.descricao || 'Lançamento Open Finance').trim().slice(0, 175);
            let tipo = tx.tipo === 'receita' ? 'receita' : 'despesa';
            if (tipo === 'receita' && isLikelyDebitDescription(safeDesc)) tipo = 'despesa';

            if (tx.pluggyTxId && existingPluggyIds.has(tx.pluggyTxId)) {
                // Preenche automaticamente hora, metadados de cartão (em `meta`) e limpeza de pagamentos de fatura em lançamentos já salvos
                const prevDoc = existingByPluggyId.get(tx.pluggyTxId);
                if (prevDoc && prevDoc.id) {
                    const patch = {};
                    const cleanHora = normalizeTimeHHMM(tx.hora);
                    if (!prevDoc.hora && cleanHora) patch.hora = cleanHora;
                    const prevMeta = (prevDoc.meta && typeof prevDoc.meta === 'object') ? { ...prevDoc.meta } : {};
                    let metaChanged = false;
                    if (!prevMeta.accountId && tx.accountId) { prevMeta.accountId = tx.accountId; metaChanged = true; }
                    if (!prevMeta.accountType && tx.accountType) { prevMeta.accountType = tx.accountType; metaChanged = true; }
                    if (tx.billId && prevMeta.billId !== tx.billId) { prevMeta.billId = tx.billId; metaChanged = true; }
                    if (metaChanged) patch.meta = prevMeta;
                    const userEdited = !!getTxMeta(prevDoc, 'userEditedIgnore', false);
                    if (tx.isBillPayment && !prevDoc.ignorarNosTotais && !userEdited) {
                        patch.ignorarNosTotais = true;
                        patch.categoria = 'Transferência Interna';
                    }
                    if (Object.keys(patch).length > 0) {
                        upsertDoc('transactions', { id: prevDoc.id, ...patch }).catch(() => {});
                    }
                }
                skipped++;
                continue;
            }
            const key = `${tx.data}|${normalizeStr(safeDesc)}|${Number(tx.valor).toFixed(2)}|${tipo}`;
            if (manualKeyCounts[key] > 0) {
                manualKeyCounts[key]--;
                skipped++;
                continue;
            }
            if (tx.pluggyTxId) existingPluggyIds.add(tx.pluggyTxId);

            const catInfo = autoCategorize(safeDesc, tipo);
            const finalStatus = isFutureDateIso(tx.data) ? 'Pendente' : (tx.status || 'Confirmado');
            const txBankName = String(resolveBankName(tx.institution || data.institution, tx.accountName || '')).slice(0, 78);
            const isAutoIgnored = !!tx.ignorarNosTotais;
            const finalCategory = isAutoIgnored
                ? 'Transferência Interna'
                : (tx.suggestedCategory || (tx.accountType === 'CREDIT' && catInfo.cat === 'Outros' ? 'Cartão' : catInfo.cat));
            try {
                await upsertDoc('transactions', {
                    tipo,
                    classificacao: tipo === 'receita' ? (catInfo.cls || 'Ativa') : '',
                    descricao: safeDesc,
                    valor: Number(tx.valor),
                    data: tx.data,
                    hora: normalizeTimeHHMM(tx.hora),
                    categoria: finalCategory,
                    conta: txBankName,
                    metodo: tx.metodo || 'Open Finance',
                    recorrencia: 'Única',
                    status: finalStatus,
                    ignorarNosTotais: isAutoIgnored,
                    source: 'Pluggy Open Finance',
                    pluggyTxId: tx.pluggyTxId || '',
                    meta: {
                        accountId: tx.accountId || '',
                        accountType: tx.accountType || '',
                        billId: tx.billId || ''
                    }
                });
                imported++;
            } catch (saveErr) {
                failedSaves++;
                if (!firstSaveErr) firstSaveErr = saveErr.message || String(saveErr);
            }
        }

        if (data.refreshStatus === 'triggered' || data.refreshStatus === 'cooldown') {
            recordPluggyRefreshTime(itemId);
        }

        // 3. Log detalhado de diagnóstico no console da API
        const updatedTime = data.lastUpdatedAt ? new Date(data.lastUpdatedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
        const nextAutoStr = data.nextAutoSyncAt
            ? ` · Próx. auto-sync: ${new Date(data.nextAutoSyncAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
            : '';
        const execTag = data.executionStatus ? ` / ${data.executionStatus}` : '';
        appendApiLog(
            `[${data.institution}] Pluggy status: ${data.status}${execTag} · Refresh: ${data.refreshStatus} · Coleta no banco: ${updatedTime}${nextAutoStr}`,
            needsReconnect ? 'warn' : 'info'
        );
        if (data.itemError) {
            appendApiLog(`Aviso do conector Pluggy: ${data.itemError}`, 'warn');
        }
        if (data.refreshMessage) {
            appendApiLog(`Refresh Pluggy: ${data.refreshMessage}`, 'warn');
        }
        if (Array.isArray(data.diagnostics)) {
            data.diagnostics.forEach(d => {
                const newestStr = d.newestDate ? formatDate(d.newestDate) : 'nenhum';
                const balLabel = d.type === 'CREDIT' ? 'Fatura' : 'Saldo';
                const balStr = typeof d.balance === 'number' ? ` · ${balLabel}: ${formatMoney(d.balance)}` : '';
                const billInfo = (d.type === 'CREDIT' && d.billSource) ? ` (${d.billSource}${d.billsCount ? `, ${d.billsCount} fatura(s)` : ''})` : '';
                const usedStr = (d.type === 'CREDIT' && d.totalUsedCredit && Math.abs(d.totalUsedCredit - d.balance) >= 0.5) ? ` · Limite usado: ${formatMoney(d.totalUsedCredit)}` : '';
                const autoInvStr = d.automaticallyInvestedBalance > 0 ? ` · Aplic. auto: ${formatMoney(d.automaticallyInvestedBalance)}` : '';
                const pageStr = d.pagesFetched ? ` (${d.pagesFetched} pág.${d.createdAtAdded ? `, +${d.createdAtAdded} rec.` : ''}${d.truncated ? ', truncado' : ''})` : '';
                const errPart = d.error ? ` · ERRO: ${d.error}` : '';
                appendApiLog(
                    `↳ ${d.institution} (${d.name}): ${d.endpoint.toUpperCase()} HTTP ${d.httpStatus}${pageStr}${balStr}${billInfo}${usedStr}${autoInvStr} · ${d.txCount} lançamento(s) · Mais recente: ${newestStr}${errPart}`,
                    d.error ? 'err' : 'info'
                );
            });
        }
        if (failedSaves > 0) {
            appendApiLog(`⚠ ${failedSaves} lançamento(s) falharam ao salvar no Firebase: ${firstSaveErr}`, 'err');
        }

        const newestLabel = data.newestTxDate ? formatDate(data.newestTxDate) : '';
        const refreshNote = data.refreshStatus === 'cooldown'
            ? ' (Pluggy permite 1 coleta manual/hora — use o ícone de tomada 🔌 para forçar via widget)'
            : data.updating
                ? ` (Banco ainda processando — nova checagem em 10s [${retryCount + 1}/4]...)`
                : '';
        const msg = `${data.institution}: ${accounts.length} conta(s), ${txs.length} no extrato Pluggy → ${imported} novo(s)${skipped ? `, ${skipped} já salvo(s)` : ''}${newestLabel ? ` · Mais recente: ${newestLabel}` : ''}${refreshNote}`;
        appendApiLog(msg, failedSaves > 0 ? 'warn' : 'ok');

        const todayIso = getTodayIsoDate();
        if (imported === 0 && !data.updating && data.newestTxDate && data.newestTxDate < todayIso) {
            appendApiLog(
                `Nota: o lançamento mais recente devolvido pela API do banco via Pluggy é de ${newestLabel}. Clique no ícone de tomada (🔌) no card do banco para reautorizar/forçar atualização direta no Pluggy Connect.`,
                'warn'
            );
        }

        invalidateAndRefreshCurrent();
        if (!silent) {
            if (needsReconnect) {
                showToast(`${data.institution} precisa ser reautorizado no Pluggy (status: ${data.status}). Clique no ícone de tomada 🔌 no card do banco!`, 'warning');
            } else {
                showToast(msg, imported > 0 ? 'success' : 'info');
            }
        }

        // Se o banco ainda estava atualizando (UPDATING), re-checa automaticamente até 4 vezes (total ~45s)
        if (data.updating && retryCount < 4) {
            setTimeout(() => syncPluggyItem(itemId, false, false, retryCount + 1), 10000);
        }
        return { imported, skipped, accounts: accounts.length, institution: data.institution, ok: true, needsReconnect, refreshStatus: data.refreshStatus };
    } catch (err) {
        appendApiLog(`Erro ao sincronizar Pluggy (${itemId}): ${err.message}`, 'err');
        if (!silent) showToast('Erro na sincronização Pluggy: ' + err.message, 'error');
        return { imported: 0, skipped: 0, accounts: 0, ok: false, error: err.message };
    }
}

function getPluggyRefreshStorageKey(itemId) {
    return `aureon_pluggy_refresh_${getUserStorageScope()}_${itemId}`;
}

function recordPluggyRefreshTime(itemId, ts = Date.now()) {
    try { localStorage.setItem(getPluggyRefreshStorageKey(itemId), String(ts)); } catch (e) {}
    updatePluggyAutoSyncUI();
}

function getPluggyLastRefreshMs(itemId) {
    try { return parseInt(localStorage.getItem(getPluggyRefreshStorageKey(itemId)) || '0', 10) || 0; } catch (e) { return 0; }
}

function togglePluggyAutoSyncPref(enabled) {
    userPrefs.pluggyAutoSyncHourly = !!enabled;
    persistPrefs();
    updatePluggyAutoSyncUI();
    showToast(
        enabled
            ? 'Auto-Sync Pluggy de 1 em 1 hora ativado! O Aureon coletará novos PIX automaticamente enquanto estiver aberto.'
            : 'Auto-Sync automático desativado. Você ainda pode sincronizar manualmente quando quiser.',
        'info'
    );
}

async function updatePluggyAutoSyncUI() {
    const chk = document.getElementById('togglePluggyAutoSync');
    const lbl = document.getElementById('pluggyAutoSyncNextLabel');
    if (chk) chk.checked = userPrefs.pluggyAutoSyncHourly !== false;
    if (!lbl) return;

    if (userPrefs.pluggyAutoSyncHourly === false) {
        lbl.textContent = 'Pausado (sincronização manual)';
        return;
    }
    const banks = await loadBanks().catch(() => []);
    const pluggyItems = [...new Set(banks.map(b => b.pluggyItemId || (b.metodo?.includes('Pluggy') && /^[0-9a-f-]{32,}$/i.test(b.apiKey || '') ? b.apiKey : '')).filter(Boolean))];
    if (!pluggyItems.length) {
        lbl.textContent = 'Conecte um banco via Pluggy';
        return;
    }
    const nowMs = Date.now();
    let minRemainingMin = 60;
    pluggyItems.forEach(id => {
        const lastRefresh = getPluggyLastRefreshMs(id);
        const elapsedMin = lastRefresh ? Math.floor((nowMs - lastRefresh) / 60000) : 60;
        const rem = Math.max(0, 60 - elapsedMin);
        if (rem < minRemainingMin) minRemainingMin = rem;
    });
    lbl.textContent = minRemainingMin <= 1
        ? 'Pronto para próxima coleta automática (1h)'
        : `Próxima coleta automática no banco em ~${minRemainingMin} min`;
}

let pluggyAutoSyncTimer = null;
let pluggyAutoSyncBound = false;

function startPluggyAutoSyncLoop() {
    if (pluggyAutoSyncTimer) clearInterval(pluggyAutoSyncTimer);
    // Verifica a cada 5 minutos se completou 1 hora (limite oficial da Pluggy) para puxar novos PIX automaticamente
    pluggyAutoSyncTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && currentUser && !isSessionLocked) {
            autoSyncConnectedPluggyBanks();
        }
    }, 5 * 60 * 1000);

    if (!pluggyAutoSyncBound) {
        pluggyAutoSyncBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && currentUser && !isSessionLocked) {
                autoSyncConnectedPluggyBanks();
            }
        });
    }
}

async function autoSyncConnectedPluggyBanks() {
    if (shouldUseLocalOnly() || userPrefs.pluggyAutoSyncHourly === false) {
        updatePluggyAutoSyncUI();
        return;
    }
    const proxyBase = getPluggyProxyBaseUrl();
    if (!proxyBase) return;
    const banks = await loadBanks();
    const seenItems = new Set();
    const nowMs = Date.now();
    for (const b of banks) {
        const itemId = b.pluggyItemId || (b.metodo?.includes('Pluggy') && /^[0-9a-f-]{32,}$/i.test(b.apiKey || '') ? b.apiKey : '');
        if (!itemId || b.autoSync === false || seenItems.has(itemId)) continue;
        seenItems.add(itemId);

        const lastRefreshMs = getPluggyLastRefreshMs(itemId);
        const lastReadMs = b.lastSync ? new Date(b.lastSync).getTime() : 0;
        const shouldForceBankRefresh = (nowMs - lastRefreshMs) >= 60 * 60 * 1000; // 1 em 1 hora (máximo Pluggy)
        const shouldLightRead = (nowMs - lastReadMs) >= 15 * 60 * 1000;

        if (shouldForceBankRefresh) {
            recordPluggyRefreshTime(itemId, nowMs);
            await syncPluggyItem(itemId, true, true, 0);
        } else if (shouldLightRead) {
            await syncPluggyItem(itemId, true, false, 0);
        }
    }
    updatePluggyAutoSyncUI();
    startPluggyAutoSyncLoop();
}

async function testApiHandshake() {
    const provider = document.getElementById('apiProviderSelect').value;
    const baseUrl = document.getElementById('apiBaseUrl').value.trim();
    const statusEl = document.getElementById('kpiGatewayStatus');
    const trendEl = document.getElementById('kpiGatewayTrend');

    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
        appendApiLog('URL inválida. Informe uma URL iniciando com https://', 'err');
        showToast('Informe um Endpoint Base URL válido (https://...).', 'warning');
        return;
    }

    const proxyBase = getPluggyProxyBaseUrl();
    const isPluggyProxy = (provider === 'custom_proxy' || provider === 'pluggy') && proxyBase && !baseUrl.includes('api.pluggy.ai');
    const testUrl = isPluggyProxy ? `${proxyBase}/api/pluggy-connect` : baseUrl;

    appendApiLog(`Testando conexão HTTP real em ${testUrl}...`, 'info');
    if (statusEl) statusEl.textContent = 'Conectando...';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
        const res = isPluggyProxy
            ? await fetchAureonApi(testUrl, { method: 'GET', signal: ctrl.signal })
            : await fetch(testUrl, { method: 'GET', signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
            appendApiLog(`HTTP ${res.status} OK — Endpoint respondeu com sucesso! Pronto para conectar via Pluggy.`, 'ok');
            if (statusEl) statusEl.textContent = 'Conectado';
            if (trendEl) trendEl.textContent = `Ativo (${provider.toUpperCase()})`;
            showToast(`Conexão real estabelecida (HTTP ${res.status})!`, 'success');
        } else {
            appendApiLog(`HTTP ${res.status} (${res.statusText}) — O servidor respondeu, mas recusou a autenticação/rota.`, 'warn');
            if (statusEl) statusEl.textContent = `HTTP ${res.status}`;
            if (trendEl) trendEl.textContent = 'Verifique variáveis PLUGGY no backend';
            showToast(`Endpoint retornou HTTP ${res.status}. Veja o console de log.`, 'warning');
        }
    } catch (err) {
        clearTimeout(timer);
        appendApiLog(`Falha na requisição direta: ${err.message}`, 'err');
        appendApiLog('Motivo comum: APIs bancárias bloqueiam chamadas diretas do navegador (CORS/mTLS). Publique a pasta backend-pluggy/ na Vercel (veja a aba Tutorial).', 'warn');
        if (statusEl) statusEl.textContent = 'Requer Proxy';
        if (trendEl) trendEl.textContent = 'Veja o guia na aba Tutorial';
        showToast('Bloqueado por CORS/rede. Veja o passo a passo do Proxy na aba Tutorial.', 'warning');
    }
}

async function syncBankAccount(bankId) {
    const banks = await loadBanks();
    const bank = banks.find(b => b.id === bankId);
    if (!bank) return;

    const itemId = bank.pluggyItemId || (/^[0-9a-f-]{32,}$/i.test(bank.apiKey || '') ? bank.apiKey : '');
    if (itemId && getPluggyProxyBaseUrl()) {
        await syncPluggyItem(itemId, false, true);
        return;
    }

    appendApiLog(`Verificando conta: ${bank.instituicao} (${bank.agenciaConta || bank.id})...`, 'info');
    bank.lastSync = new Date().toISOString();
    bank.status = 'Conectada';

    await upsertDoc('banks', bank);
    appendApiLog(`[${bank.instituicao}] Conta verificada (saldo: ${formatMoney(bank.saldo)}). Para puxar extratos/faturas automaticamente, conecte via botão "Conectar via Pluggy" ou importe o CSV/OFX.`, 'ok');
    invalidateAndRefreshCurrent();
    showToast(`${bank.instituicao} verificada! Para sincronização automática de extratos/faturas, use "Conectar via Pluggy".`, 'info');
}

async function syncAllBanks() {
    const banks = await loadBanks();
    if (!banks.length) {
        showToast('Conecte pelo menos uma instituição bancária primeiro.', 'warning');
        return;
    }
    const proxyBase = getPluggyProxyBaseUrl();
    const pluggyItems = [...new Set(banks.map(b => b.pluggyItemId || (/^[0-9a-f-]{32,}$/i.test(b.apiKey || '') ? b.apiKey : '')).filter(Boolean))];
    if (proxyBase && pluggyItems.length) {
        appendApiLog(`Iniciando sincronização de ${pluggyItems.length} instituição(ões) conectada(s) na Pluggy...`, 'info');
        showToast(`Sincronizando ${pluggyItems.length} banco(s) na Pluggy...`, 'info');
        let totalImported = 0;
        let okCount = 0;
        const failedList = [];
        const reconnectList = [];
        for (let i = 0; i < pluggyItems.length; i++) {
            const itemId = pluggyItems[i];
            const bankSample = banks.find(b => b.pluggyItemId === itemId || b.apiKey === itemId);
            const label = bankSample ? resolveBankName(bankSample.instituicao, bankSample.agenciaConta) : itemId.slice(0, 8);
            appendApiLog(`[${i + 1}/${pluggyItems.length}] Sincronizando ${label}...`, 'info');
            const res = await syncPluggyItem(itemId, true, true);
            totalImported += res.imported || 0;
            if (res.ok) {
                okCount++;
                if (res.needsReconnect) reconnectList.push(res.institution || label);
            } else {
                failedList.push(label);
            }
        }
        const summaryParts = [`${okCount}/${pluggyItems.length} banco(s) sincronizado(s)`, `${totalImported} novo(s) lançamento(s)`];
        if (reconnectList.length) summaryParts.push(`reautorizar: ${reconnectList.join(', ')}`);
        if (failedList.length) summaryParts.push(`falha: ${failedList.join(', ')}`);
        appendApiLog(`Resumo Sincronizar Todas: ${summaryParts.join(' · ')}`, failedList.length ? 'warn' : 'ok');
        showToast(summaryParts.join(' · '), failedList.length || reconnectList.length ? 'warning' : 'success');
        return;
    }

    appendApiLog(`Verificando ${banks.length} instituições cadastradas...`, 'info');
    for (const b of banks) {
        b.lastSync = new Date().toISOString();
        b.status = 'Conectada';
        await upsertDoc('banks', b);
        appendApiLog(`OK [${b.instituicao}] — Saldo registrado: ${formatMoney(b.saldo)}`, 'ok');
    }
    invalidateAndRefreshCurrent();
    showToast(`${banks.length} contas bancárias verificadas!`, 'success');
}

/* ---------- OFX / CSV STATEMENT PARSER (REVISADO PARA BANCOS BR) ---------- */
const STATEMENT_CATEGORIES = [
    'Salário', 'Pró-labore / PJ', 'Freelance / Consultoria', 'Dividendos / JCP',
    'Aluguéis / FIIs', 'Rendimentos Renda Fixa', 'Moradia', 'Alimentação',
    'Transporte', 'Lazer', 'Saúde', 'Educação', 'Utilidades', 'Cartão', 'Impostos', 'Transferência Interna', 'Outros'
];

let dropzoneBound = false;
function initStatementDropzone() {
    if (dropzoneBound) return;
    dropzoneBound = true;
    const dz = document.getElementById('statementDropzone');
    const input = document.getElementById('statementFileInput');
    if (!dz || !input) return;

    input.addEventListener('change', e => {
        if (e.target.files && e.target.files[0]) {
            readStatementFile(e.target.files[0]);
            e.target.value = '';
        }
    });

    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', e => {
        e.preventDefault();
        dz.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) readStatementFile(e.dataTransfer.files[0]);
    });
}

function readStatementFile(file) {
    const readerUtf8 = new FileReader();
    readerUtf8.onload = ev => {
        const textUtf8 = ev.target.result || '';
        // Se detectar acentos corrompidos (arquivos ISO-8859-1 de Itaú/Bradesco/Inter/BB), relê em ISO-8859-1
        if (textUtf8.includes('\uFFFD')) {
            const readerLatin = new FileReader();
            readerLatin.onload = ev2 => processStatementFileContent(ev2.target.result || '', file.name);
            readerLatin.readAsText(file, 'ISO-8859-1');
        } else {
            processStatementFileContent(textUtf8, file.name);
        }
    };
    readerUtf8.readAsText(file, 'UTF-8');
}

function processStatementFileContent(text, filename) {
    const result = parseStatementText(text);
    const invertChk = document.getElementById('statementInvertSign');
    if (invertChk) invertChk.checked = !!result.detectedCardBill;
    displayParsedStatement(result.rows, filename, result.detectedFormat);
}

function downloadTemplateCSV() {
    const today = new Date();
    const fmt = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const rows = [
        ['Data', 'Descricao', 'Valor'],
        [fmt(new Date(today.getFullYear(), today.getMonth(), 5)), 'Salario Mensal', '5500,00'],
        [fmt(new Date(today.getFullYear(), today.getMonth(), 6)), 'Aluguel Apartamento', '-1800,00'],
        [fmt(new Date(today.getFullYear(), today.getMonth(), 10)), 'Supermercado', '-485,90'],
        [fmt(new Date(today.getFullYear(), today.getMonth(), 15)), 'Dividendos FII MXRF11', '142,50'],
        [fmt(new Date(today.getFullYear(), today.getMonth(), 18)), 'Uber e Transporte', '-74,30']
    ];
    downloadCSV('modelo_extrato_aureon.csv', rows);
    showToast('Planilha modelo CSV baixada! Abra no Excel ou importe direto para testar.', 'success');
}

function loadSampleStatement() {
    const todayIso = new Date().toISOString().split('T')[0];
    const sampleCsv = [
        'Data;Descricao;Valor',
        `${todayIso};PIX Recebido Consultoria SaaS;3200,00`,
        `${todayIso};Dividendos FII XPML11;185,50`,
        `${todayIso};Supermercado Carrefour;-412,80`,
        `${todayIso};Uber Viagem;-64,90`,
        `${todayIso};Energia Eletrica Enel;-249,00`
    ].join('\n');
    processStatementFileContent(sampleCsv, 'extrato_exemplo_aureon.csv');
}

function normalizeStr(s) {
    return String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function isLikelyDebitDescription(desc) {
    const d = normalizeStr(desc);
    if (!d) return false;
    // Se tiver indicação explícita de entrada/estorno/reembolso, não força débito
    if (
        d.includes('estorno') || d.includes('reembolso') || d.includes('devolucao') ||
        d.includes('pix recebido') || d.includes('transf recebida') || d.includes('transferencia recebida') ||
        d.includes('ted recebida') || d.includes('credito em conta') || d.includes('deposito') ||
        d.includes('resgate') || d.includes('salario') || d.includes('dividendo') || d.includes('rendimento')
    ) {
        return false;
    }
    return (
        d.includes('debito') || d.includes('deb aut') || d.includes('visa electron') ||
        d.includes('elo debito') || d.includes('maestro') || d.includes('compra no debito') ||
        d.includes('compra cartao') || d.includes('compra ') || d.startsWith('compra') ||
        d.includes('pagamento') || d.includes('pagto') || d.includes('pgto') ||
        d.includes('boleto') || d.includes('pix enviado') || d.includes('transf enviada') ||
        d.includes('transferencia enviada') || d.includes('ted enviada') || d.includes('doc enviado') ||
        d.includes('saque') || d.includes('tarifa') || d.includes('anuidade') ||
        d.includes('fatura') || d.includes('iof') || d.includes('encargo')
    );
}

function getLearnedCategoryRules() {
    try {
        return JSON.parse(localStorage.getItem('aureon_cat_rules_' + getUserStorageScope()) || '[]');
    } catch (e) {
        return [];
    }
}

function extractRulePattern(desc) {
    let n = normalizeStr(desc || '');
    // Remove prefixos genéricos de PIX/débito e sufixos de parcela (2/6) para focar no estabelecimento
    n = n.replace(/\(\d{1,2}\/\d{1,2}\)/g, '')
         .replace(/\b(pix enviado|pix recebido|compra no debito|debito visa electron|compra cartao|pagamento|pgto|transf enviada|transf recebida)\b/g, '')
         .replace(/[^a-z0-9 ]+/g, ' ')
         .replace(/\s+/g, ' ')
         .trim();
    const tokens = n.split(' ').filter(w => w.length >= 3 && !/^\d+$/.test(w));
    return tokens.slice(0, 3).join(' ') || normalizeStr(desc || '').slice(0, 24);
}

function saveLearnedCategoryRule(desc, categoria, tipo) {
    const pattern = extractRulePattern(desc);
    if (!pattern || pattern.length < 3 || !categoria || categoria === 'Transferência Interna') return '';
    const rules = getLearnedCategoryRules().filter(r => !(r.pattern === pattern && r.tipo === tipo));
    rules.unshift({ pattern, categoria, tipo });
    try {
        localStorage.setItem('aureon_cat_rules_' + getUserStorageScope(), JSON.stringify(rules.slice(0, 120)));
    } catch (e) {}
    return pattern;
}

async function applyLearnedRuleRetroactively(pattern, categoria, tipo) {
    if (!pattern) return 0;
    const raw = await fetchCollection('transactions');
    let updated = 0;
    for (const t of raw) {
        if (t.tipo !== tipo || isInternalTransfer(t) || t.categoria === categoria) continue;
        if (normalizeStr(t.descricao).includes(pattern)) {
            await upsertDoc('transactions', { id: t.id, categoria }).catch(() => {});
            updated++;
        }
    }
    return updated;
}

function autoCategorize(desc, tipo) {
    const d = normalizeStr(desc);
    // 1. Verifica regras aprendidas pelo usuário primeiro!
    const learned = getLearnedCategoryRules();
    for (const rule of learned) {
        if (rule.tipo === tipo && rule.pattern && d.includes(rule.pattern)) {
            const cls = ['Dividendos / JCP', 'Rendimentos Renda Fixa', 'Aluguéis / FIIs'].includes(rule.categoria) ? 'Passiva' : 'Ativa';
            return { cat: rule.categoria, cls };
        }
    }
    if (tipo === 'receita') {
        if (d.includes('dividendo') || d.includes('fii') || d.includes('jcp') || d.includes('provento')) return { cat: 'Dividendos / JCP', cls: 'Passiva' };
        if (d.includes('rendimento') || d.includes('cdb') || d.includes('selic') || d.includes('juros') || d.includes('cashback') || d.includes('tesouro')) return { cat: 'Rendimentos Renda Fixa', cls: 'Passiva' };
        if (d.includes('alug')) return { cat: 'Aluguéis / FIIs', cls: 'Passiva' };
        if (d.includes('salario') || d.includes('folha') || d.includes('holerite') || d.includes('remuneracao') || d.includes('13o') || d.includes('ferias') || d.includes('adiantamento')) return { cat: 'Salário', cls: 'Ativa' };
        if (d.includes('consultoria') || d.includes('pj') || d.includes('saas') || d.includes('pro-labore') || d.includes('prolabore')) return { cat: 'Pró-labore / PJ', cls: 'Ativa' };
        if (d.includes('freela') || d.includes('servico') || d.includes('pix recebido')) return { cat: 'Freelance / Consultoria', cls: 'Ativa' };
        return { cat: 'Outros', cls: 'Ativa' };
    }
    if (d.includes('uber') || d.includes('99') || d.includes('posto') || d.includes('shell') || d.includes('ipiranga') || d.includes('gasolina') || d.includes('combustivel') || d.includes('estacionamento') || d.includes('pedagio') || d.includes('metro') || d.includes('onibus')) return { cat: 'Transporte' };
    if (d.includes('mercado') || d.includes('ifood') || d.includes('rappi') || d.includes('restaurante') || d.includes('carrefour') || d.includes('assai') || d.includes('atacadao') || d.includes('padaria') || d.includes('acougue') || d.includes('hortifruti') || d.includes('lanche') || d.includes('cafe') || d.includes('pao de acucar')) return { cat: 'Alimentação' };
    if (d.includes('aluguel') || d.includes('condom') || d.includes('iptu') || d.includes('imobiliaria') || d.includes('moradia')) return { cat: 'Moradia' };
    if (d.includes('luz') || d.includes('energia') || d.includes('enel') || d.includes('cpfl') || d.includes('agua') || d.includes('sabesp') || d.includes('gas') || d.includes('internet') || d.includes('vivo') || d.includes('claro') || d.includes('tim') || d.includes('aws')) return { cat: 'Utilidades' };
    if (d.includes('darf') || d.includes('das ') || d.includes('imposto') || d.includes('receita federal') || d.includes('ipva') || d.includes('tributo') || d.includes('iof')) return { cat: 'Impostos' };
    if (d.includes('farmacia') || d.includes('drogaria') || d.includes('droga') || d.includes('saude') || d.includes('medico') || d.includes('hospital') || d.includes('unimed') || d.includes('exame') || d.includes('dentista') || d.includes('academia')) return { cat: 'Saúde' };
    if (d.includes('escola') || d.includes('faculdade') || d.includes('curso') || d.includes('udemy') || d.includes('alura') || d.includes('livro')) return { cat: 'Educação' };
    if (d.includes('netflix') || d.includes('spotify') || d.includes('cinema') || d.includes('ingresso') || d.includes('bar ') || d.includes('viagem') || d.includes('hotel') || d.includes('airbnb') || d.includes('steam') || d.includes('prime')) return { cat: 'Lazer' };
    if (d.includes('fatura') || d.includes('cartao') || d.includes('visa electron') || d.includes('maestro') || d.includes('elo debito') || d.includes('debito')) return { cat: 'Cartão' };
    return { cat: 'Outros' };
}

function splitCsvLine(line, sep) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                cur += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === sep && !inQuotes) {
            out.push(cur.trim());
            cur = '';
        } else {
            cur += ch;
        }
    }
    out.push(cur.trim());
    return out;
}

function parseFlexibleDate(raw) {
    const s = String(raw || '').trim().split(' ')[0];
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(s)) return s.replace(/\//g, '-');
    let m = s.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{4})$/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    m = s.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{2})$/);
    if (m) return `20${m[3]}-${m[2]}-${m[1]}`;
    if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    return null;
}

function parseFlexibleAmount(raw) {
    let s = String(raw || '').trim();
    if (!s) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/[dD]$/.test(s) && /\d/.test(s)) { neg = true; s = s.slice(0, -1); }
    if (/[cC]$/.test(s) && /\d/.test(s)) { s = s.slice(0, -1); }
    if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
    s = s.replace(/[R$\s\u00A0]/g, '');
    if (s.startsWith('-')) { neg = true; s = s.slice(1); }
    else if (s.startsWith('+')) { s = s.slice(1); }

    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
        if (lastComma > lastDot) {
            s = s.replace(/\./g, '').replace(',', '.'); // BR: 1.234,56
        } else {
            s = s.replace(/,/g, ''); // US: 1,234.56
        }
    } else if (lastComma > -1) {
        const decLen = s.length - lastComma - 1;
        s = decLen === 3 ? s.replace(/,/g, '') : s.replace(',', '.');
    }
    const val = parseFloat(s);
    if (isNaN(val)) return NaN;
    return neg ? -Math.abs(val) : val;
}

function decodeXmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

function parseStatementText(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const rows = [];

    // 1. Formato OFX / QFX (padrão bancário universal)
    if (/<STMTTRN>/i.test(text)) {
        const blocks = text.split(/<STMTTRN>/i).slice(1);
        blocks.forEach(blk => {
            const amtMatch = blk.match(/<TRNAMT>\s*([^\r\n<]+)/i);
            const dtMatch = blk.match(/<DTPOSTED>\s*(\d{8})(\d{4})?/i);
            const typeMatch = blk.match(/<TRNTYPE>\s*([^\r\n<]+)/i);
            const memoMatch = blk.match(/<MEMO>\s*([^\r\n<]+)/i) || blk.match(/<NAME>\s*([^\r\n<]+)/i);
            if (!amtMatch) return;
            let rawAmt = parseFlexibleAmount(amtMatch[1]);
            if (isNaN(rawAmt) || rawAmt === 0) return;
            const trnType = (typeMatch ? typeMatch[1] : '').trim().toUpperCase();
            if (rawAmt > 0 && (trnType === 'DEBIT' || trnType === 'PAYMENT' || trnType === 'FEE')) {
                rawAmt = -rawAmt;
            }
            const isoDate = (dtMatch && parseFlexibleDate(dtMatch[1])) || new Date().toISOString().split('T')[0];
            const rawOfxTime = dtMatch && dtMatch[2] ? `${dtMatch[2].slice(0, 2)}:${dtMatch[2].slice(2, 4)}` : '';
            const ofxTime = rawOfxTime && rawOfxTime !== '00:00' ? normalizeTimeHHMM(rawOfxTime) : '';
            const desc = decodeXmlEntities((memoMatch ? memoMatch[1] : 'Lançamento OFX').trim());
            let tipo = rawAmt >= 0 ? 'receita' : 'despesa';
            if (tipo === 'receita' && isLikelyDebitDescription(desc)) tipo = 'despesa';
            const catInfo = autoCategorize(desc, tipo);
            rows.push({
                data: isoDate,
                hora: ofxTime,
                descricao: desc,
                valor: Math.abs(rawAmt),
                tipo,
                categoria: catInfo.cat,
                classificacao: catInfo.cls || 'Ativa'
            });
        });
        return { rows, detectedFormat: 'OFX Bancário', detectedCardBill: false };
    }

    // 2. Formato CSV (Nubank Conta, Nubank Fatura, Inter, Itaú, Bradesco, Santander, BB, Planilhas)
    const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!rawLines.length) return { rows: [], detectedFormat: 'CSV', detectedCardBill: false };

    // Detecta separador predominante entre as linhas com dados
    const sampleForSep = rawLines.slice(0, 15).join('\n');
    const semiCount = (sampleForSep.match(/;/g) || []).length;
    const commaCount = (sampleForSep.match(/,/g) || []).length;
    const tabCount = (sampleForSep.match(/\t/g) || []).length;
    const sep = tabCount > semiCount && tabCount > commaCount ? '\t' : (semiCount >= commaCount ? ';' : ',');

    // Procura linha de cabeçalho (pula metadados iniciais como no Banco Inter)
    let headerIdx = -1;
    let colDate = -1, colDesc = -1, colHist = -1, colVal = -1, colCredit = -1, colDebit = -1, colType = -1;
    let detectedFormat = 'CSV Padrão';
    let detectedCardBill = false;

    for (let i = 0; i < Math.min(rawLines.length, 15); i++) {
        const cols = splitCsvLine(rawLines[i], sep).map(normalizeStr);
        if (cols.length < 3) continue;
        const hasDateCol = cols.findIndex(c => c === 'data' || c === 'date' || c.startsWith('data ') || c.includes('dt'));
        const hasValCol = cols.findIndex(c => c.includes('valor') || c === 'amount' || c === 'value' || c === 'quantia' || c === 'vlr');
        const hasCreditCol = cols.findIndex(c => c.includes('credito') || c.includes('entrada'));
        const hasDebitCol = cols.findIndex(c => c.includes('debito') || c.includes('saida'));

        if (hasDateCol !== -1 && (hasValCol !== -1 || hasCreditCol !== -1 || hasDebitCol !== -1)) {
            headerIdx = i;
            colDate = hasDateCol;
            colVal = hasValCol;
            colCredit = hasCreditCol;
            colDebit = hasDebitCol;
            colDesc = cols.findIndex(c => c.includes('descri') || c === 'title' || c === 'titulo' || c.includes('estabelecimento') || c.includes('memo') || c === 'lancamento');
            colHist = cols.findIndex((c, idx) => idx !== colDesc && (c.includes('historic') || c === 'categoria' || c === 'category'));
            colType = cols.findIndex(c => c === 'tipo' || c === 'type' || c === 'd/c' || c === 'natureza');

            // Detecta layouts específicos populares no Brasil
            if (cols.includes('date') && cols.includes('title') && cols.includes('amount')) {
                detectedFormat = 'Fatura Nubank CSV';
                detectedCardBill = true;
            } else if (cols.includes('data') && cols.includes('valor') && cols.includes('identificador')) {
                detectedFormat = 'Nubank Conta CSV';
            } else if (colHist !== -1 && colDesc !== -1) {
                detectedFormat = 'Banco Inter / Extrato Completo CSV';
            }
            break;
        }
    }

    const startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;

    for (let i = startIdx; i < rawLines.length; i++) {
        const cols = splitCsvLine(rawLines[i], sep);
        if (cols.length < 3) continue;

        let isoDate = null;
        let csvTime = '';
        let desc = '';
        let rawAmt = NaN;

        if (headerIdx >= 0) {
            isoDate = parseFlexibleDate(cols[colDate]);
            if (!isoDate) continue;
            csvTime = normalizeTimeHHMM(cols[colDate]);

            if (colVal !== -1) {
                rawAmt = parseFlexibleAmount(cols[colVal]);
            } else {
                const cr = colCredit !== -1 ? parseFlexibleAmount(cols[colCredit]) : NaN;
                const db = colDebit !== -1 ? parseFlexibleAmount(cols[colDebit]) : NaN;
                if (!isNaN(cr) && cr !== 0) rawAmt = Math.abs(cr);
                else if (!isNaN(db) && db !== 0) rawAmt = -Math.abs(db);
            }

            if (colType !== -1 && !isNaN(rawAmt)) {
                const tp = normalizeStr(cols[colType]);
                if (tp === 'd' || tp.includes('deb') || tp.includes('desp') || tp.includes('said')) rawAmt = -Math.abs(rawAmt);
                if (tp === 'c' || tp.includes('cred') || tp.includes('rec') || tp.includes('entr')) rawAmt = Math.abs(rawAmt);
            }

            const p1 = colHist !== -1 ? (cols[colHist] || '').trim() : '';
            const p2 = colDesc !== -1 ? (cols[colDesc] || '').trim() : '';
            desc = (p1 && p2 && p1.toLowerCase() !== p2.toLowerCase()) ? `${p1} — ${p2}` : (p2 || p1 || 'Lançamento CSV');
        } else {
            // Heurística sem cabeçalho: encontra automaticamente qual coluna é Data e qual é Valor
            let dIdx = cols.findIndex(c => !!parseFlexibleDate(c));
            if (dIdx === -1) continue;
            isoDate = parseFlexibleDate(cols[dIdx]);
            csvTime = normalizeTimeHHMM(cols[dIdx]);
            let vIdx = -1;
            for (let c = cols.length - 1; c >= 0; c--) {
                if (c === dIdx) continue;
                const parsed = parseFlexibleAmount(cols[c]);
                if (!isNaN(parsed) && /[\d]/.test(cols[c]) && !/^[a-f0-9-]{20,}$/i.test(cols[c])) {
                    vIdx = c;
                    rawAmt = parsed;
                    break;
                }
            }
            if (vIdx === -1) continue;
            const descCol = cols.find((c, idx) => idx !== dIdx && idx !== vIdx && c.length > 1);
            desc = descCol || 'Lançamento CSV';
        }

        if (isNaN(rawAmt) || rawAmt === 0) continue;
        let tipo = rawAmt >= 0 ? 'receita' : 'despesa';
        if (detectedCardBill) {
            // Na fatura de cartão (ex.: Nubank), compras vêm positivas e estornos/pagamentos vêm negativos
            tipo = rawAmt >= 0 ? 'despesa' : 'receita';
        } else if (tipo === 'receita' && isLikelyDebitDescription(desc)) {
            // Bancos como Santander frequentemente exportam "Debito visa electron" sem sinal negativo
            tipo = 'despesa';
        }
        const catInfo = autoCategorize(desc, tipo);
        rows.push({
            data: isoDate,
            hora: csvTime,
            descricao: desc,
            valor: Math.abs(rawAmt),
            tipo,
            categoria: catInfo.cat,
            classificacao: catInfo.cls || 'Ativa'
        });
    }

    return { rows, detectedFormat, detectedCardBill };
}

function toggleStatementInvertSign() {
    if (!parsedStatementRows.length) return;
    parsedStatementRows = parsedStatementRows.map(r => {
        const nextType = r.tipo === 'receita' ? 'despesa' : 'receita';
        const catInfo = autoCategorize(r.descricao, nextType);
        return { ...r, tipo: nextType, categoria: catInfo.cat, classificacao: catInfo.cls || 'Ativa' };
    });
    renderStatementPreviewRows();
}

function updateStatementRowCategory(idx, newCat) {
    if (parsedStatementRows[idx]) parsedStatementRows[idx].categoria = newCat;
}

function toggleStatementRowType(idx) {
    const r = parsedStatementRows[idx];
    if (!r) return;
    r.tipo = r.tipo === 'receita' ? 'despesa' : 'receita';
    const catInfo = autoCategorize(r.descricao, r.tipo);
    r.categoria = catInfo.cat;
    r.classificacao = catInfo.cls || 'Ativa';
    renderStatementPreviewRows();
}

function removeStatementPreviewRow(idx) {
    parsedStatementRows.splice(idx, 1);
    renderStatementPreviewRows();
    if (!parsedStatementRows.length) {
        const wrap = document.getElementById('statementPreviewWrap');
        if (wrap) wrap.style.display = 'none';
    }
}

function renderStatementPreviewRows() {
    const tbody = document.getElementById('statementPreviewBody');
    const countEl = document.getElementById('statementPreviewCount');
    if (countEl) countEl.textContent = parsedStatementRows.length;
    if (!tbody) return;

    tbody.innerHTML = parsedStatementRows.map((r, idx) => {
        const catOptions = STATEMENT_CATEGORIES.map(c => `<option value="${esc(c)}" ${c === r.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('');
        return `
            <tr>
                <td>${formatDate(r.data)}</td>
                <td title="${esc(r.descricao)}" style="max-width:200px; overflow:hidden; text-overflow:ellipsis;">${esc(r.descricao)}</td>
                <td>
                    <select class="form-control" style="padding:4px 8px; font-size:12px; min-width:125px;" onchange="updateStatementRowCategory(${idx}, this.value)">
                        ${catOptions}
                    </select>
                </td>
                <td>
                    <button type="button" class="status-badge ${r.tipo === 'receita' ? 'status-success' : 'status-error'}" style="border:none; cursor:pointer;" onclick="toggleStatementRowType(${idx})" title="Clique para alternar Receita / Despesa">
                        ${r.tipo === 'receita' ? 'Receita' : 'Despesa'} ⇄
                    </button>
                </td>
                <td style="font-weight:700; color:${r.tipo === 'receita' ? 'var(--success)' : 'var(--error)'};">${formatMoney(r.valor)}</td>
                <td>
                    <button type="button" class="action-btn danger" onclick="removeStatementPreviewRow(${idx})" title="Remover da importação"><i class="fa-solid fa-xmark"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

function displayParsedStatement(rows, filename, detectedFormat = '') {
    parsedStatementRows = rows;
    const statusLbl = document.getElementById('statementStatusLabel');
    const wrap = document.getElementById('statementPreviewWrap');

    if (!rows.length) {
        if (statusLbl) statusLbl.textContent = `Nenhuma transação reconhecida em "${filename}".`;
        if (wrap) wrap.style.display = 'none';
        showToast('Não encontramos lançamentos válidos. Confira o formato na aba Tutorial: API & CSV.', 'warning');
        return;
    }

    const fmtBadge = detectedFormat ? ` (${detectedFormat})` : '';
    if (statusLbl) statusLbl.textContent = `${filename}${fmtBadge} — ${rows.length} lançamentos prontos`;
    if (wrap) wrap.style.display = 'block';
    renderStatementPreviewRows();
    showToast(`${rows.length} lançamentos detectados${fmtBadge}! Revise e clique em Importar.`, 'success');
}

async function importParsedStatement() {
    if (!parsedStatementRows.length) return;
    const bankName = document.getElementById('statementBankSelect')?.value || 'Extrato Importado';
    const skipDuplicates = document.getElementById('statementSkipDuplicates')?.checked ?? true;
    const updateBalance = document.getElementById('statementUpdateBalance')?.checked ?? false;

    const existingTxs = skipDuplicates ? await fetchCollection('transactions') : [];
    const existingKeys = new Set(existingTxs.map(t =>
        `${t.data}|${normalizeStr(t.descricao)}|${Number(parseFloat(t.valor) || 0).toFixed(2)}|${t.tipo}`
    ));

    let importedCount = 0;
    let skippedCount = 0;
    let netDelta = 0;

    for (const r of parsedStatementRows) {
        const key = `${r.data}|${normalizeStr(r.descricao)}|${Number(r.valor).toFixed(2)}|${r.tipo}`;
        if (skipDuplicates && existingKeys.has(key)) {
            skippedCount++;
            continue;
        }
        existingKeys.add(key);
        await upsertDoc('transactions', {
            tipo: r.tipo,
            classificacao: r.classificacao,
            descricao: String(r.descricao || 'Lançamento').trim().slice(0, 175),
            valor: r.valor,
            data: r.data,
            hora: normalizeTimeHHMM(r.hora),
            categoria: r.categoria,
            conta: bankName,
            metodo: 'Extrato OFX/CSV',
            recorrencia: 'Única',
            status: 'Confirmado',
            source: 'Importação OFX/CSV'
        });
        importedCount++;
        netDelta += r.tipo === 'receita' ? r.valor : -r.valor;
    }

    if (updateBalance && importedCount > 0) {
        const banks = await loadBanks();
        const targetBank = banks.find(b => b.instituicao === bankName);
        if (targetBank) {
            targetBank.saldo = parseFloat(((parseFloat(targetBank.saldo) || 0) + netDelta).toFixed(2));
            targetBank.lastSync = new Date().toISOString();
            await upsertDoc('banks', targetBank);
        }
    }

    parsedStatementRows = [];
    document.getElementById('statementPreviewWrap').style.display = 'none';
    const summaryText = skippedCount > 0
        ? `${importedCount} importadas (${skippedCount} duplicadas ignoradas).`
        : `${importedCount} transações importadas com sucesso!`;
    document.getElementById('statementStatusLabel').textContent = summaryText;
    appendApiLog(`Conciliação concluída [${bankName}]: ${summaryText}`, 'ok');
    invalidateAndRefreshCurrent();
    showToast(summaryText, importedCount > 0 ? 'success' : 'info');
}

/* ---------- RENDER: RECEITAS ---------- */
function setIncomeFilter(cls, btn) {
    incomeClassFilter = cls;
    document.querySelectorAll('#incomeClassPills .filter-pill').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderedPages['receitas'] = false;
    renderReceitas();
}

async function fixMisclassifiedDebits() {
    const raw = await fetchCollection('transactions');
    const bad = raw.filter(t => t.tipo === 'receita' && isLikelyDebitDescription(t.descricao));
    if (!bad.length) {
        showToast('Nenhum lançamento de débito incorreto encontrado.', 'info');
        return;
    }
    for (const t of bad) {
        const catInfo = autoCategorize(t.descricao, 'despesa');
        await upsertDoc('transactions', {
            id: t.id,
            tipo: 'despesa',
            classificacao: '',
            categoria: catInfo.cat
        });
    }
    invalidateAndRefreshCurrent();
    showToast(`${bad.length} débito(s) movido(s) de Entradas para Despesas com sucesso!`, 'success');
}

async function renderReceitas() {
    const transactions = await loadTransactions();
    const allIncomes = transactions.filter(t => t.tipo === 'receita');
    const monthIncomes = getMonthTransactions(allIncomes);
    const monthConfirmed = monthIncomes.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));

    // Alerta de correção em 1 clique caso existam débitos importados como receita
    const misclassified = allIncomes.filter(t => !t.virtual && !isInternalTransfer(t) && isLikelyDebitDescription(t.descricao));
    const fixBanner = document.getElementById('misclassifiedDebitsBanner');
    const fixText = document.getElementById('misclassifiedDebitsText');
    if (fixBanner && fixText) {
        if (misclassified.length > 0) {
            fixBanner.style.display = 'flex';
            fixText.innerHTML = `Encontramos <strong>${misclassified.length} lançamento(s) de débito</strong> (ex.: "${esc(misclassified[0].descricao)}") salvos como Entrada. Deseja mover todos para <strong>Despesas</strong> automaticamente?`;
        } else {
            fixBanner.style.display = 'none';
        }
    }

    const total = sumMoney(monthConfirmed, t => t.valor);
    const ativa = sumMoney(monthConfirmed.filter(t => !isPassiveIncome(t)), t => t.valor);
    const passiva = sumMoney(monthConfirmed.filter(t => isPassiveIncome(t)), t => t.valor);
    const mrr = sumMoney(monthIncomes.filter(t => t.recorrencia === 'Mensal' && !isInternalTransfer(t)), t => t.valor);

    animateMoneyValue(document.getElementById('kpiReceitaTotalVal'), total);
    document.getElementById('kpiReceitaTotalTrend').textContent = `${monthConfirmed.length} entradas confirmadas`;
    animateMoneyValue(document.getElementById('kpiRendaAtivaVal'), ativa);
    document.getElementById('kpiRendaAtivaTrend').textContent = total > 0 ? ((ativa / total) * 100).toFixed(1) + '% da renda total' : '0%';
    animateMoneyValue(document.getElementById('kpiRendaPassivaVal'), passiva);
    document.getElementById('kpiRendaPassivaTrend').textContent = total > 0 ? ((passiva / total) * 100).toFixed(1) + '% independência' : '0%';
    animateMoneyValue(document.getElementById('kpiMRRVal'), mrr);
    document.getElementById('kpiMRRTrend').textContent = 'Previsibilidade mensal recorrente';

    const statusFilter = document.getElementById('incomeStatusFilter')?.value || 'todos';
    const filtered = monthIncomes.filter(t => {
        const cls = isPassiveIncome(t) ? 'Passiva' : 'Ativa';
        if (incomeClassFilter !== 'todas' && cls !== incomeClassFilter) return false;
        if (statusFilter !== 'todos' && (t.status || 'Confirmado') !== statusFilter) return false;
        return true;
    });

    const tbody = document.getElementById('incomeTableBody');
    tbody.innerHTML = '';
    filtered.forEach(t => {
        const isTransfer = isInternalTransfer(t);
        const st = t.status || 'Confirmado';
        const stClass = isTransfer ? 'status-info' : (st === 'Confirmado' ? 'status-success' : 'status-warning');
        const cls = isPassiveIncome(t) ? 'Passiva' : 'Ativa';
        const recTag = t.recorrencia === 'Mensal' ? ' · Mensal' : '';
        const tr = document.createElement('tr');
        if (isTransfer) tr.className = 'tx-row-transfer';
        tr.style.cursor = 'pointer';
        tr.title = 'Clique para editar valor, categoria ou tipo';
        tr.onclick = (e) => {
            if (e.target.closest('button')) return;
            editTransaction(t.id);
        };
        tr.innerHTML = `
            <td class="tx-desc-cell">
                <div class="tx-row-head">
                    <span class="tx-icon-pill ${isTransfer ? 'transfer' : 'income'}"><i class="fa-solid fa-${isTransfer ? 'right-left' : 'arrow-trend-up'}"></i></span>
                    <div style="min-width:0; flex:1;">
                        <div class="tx-desc-title" title="${esc(t.descricao)}">${esc(t.descricao)}</div>
                        <div class="tx-submeta">
                            ${t.conta ? getBankLogoHTML(t.conta, '', 'xs') : ''}
                            ${isTransfer
                                ? '<span class="tag tag-transfer" style="padding:1px 6px; font-size:10px;">⇄ Transf. Interna</span>'
                                : `<span class="tag ${cls === 'Passiva' ? 'tag-passive' : 'tag-active'}" style="padding:1px 6px; font-size:10px;">${cls}</span>`}
                            <span>${esc(t.conta || 'Manual')} · ${esc(t.metodo || 'PIX')}${recTag}</span>
                        </div>
                    </div>
                </div>
            </td>
            <td class="sensitive-val tx-amount-cell" style="color:${isTransfer ? 'var(--text-sec)' : 'var(--success)'};">${isTransfer ? '⇄ ' : '+ '}${formatMoney(t.valor)}</td>
            <td><span class="tag ${isTransfer ? 'tag-transfer' : ''}">${esc(isTransfer ? 'Transferência Interna' : t.categoria)}</span></td>
            <td>${formatDateTimeCell(t.data, t.hora)}</td>
            <td><span class="status-badge ${stClass}">${esc(isTransfer ? 'Interna' : st)}</span></td>
            <td>
                <button class="action-btn" onclick="toggleTxInternalTransfer('${esc(t.id)}')" title="${isTransfer ? 'Voltar a somar como receita' : 'Marcar como transferência entre minhas contas'}"><i class="fa-solid fa-right-left"></i></button>
                ${st === 'Pendente' && !isTransfer ? `<button class="action-btn success" onclick="confirmTransaction('${esc(t.id)}')" title="Confirmar recebimento"><i class="fa-solid fa-check"></i></button>` : ''}
                <button class="action-btn" onclick="editTransaction('${esc(t.id)}')" title="Editar valor / categoria"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="action-btn danger" onclick="deleteTransaction('${esc(t.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-sec);">Nenhuma receita encontrada neste período/filtro.</td></tr>';
    }

    const srcMap = {};
    monthConfirmed.forEach(t => { srcMap[t.categoria || 'Outros'] = (srcMap[t.categoria || 'Outros'] || 0) + (parseFloat(t.valor) || 0); });
    destroyChart('incomeSourceChart');
    const labels = Object.keys(srcMap);
    const data = Object.values(srcMap);
    chartInstances['incomeSourceChart'] = new Chart(document.getElementById('incomeSourceChart'), {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['Sem dados'],
            datasets: [{ data: data.length ? data : [1], backgroundColor: ['#10B981', '#38BDF8', '#6366F1', '#F59E0B', '#A78BFA', '#94A3B8'], borderWidth: 0 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, padding: 10 } } } }
    });
}

/* ---------- RENDER: DESPESAS ---------- */
async function renderDespesas() {
    const transactions = await loadTransactions();
    const allExpenses = transactions.filter(t => t.tipo === 'despesa');
    const monthExpenses = getMonthTransactions(allExpenses);
    const monthConfirmed = monthExpenses.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));
    const monthPending = monthExpenses.filter(t => t.status === 'Pendente' && !isInternalTransfer(t));

    const total = monthConfirmed.reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const pendingSum = monthPending.reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const dailyAvg = total / daysInMonth;

    const catMap = {};
    let biggestCat = '—';
    let biggestVal = 0;
    monthConfirmed.forEach(t => {
        const v = parseFloat(t.valor) || 0;
        const c = t.categoria || 'Outros';
        catMap[c] = (catMap[c] || 0) + v;
        if (catMap[c] > biggestVal) { biggestVal = catMap[c]; biggestCat = c; }
    });
    const pct = total > 0 ? ((biggestVal / total) * 100).toFixed(1) : '0';

    animateMoneyValue(document.getElementById('kpiDespesaTotalVal'), total);
    document.getElementById('kpiDespesaTotalTrend').textContent = `${monthConfirmed.length} despesas pagas`;
    document.getElementById('kpiMaiorCategoriaVal').textContent = biggestCat;
    document.getElementById('kpiMaiorCategoriaTrend').textContent = `${pct}% do total`;
    animateMoneyValue(document.getElementById('kpiGastoMedioVal'), dailyAvg);
    document.getElementById('kpiGastoMedioTrend').textContent = `Base ${daysInMonth} dias`;
    animateMoneyValue(document.getElementById('kpiDespesaPendenteVal'), pendingSum);
    document.getElementById('kpiDespesaPendenteTrend').textContent = `${monthPending.length} contas pendentes`;

    // Popula seletor de bancos das despesas do mês preservando a escolha atual
    const bankFilterEl = document.getElementById('expenseBankFilter');
    const prevBankVal = bankFilterEl ? bankFilterEl.value : 'todos';
    if (bankFilterEl) {
        const uniqueBanks = [...new Set(monthExpenses.map(t => t.conta || 'Manual'))].sort();
        bankFilterEl.innerHTML = '<option value="todos">Todos os bancos</option>' +
            uniqueBanks.map(bn => `<option value="${esc(bn)}">${esc(bn)}</option>`).join('');
        bankFilterEl.value = uniqueBanks.includes(prevBankVal) ? prevBankVal : 'todos';
    }

    const catFilter = document.getElementById('expenseCategoryFilter')?.value || 'todas';
    const stFilter = document.getElementById('expenseStatusFilter')?.value || 'todos';
    const srcFilter = document.getElementById('expenseSourceFilter')?.value || 'todas';
    const bankFilter = bankFilterEl?.value || 'todos';
    const filtered = monthExpenses.filter(t => {
        if (catFilter !== 'todas' && t.categoria !== catFilter) return false;
        if (stFilter !== 'todos' && (t.status || 'Confirmado') !== stFilter) return false;
        if (bankFilter !== 'todos' && (t.conta || 'Manual') !== bankFilter) return false;
        const isCardTx = getTxMeta(t, 'accountType', t.pluggyAccountType) === 'CREDIT' || /cartao|cartão/i.test(t.metodo || '');
        const isTr = isInternalTransfer(t);
        if (srcFilter === 'cartao' && !isCardTx) return false;
        if (srcFilter === 'conta' && isCardTx) return false;
        if (srcFilter === 'contabilizados' && isTr) return false;
        if (srcFilter === 'ignorados' && !isTr) return false;
        return true;
    });

    const tbody = document.getElementById('expenseTableBody');
    tbody.innerHTML = '';
    filtered.forEach(t => {
        const isTransfer = isInternalTransfer(t);
        const isCardTx = getTxMeta(t, 'accountType', t.pluggyAccountType) === 'CREDIT' || /cartao|cartão/i.test(t.metodo || '');
        const st = t.status || 'Confirmado';
        const stClass = isTransfer ? 'status-info' : (st === 'Confirmado' ? 'status-success' : 'status-warning');
        const recTag = t.recorrencia === 'Mensal' ? ' · Mensal' : '';
        const tr = document.createElement('tr');
        if (isTransfer) tr.className = 'tx-row-transfer';
        tr.style.cursor = 'pointer';
        tr.title = 'Clique para editar valor, categoria ou tipo';
        tr.onclick = (e) => {
            if (e.target.closest('button')) return;
            editTransaction(t.id);
        };
        tr.innerHTML = `
            <td class="tx-desc-cell">
                <div class="tx-row-head">
                    <span class="tx-icon-pill ${isTransfer ? 'transfer' : 'expense'}"><i class="fa-solid fa-${isTransfer ? 'right-left' : (isCardTx ? 'credit-card' : 'arrow-trend-down')}"></i></span>
                    <div style="min-width:0; flex:1;">
                        <div class="tx-desc-title" title="${esc(t.descricao)}">${esc(t.descricao)}</div>
                        <div class="tx-submeta">
                            ${t.conta ? getBankLogoHTML(t.conta, '', 'xs') : ''}
                            ${isTransfer ? '<span class="tag tag-transfer" style="padding:1px 6px; font-size:10px;">⇄ Transf. / Fatura</span>' : ''}
                            ${isCardTx && !isTransfer ? '<span class="tag" style="padding:1px 6px; font-size:10px; background:rgba(167,139,250,0.16); color:#C4B5FD;">💳 Cartão</span>' : ''}
                            <span>${esc(t.conta || 'Manual')} · ${esc(t.metodo || 'PIX')}${recTag}</span>
                        </div>
                    </div>
                </div>
            </td>
            <td class="sensitive-val tx-amount-cell" style="color:${isTransfer ? 'var(--text-sec)' : 'var(--error)'};">${isTransfer ? '⇄ ' : '- '}${formatMoney(t.valor)}</td>
            <td><span class="tag ${isTransfer ? 'tag-transfer' : ''}">${esc(isTransfer ? 'Transferência Interna' : t.categoria)}</span></td>
            <td>${formatDateTimeCell(t.data, t.hora)}</td>
            <td><span class="status-badge ${stClass}">${esc(isTransfer ? 'Interna' : st)}</span></td>
            <td>
                <button class="action-btn" onclick="toggleTxInternalTransfer('${esc(t.id)}')" title="${isTransfer ? 'Voltar a somar como despesa' : 'Marcar como transferência entre minhas contas'}"><i class="fa-solid fa-right-left"></i></button>
                ${st === 'Pendente' && !isTransfer ? `<button class="action-btn success" onclick="confirmTransaction('${esc(t.id)}')" title="Marcar como paga"><i class="fa-solid fa-check"></i></button>` : ''}
                <button class="action-btn" onclick="editTransaction('${esc(t.id)}')" title="Editar valor / categoria"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="action-btn danger" onclick="deleteTransaction('${esc(t.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-sec);">Nenhuma despesa encontrada neste período/filtro.</td></tr>';
    }

    destroyChart('expenseBreakdownChart');
    const cLabels = Object.keys(catMap);
    const cData = Object.values(catMap);
    chartInstances['expenseBreakdownChart'] = new Chart(document.getElementById('expenseBreakdownChart'), {
        type: 'bar',
        data: {
            labels: cLabels.length ? cLabels : ['Sem dados'],
            datasets: [{ label: 'Gasto', data: cData.length ? cData : [0], backgroundColor: '#38BDF8', borderRadius: 8 }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } } } }
    });
}

/* ---------- RENDER: INVESTIMENTOS ---------- */
async function renderInvestimentos() {
    renderMarketTicker();
    const investments = await loadInvestments();
    const total = investments.reduce((s, i) => s + (parseFloat(i.valor) || 0), 0);
    const dividendos = investments.reduce((s, i) => s + (parseFloat(i.dividendos) || 0), 0);
    const weightedReturn = total > 0
        ? investments.reduce((s, i) => s + ((parseFloat(i.valor) || 0) * (parseFloat(i.rentabilidade) || 12)), 0) / total
        : 0;
    const monthlyYield = total > 0 ? (dividendos / total) * 100 : 0;

    document.getElementById('kpiPatrimonioVal').textContent = formatMoney(total);
    document.getElementById('kpiPatrimonioTrend').textContent = `${investments.length} ativos na carteira`;
    document.getElementById('kpiRentabilidadeVal').textContent = `+${weightedReturn.toFixed(2)}% a.a.`;
    document.getElementById('kpiRentabilidadeTrend').textContent = weightedReturn >= marketRates.cdi ? 'Acima do CDI' : 'Abaixo do CDI';
    document.getElementById('kpiDividendosVal').textContent = formatMoney(dividendos);
    document.getElementById('kpiDividendosTrend').innerHTML = `Anual estimado: <span class="sensitive-val">${formatMoney(dividendos * 12)}</span>`;
    document.getElementById('kpiYieldVal').textContent = monthlyYield.toFixed(2) + '%';
    document.getElementById('kpiYieldTrend').textContent = `Anualizado: ${(monthlyYield * 12).toFixed(2)}%`;

    const tbody = document.getElementById('investmentsTableBody');
    tbody.innerHTML = '';
    investments.forEach(i => {
        const rent = parseFloat(i.rentabilidade) || 0;
        const div = parseFloat(i.dividendos) || 0;
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${esc(i.nome)}</strong></td>
            <td><span class="tag">${esc(i.classe)}</span></td>
            <td>${esc(i.corretora || 'Corretora')}</td>
            <td class="sensitive-val" style="font-weight:700;">${formatMoney(i.valor)}</td>
            <td style="color:var(--success); font-weight:600;">+${rent.toFixed(2)}%</td>
            <td class="sensitive-val" style="color:var(--accent); font-weight:600;">${formatMoney(div)}</td>
            <td>
                <button class="action-btn" onclick="openInvestmentModal('${esc(i.id)}')" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="action-btn danger" onclick="deleteInvestment('${esc(i.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });

    destroyChart('investmentAllocationChart');
    const classMap = {};
    investments.forEach(i => { classMap[i.classe || 'Outros'] = (classMap[i.classe || 'Outros'] || 0) + (parseFloat(i.valor) || 0); });
    const labels = Object.keys(classMap);
    const data = Object.values(classMap);
    chartInstances['investmentAllocationChart'] = new Chart(document.getElementById('investmentAllocationChart'), {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['Sem dados'],
            datasets: [{ data: data.length ? data : [1], backgroundColor: ['#38BDF8', '#10B981', '#6366F1', '#F59E0B', '#F43F5E'], borderWidth: 0 }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, padding: 10 } } } }
    });
}

/* ---------- RENDER: ORÇAMENTOS ---------- */
async function renderOrcamentos() {
    const [budgets, transactions] = await Promise.all([loadBudgets(), loadTransactions()]);
    const monthExpenses = getMonthTransactions(transactions).filter(t => t.tipo === 'despesa' && !isInternalTransfer(t));
    const container = document.getElementById('budgetsContainer');
    container.innerHTML = '';

    budgets.forEach(b => {
        const spent = monthExpenses.filter(t => t.categoria === b.categoria).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
        const limit = parseFloat(b.limite) || 1;
        const pct = Math.min(100, (spent / limit) * 100);
        const barColor = pct >= 100 ? 'var(--error)' : pct >= 80 ? 'var(--warning)' : 'var(--success)';
        const remaining = limit - spent;

        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <span style="font-weight:700; font-size:15px;"><i class="fa-solid fa-tag" style="color:var(--accent); margin-right:8px;"></i>${esc(b.categoria)}</span>
                <div>
                    <button class="action-btn" onclick="openBudgetModal('${esc(b.id)}')" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>
                    <button class="action-btn danger" onclick="deleteBudget('${esc(b.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:13px; color:var(--text-sec); margin-bottom:8px;">
                <span>Utilizado: <strong class="sensitive-val" style="color:var(--text-main);">${formatMoney(spent)}</strong></span>
                <span>Limite: <strong class="sensitive-val">${formatMoney(limit)}</strong></span>
            </div>
            <div class="progress-container"><div class="progress-bar" style="width:${pct.toFixed(1)}%; background:${barColor};"></div></div>
            <p class="kpi-trend" style="margin-top:10px; color:${remaining < 0 ? 'var(--error)' : pct >= 80 ? 'var(--warning)' : 'var(--text-sec)'};">
                ${pct.toFixed(0)}% usado · <span class="sensitive-val">${remaining >= 0 ? formatMoney(remaining) + ' disponíveis' : 'Excedido em ' + formatMoney(Math.abs(remaining))}</span>
            </p>
        `;
        container.appendChild(card);
    });

    if (!budgets.length) {
        container.innerHTML = '<div class="card" style="grid-column:1/-1; text-align:center; padding:40px; color:var(--text-sec);">Nenhum orçamento definido. Clique em "Novo Orçamento" para começar.</div>';
    }
}

/* ---------- RENDER: METAS ---------- */
async function renderMetas() {
    const goals = await loadGoals();
    const container = document.getElementById('goalsContainer');
    container.innerHTML = '';

    goals.forEach(g => {
        const current = parseFloat(g.valorAtual) || 0;
        const target = parseFloat(g.valorAlvo) || 1;
        const pct = Math.min(100, (current / target) * 100);
        const icon = g.icone || 'fa-bullseye';
        const deadline = g.prazo ? formatDate(g.prazo) : 'Sem prazo';
        const done = pct >= 100;

        const card = document.createElement('div');
        card.className = 'card goal-card';
        card.innerHTML = `
            <div class="goal-header">
                <div class="goal-icon" style="background:var(--info-soft); color:var(--accent);"><i class="fa-solid ${esc(icon)}"></i></div>
                <div style="display:flex; align-items:center; gap:6px;">
                    <span class="status-badge ${done ? 'status-success' : 'status-info'}">${done ? 'Concluída' : 'Em progresso'}</span>
                    <button class="action-btn" onclick="openGoalModal('${esc(g.id)}')" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>
                    <button class="action-btn danger" onclick="deleteGoal('${esc(g.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>
            <div>
                <h2 style="margin-bottom:8px;">${esc(g.titulo || 'Meta')}</h2>
                <div class="progress-container"><div class="progress-bar" style="width:${pct.toFixed(1)}%; background:${done ? 'var(--success)' : 'linear-gradient(90deg, var(--accent), var(--indigo))'};"></div></div>
            </div>
            <div class="goal-meta">
                <span class="sensitive-val" style="padding-right:6px;">${formatMoney(current)} / ${formatMoney(target)}</span>
                <strong style="margin-left:auto;">${pct.toFixed(0)}%</strong>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <div class="goal-deadline"><i class="fa-regular fa-calendar"></i> ${deadline}</div>
                ${!done ? `<button class="btn btn-outline btn-sm" onclick="openGoalDepositModal('${esc(g.id)}')"><i class="fa-solid fa-plus"></i> Aportar</button>` : ''}
            </div>
        `;
        container.appendChild(card);
    });

    const addCard = document.createElement('div');
    addCard.className = 'card goal-card';
    addCard.style.cssText = 'align-items:center; justify-content:center; border:2px dashed var(--border-strong); background:transparent; box-shadow:none; cursor:pointer; min-height:200px;';
    addCard.onclick = () => openGoalModal();
    addCard.innerHTML = '<i class="fa-solid fa-plus" style="font-size:24px; color:var(--accent);"></i><span style="color:var(--text-sec); font-size:14px; font-weight:600;">Criar nova meta</span>';
    container.appendChild(addCard);
}

/* ---------- RENDER: DÍVIDAS ---------- */
async function renderDividas() {
    const debts = await loadDebts();
    const total = debts.reduce((s, d) => s + (parseFloat(d.valorTotal) || 0), 0);
    const monthlyTotal = debts.reduce((s, d) => s + (parseFloat(d.pagamentoMensal) || 0), 0);

    let maxMonths = 0;
    let unpayableDebt = false;
    debts.forEach(d => {
        const bal = parseFloat(d.valorTotal) || 0;
        const pmt = parseFloat(d.pagamentoMensal) || 0;
        const rate = (parseFloat(d.taxaJuros) || 0) / 100;
        if (bal <= 0) return;
        if (pmt <= 0 || (rate > 0 && bal * rate >= pmt)) {
            unpayableDebt = true;
            return;
        }
        let m = 0, tmp = bal;
        while (tmp > 0 && m < 360) {
            tmp = tmp * (1 + rate) - pmt;
            m++;
        }
        maxMonths = Math.max(maxMonths, m);
    });

    document.getElementById('kpiDividaTotalVal').textContent = formatMoney(total);
    document.getElementById('kpiDividaTotalTrend').textContent = `${debts.length} contratos ativos`;
    document.getElementById('kpiPagamentoMensalVal').textContent = formatMoney(monthlyTotal);
    document.getElementById('kpiPagamentoMensalTrend').textContent = 'Compromisso mensal em parcelas';
    document.getElementById('kpiPrevisaoQuitacaoVal').textContent = unpayableDebt ? 'Juros > Parcela' : (maxMonths > 0 ? maxMonths + ' meses' : 'Quitado');
    document.getElementById('kpiPrevisaoQuitacaoTrend').textContent = unpayableDebt ? 'Aumente a parcela mensal para amortizar' : 'Mantendo parcelas atuais';

    const tbody = document.getElementById('debtsTableBody');
    tbody.innerHTML = '';
    debts.forEach(d => {
        const bal = parseFloat(d.valorTotal) || 0;
        const orig = parseFloat(d.valorOriginal) || (bal * 1.4) || 1;
        const paidPct = Math.max(5, Math.min(100, ((orig - bal) / orig) * 100));
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><i class="fa-solid fa-credit-card" style="margin-right:8px; color:var(--accent);"></i><strong>${esc(d.nome)}</strong></td>
            <td class="sensitive-val" style="font-weight:700;">${formatMoney(bal)}</td>
            <td>${(parseFloat(d.taxaJuros) || 0).toFixed(2)}% a.m.</td>
            <td class="sensitive-val">${formatMoney(d.pagamentoMensal)}</td>
            <td style="min-width:150px;"><div class="progress-container"><div class="progress-bar" style="width:${paidPct.toFixed(0)}%; background:var(--accent);"></div></div></td>
            <td>
                <button class="btn btn-outline btn-sm" onclick="payDebtInstallment('${esc(d.id)}')" title="Amortizar 1 parcela"><i class="fa-solid fa-check"></i> Pagar Parcela</button>
                <button class="action-btn" onclick="openDebtModal('${esc(d.id)}')" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="action-btn danger" onclick="deleteDebt('${esc(d.id)}')" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    if (!debts.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-sec);">Nenhuma dívida cadastrada. Excelente!</td></tr>';
    }
}

/* ---------- RENDER: RELATÓRIOS & DRE ---------- */
async function renderRelatorios() {
    const transactions = await loadTransactions();
    const monthTxs = getMonthTransactions(transactions).filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));

    document.getElementById('drePeriodLabel').textContent = `${getMonthName(selectedMonth)} de ${selectedYear}`;

    const activeRev = monthTxs.filter(t => t.tipo === 'receita' && !isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const passiveRev = monthTxs.filter(t => t.tipo === 'receita' && isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const grossRev = activeRev + passiveRev;

    const taxes = monthTxs.filter(t => t.tipo === 'despesa' && t.categoria === 'Impostos').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const netRev = grossRev - taxes;

    const fixedCats = ['Moradia', 'Utilidades', 'Saúde', 'Educação'];
    const fixedExp = monthTxs.filter(t => t.tipo === 'despesa' && fixedCats.includes(t.categoria)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const varExp = monthTxs.filter(t => t.tipo === 'despesa' && t.categoria !== 'Impostos' && !fixedCats.includes(t.categoria)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const netResult = netRev - fixedExp - varExp;

    const pctOf = val => grossRev > 0 ? ((val / grossRev) * 100).toFixed(1) + '%' : '0.0%';

    const dreRows = [
        { label: '(+) Receita Operacional / Renda Ativa', share: pctOf(activeRev), val: activeRev, color: 'var(--success)' },
        { label: '(+) Receita Financeira / Renda Passiva', share: pctOf(passiveRev), val: passiveRev, color: 'var(--accent)' },
        { label: '(=) Receita Bruta Total', share: '100.0%', val: grossRev, cls: 'dre-row-highlight' },
        { label: '(−) Impostos & Contribuições', share: pctOf(taxes), val: -taxes, color: 'var(--error)' },
        { label: '(=) Receita Líquida Disponível', share: pctOf(netRev), val: netRev, cls: 'dre-row-highlight' },
        { label: '(−) Custo de Vida Fixo (Moradia, Saúde, Utilidades)', share: pctOf(fixedExp), val: -fixedExp, color: 'var(--error)' },
        { label: '(−) Despesas Variáveis & Cartão', share: pctOf(varExp), val: -varExp, color: 'var(--error)' },
        { label: '(=) Resultado Líquido / Capacidade de Aporte', share: pctOf(netResult), val: netResult, cls: 'dre-row-final', color: netResult >= 0 ? 'var(--success)' : 'var(--error)' }
    ];

    const dreBody = document.getElementById('dreTableBody');
    dreBody.innerHTML = dreRows.map(r => `
        <tr class="${r.cls || ''}">
            <td>${r.label}</td>
            <td>${r.share}</td>
            <td class="sensitive-val" style="color:${r.color || 'var(--text-main)'};">${formatMoney(r.val)}</td>
        </tr>
    `).join('');

    // 6-Month Bar Chart
    destroyChart('reportsSummaryChart');
    const labels = [];
    const activeData = [];
    const passiveData = [];
    const expData = [];
    const confirmedAll = transactions.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));

    for (let i = 5; i >= 0; i--) {
        const d = new Date(selectedYear, selectedMonth - i, 1);
        labels.push(`${getShortMonthName(d.getMonth())}/${String(d.getFullYear()).slice(-2)}`);
        const ms = getMonthTransactions(confirmedAll, d.getFullYear(), d.getMonth());
        activeData.push(ms.filter(t => t.tipo === 'receita' && !isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0));
        passiveData.push(ms.filter(t => t.tipo === 'receita' && isPassiveIncome(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0));
        expData.push(ms.filter(t => t.tipo === 'despesa').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0));
    }

    chartInstances['reportsSummaryChart'] = new Chart(document.getElementById('reportsSummaryChart'), {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Renda Ativa', data: activeData, backgroundColor: '#38BDF8', borderRadius: 5 },
                { label: 'Renda Passiva', data: passiveData, backgroundColor: '#10B981', borderRadius: 5 },
                { label: 'Despesas', data: expData, backgroundColor: '#F43F5E', borderRadius: 5 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } },
            scales: { x: { grid: { display: false } } }
        }
    });
}

function downloadCSV(filename, rows) {
    const csvContent = '\uFEFF' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

async function exportTransactionsCSV(filterTipo) {
    const txs = await loadTransactions();
    const list = filterTipo ? txs.filter(t => t.tipo === filterTipo) : txs;
    const rows = [['Data', 'Hora', 'Tipo', 'Classificação', 'Descrição', 'Categoria', 'Banco/Conta', 'Método', 'Recorrência', 'Status', 'Valor']];
    list.forEach(t => {
        rows.push([
            t.data,
            t.hora || '',
            t.tipo,
            t.tipo === 'receita' ? (isPassiveIncome(t) ? 'Passiva' : 'Ativa') : '-',
            t.descricao,
            t.categoria,
            t.conta || '',
            t.metodo || '',
            t.recorrencia || 'Única',
            t.status || 'Confirmado',
            (parseFloat(t.valor) || 0).toFixed(2).replace('.', ',')
        ]);
    });
    downloadCSV(`aureon_transacoes_${selectedYear}_${selectedMonth + 1}.csv`, rows);
    showToast('Arquivo CSV exportado com sucesso!', 'success');
}

async function exportInvestmentsCSV() {
    const invs = await loadInvestments();
    const rows = [['Ativo', 'Classe', 'Corretora', 'Valor Investido', 'Rentabilidade (% a.a.)', 'Dividendo Mensal']];
    invs.forEach(i => {
        rows.push([i.nome, i.classe, i.corretora || '', (parseFloat(i.valor) || 0).toFixed(2).replace('.', ','), i.rentabilidade || 0, (parseFloat(i.dividendos) || 0).toFixed(2).replace('.', ',')]);
    });
    downloadCSV(`aureon_carteira_investimentos.csv`, rows);
    showToast('Carteira de investimentos exportada (CSV)!', 'success');
}

async function exportIRReportCSV() {
    const [txs, invs, banks, debts] = await Promise.all([loadTransactions(), loadInvestments(), loadBanks(), loadDebts()]);
    const rows = [['Seção IRPF', 'Item / Fonte', 'Instituição / CNPJ', 'Classificação', 'Valor Consolidado (R$)']];
    banks.forEach(b => rows.push(['Saldos Bancários (31/12)', b.tipoConta, b.instituicao, 'Bens e Direitos', (parseFloat(b.saldo) || 0).toFixed(2).replace('.', ',')]));
    invs.forEach(i => rows.push(['Ativos Financeiros', i.nome, i.corretora || '', i.classe, (parseFloat(i.valor) || 0).toFixed(2).replace('.', ',')]));
    const annualIncome = txs.filter(t => t.tipo === 'receita' && (t.status || 'Confirmado') === 'Confirmado').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    rows.push(['Rendimentos Tributáveis/Isentos', 'Soma de Receitas Registradas', 'Consolidado', 'Renda', annualIncome.toFixed(2).replace('.', ',')]);
    debts.forEach(d => rows.push(['Dívidas e Ônus Reais', d.nome, 'Instituição Financeira', 'Passivo', (parseFloat(d.valorTotal) || 0).toFixed(2).replace('.', ',')]));
    downloadCSV(`aureon_informe_IR_${selectedYear}.csv`, rows);
    showToast('Informe consolidado para IR exportado!', 'success');
}

function printExecutiveReport() {
    window.print();
}

/* ---------- RENDER: CALENDÁRIO ---------- */
async function renderCalendario() {
    const transactions = await loadTransactions();
    const firstDay = new Date(selectedYear, selectedMonth, 1).getDay();
    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const monthName = getMonthName(selectedMonth);
    const isCurrentMonth = selectedYear === _now.getFullYear() && selectedMonth === _now.getMonth();
    const today = _now.getDate();

    document.getElementById('calSubtitle').textContent = `${monthName} de ${selectedYear} — vencimentos, recebimentos e aportes.`;

    const monthTxs = getMonthTransactions(transactions);
    const incSum = monthTxs.filter(t => t.tipo === 'receita' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const expSum = monthTxs.filter(t => t.tipo === 'despesa' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    document.getElementById('calIncomeSum').textContent = formatMoney(incSum);
    document.getElementById('calExpenseSum').textContent = formatMoney(expSum);
    document.getElementById('calNetSum').textContent = formatMoney(incSum - expSum);

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach(d => {
        const el = document.createElement('div');
        el.className = 'calendar-weekday';
        el.textContent = d;
        grid.appendChild(el);
    });

    for (let i = 0; i < firstDay; i++) {
        const el = document.createElement('div');
        el.className = 'calendar-day empty';
        grid.appendChild(el);
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const el = document.createElement('div');
        el.className = 'calendar-day' + (isCurrentMonth && day === today ? ' today' : '');
        let html = `<span class="day-num">${day}</span>`;
        const dayTxs = monthTxs.filter(t => parseTxDate(t.data).getDate() === day);
        dayTxs.forEach(t => {
            const cls = t.tipo === 'receita' ? 'event-income' : t.tipo === 'despesa' ? 'event-expense' : 'event-invest';
            html += `<div class="day-event ${cls}" title="${esc(t.descricao)} — ${formatMoney(t.valor)}">${esc(t.descricao)}</div>`;
        });
        el.innerHTML = html;
        grid.appendChild(el);
    }
}

/* ---------- RENDER: CONFIGURAÇÕES ---------- */
async function renderConfig() {
    updateUserBadges();
    updateSecurityUI();
    applyPreferencesUI();

    const phoneInput = document.getElementById('configPhone');
    if (phoneInput) {
        if (shouldUseLocalOnly()) {
            phoneInput.value = localStorage.getItem('aureon_demo_phone') || '';
        } else {
            try {
                const userDoc = await db.collection('users').doc(currentUser.uid).get();
                phoneInput.value = userDoc.exists ? (userDoc.data().phone || '') : '';
            } catch (e) {
                phoneInput.value = '';
            }
        }
    }

    const list = document.getElementById('profileSettingsList');
    if (list) {
        list.innerHTML = '';
        profiles.forEach(p => {
            const isActive = p.id === currentProfileId;
            const canDelete = profiles.length > 1;
            const div = document.createElement('div');
            div.className = 'toggle-row';
            div.innerHTML = `
                <div class="toggle-row-text">
                    <strong>${esc(p.nome)}${isActive ? ' <span class="status-badge status-success" style="font-size:10px; padding:2px 7px; margin-left:6px;">Ativo</span>' : ''}</strong>
                    <span>${esc(p.tipo || 'Pessoal')}</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; flex-shrink:0;">
                    ${!isActive ? `<button type="button" class="btn btn-outline btn-sm" style="padding:4px 10px; font-size:11.5px;" onclick="event.stopPropagation(); switchProfile('${esc(p.id)}')">Usar</button>` : ''}
                    <button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px; font-size:11.5px;" onclick="event.stopPropagation(); openProfileModal('${esc(p.id)}')" title="Editar nome/tipo"><i class="fa-solid fa-pen-to-square"></i> Editar</button>
                    ${canDelete ? `<button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px; font-size:11.5px; color:var(--error); border-color:rgba(244,63,94,0.35);" onclick="event.stopPropagation(); deleteCustomProfile('${esc(p.id)}')" title="Remover perfil"><i class="fa-solid fa-trash-can"></i> Remover</button>` : ''}
                </div>
            `;
            if (!isActive) {
                div.style.cursor = 'pointer';
                div.onclick = () => switchProfile(p.id);
            }
            list.appendChild(div);
        });
    }

    const banks = await loadBanks();
    const banksList = document.getElementById('configConnectedBanksList');
    if (banksList) {
        banksList.innerHTML = banks.map(b => {
            const { name } = getBankBrandInfo(b.instituicao, b.agenciaConta);
            return `
            <div class="toggle-row">
                <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                    ${getBankLogoHTML(b.instituicao, b.agenciaConta, 'xs')}
                    <div class="toggle-row-text"><strong>${esc(name)}</strong><span>${esc(b.tipoConta)} · ${esc(b.metodo)}</span></div>
                </div>
                <span class="status-badge status-success">Ativa</span>
            </div>
        `;
        }).join('') || '<p class="subtitle">Nenhuma conta conectada.</p>';
    }
}

async function saveUserProfileConfig() {
    const newName = document.getElementById('configName')?.value.trim();
    const phone = document.getElementById('configPhone')?.value.trim() || '';
    if (!newName) { showToast('Informe seu nome.', 'warning'); return; }
    if (currentUser) currentUser.displayName = newName;

    if (shouldUseLocalOnly()) {
        localStorage.setItem('aureon_demo_phone', phone);
    } else if (auth && auth.currentUser) {
        try {
            await auth.currentUser.updateProfile({ displayName: newName });
            await db.collection('users').doc(currentUser.uid).set({ displayName: newName, phone }, { merge: true });
        } catch (err) {
            showToast(translateFirebaseError(err), 'error');
            return;
        }
    }
    updateUserBadges();
    showToast('Perfil atualizado com sucesso.', 'success');
}

async function exportBackupJSON() {
    const [banks, transactions, investments, budgets, goals, debts] = await Promise.all([
        fetchCollection('banks'),
        fetchCollection('transactions'),
        fetchCollection('investments'),
        fetchCollection('budgets'),
        fetchCollection('goals'),
        fetchCollection('debts')
    ]);
    const data = {
        app: 'Aureon',
        exportedAt: new Date().toISOString(),
        profileId: currentProfileId,
        banks,
        transactions,
        investments,
        budgets,
        goals,
        debts
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aureon_backup_${currentProfileId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup JSON baixado com sucesso!', 'success');
}

function importBackupJSON(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
        try {
            const parsed = JSON.parse(ev.target.result);
            const allowedCols = ['banks', 'transactions', 'investments', 'budgets', 'goals', 'debts'];
            const hasValidKey = allowedCols.some(k => Array.isArray(parsed[k]));
            if (!hasValidKey) {
                showToast('O arquivo JSON não contém coleções válidas do Aureon.', 'error');
                return;
            }
            if (shouldUseLocalOnly()) {
                const clean = {};
                allowedCols.forEach(k => { clean[k] = Array.isArray(parsed[k]) ? parsed[k] : []; });
                saveLocalDataset(clean);
            } else {
                for (const col of allowedCols) {
                    if (!Array.isArray(parsed[col])) continue;
                    for (const item of parsed[col]) {
                        if (item && typeof item === 'object') {
                            await upsertDoc(col, item);
                        }
                    }
                }
            }
            invalidateAndRefreshCurrent();
            showToast('Backup restaurado com sucesso!', 'success');
        } catch (e) {
            showToast('Erro ao restaurar arquivo JSON.', 'error');
        } finally {
            event.target.value = '';
        }
    };
    reader.readAsText(file);
}

function resetDemoData() {
    if (!shouldUseLocalOnly()) {
        showToast('Restauração de dados demo disponível apenas no Modo Demonstração.', 'info');
        return;
    }
    showConfirm('Restaurar os dados profissionais de demonstração neste perfil?', () => {
        saveLocalDataset(buildDefaultDemoDataset());
        invalidateAndRefreshCurrent();
        showToast('Dados de demonstração restaurados!', 'success');
    });
}

/* ---------- SIMULATORS (COMPOUND, LOAN, FIRE) ---------- */
function fillSelicRate() {
    const input = document.getElementById('simTaxa');
    if (input) input.value = marketRates.selic.toFixed(2);
    calcularJurosCompostos();
    showToast(`Taxa preenchida com Selic atual (${marketRates.selic.toFixed(2)}% a.a.).`, 'info');
}

function calcularJurosCompostos() {
    const inicial = parseFloat(document.getElementById('simValorInicial')?.value) || 0;
    const aporte = parseFloat(document.getElementById('simAporte')?.value) || 0;
    const taxaAnual = parseFloat(document.getElementById('simTaxa')?.value) || 0;
    const meses = parseInt(document.getElementById('simMeses')?.value) || 0;
    const taxaMensal = Math.pow(1 + taxaAnual / 100, 1 / 12) - 1;

    let saldo = inicial;
    let investido = inicial;
    const series = [saldo];
    for (let i = 1; i <= meses; i++) {
        saldo = saldo * (1 + taxaMensal) + aporte;
        investido += aporte;
        series.push(saldo);
    }
    const juros = saldo - investido;

    document.getElementById('simInvestido').textContent = formatMoney(investido);
    document.getElementById('simJuros').textContent = formatMoney(juros);
    document.getElementById('simFinal').textContent = formatMoney(saldo);

    const sampledLabels = [];
    const sampledData = [];
    const step = Math.max(1, Math.floor(series.length / 24));
    for (let i = 0; i < series.length; i += step) {
        sampledLabels.push(i === 0 ? 'Início' : 'Mês ' + i);
        sampledData.push(Math.round(series[i]));
    }

    chartDefaults();
    destroyChart('simChart');
    const ctx = document.getElementById('simChart');
    if (ctx) {
        chartInstances['simChart'] = new Chart(ctx, {
            type: 'line',
            data: {
                labels: sampledLabels,
                datasets: [{
                    label: 'Patrimônio projetado',
                    data: sampledData,
                    borderColor: '#38BDF8',
                    backgroundColor: createAreaGradient(ctx, 'rgba(56, 189, 248, 0.30)', 'rgba(56, 189, 248, 0.0)'),
                    tension: 0.38,
                    fill: true,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    borderWidth: 2.5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { display: false }, tooltip: getChartTooltipOptions() },
                scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } } }
            }
        });
    }
}

function calcularEmprestimo() {
    const valor = parseFloat(document.getElementById('loanValor')?.value) || 0;
    const taxaMensal = (parseFloat(document.getElementById('loanTaxa')?.value) || 0) / 100;
    const n = parseInt(document.getElementById('loanParcelas')?.value) || 1;
    const parcela = taxaMensal === 0 ? valor / n : (valor * taxaMensal) / (1 - Math.pow(1 + taxaMensal, -n));
    const totalPago = parcela * n;
    const totalJuros = totalPago - valor;

    document.getElementById('loanParcela').textContent = formatMoney(parcela);
    document.getElementById('loanJuros').textContent = formatMoney(totalJuros);
    document.getElementById('loanTotal').textContent = formatMoney(totalPago);
}

function calcularFIRE() {
    const gastoMensal = parseFloat(document.getElementById('fireGastoMensal')?.value) || 0;
    const patrimonioAtual = parseFloat(document.getElementById('firePatrimonioAtual')?.value) || 0;
    const aporteMensal = parseFloat(document.getElementById('fireAporteMensal')?.value) || 0;
    const taxaReal = (parseFloat(document.getElementById('fireTaxaReal')?.value) || 6) / 100;

    const numeroFire = gastoMensal * 12 * 25; // Regra dos 4%
    const taxaMensal = Math.pow(1 + taxaReal, 1 / 12) - 1;

    let pat = patrimonioAtual;
    let meses = 0;
    while (pat < numeroFire && meses < 600) {
        pat = pat * (1 + taxaMensal) + aporteMensal;
        meses++;
    }

    const anos = Math.floor(meses / 12);
    const remMeses = meses % 12;
    document.getElementById('fireNumeroAlvo').textContent = formatMoney(numeroFire);
    document.getElementById('fireTempoAnos').textContent = pat >= numeroFire ? `${anos}a ${remMeses}m` : '> 50 anos';
    document.getElementById('fireRendaPassivaAlvo').textContent = formatMoney(gastoMensal);
}

/* ---------- MODALS: BANK / OPEN FINANCE ---------- */
function onBankInstitutionChange() {
    const sel = document.getElementById('bankInstitution');
    const wrap = document.getElementById('bankCustomInstitutionWrap');
    const input = document.getElementById('bankCustomInstitution');
    if (!sel || !wrap) return;
    const isCustom = sel.value === '__custom__';
    wrap.style.display = isCustom ? 'block' : 'none';
    if (isCustom && input) input.focus();
}

/* ---------- FORMATAÇÃO GUIADA DE AGÊNCIA / CONTA NO MODAL DE BANCO ---------- */
let bankAccountMasksBound = false;

function formatAgencyDigits(raw) {
    return String(raw || '').replace(/\D/g, '').slice(0, 5);
}

function formatAccountWithDigit(raw) {
    const clean = String(raw || '').toUpperCase().replace(/[^0-9X]/g, '').slice(0, 12);
    if (clean.length <= 1) return clean;
    return `${clean.slice(0, -1)}-${clean.slice(-1)}`;
}

function buildFormattedBankAccountLabel() {
    const type = document.getElementById('bankAccountType')?.value || 'Conta Corrente';
    const isCard = type === 'Cartão de Crédito';
    if (isCard) {
        const cardName = document.getElementById('bankCardNameInput')?.value.trim() || '';
        const last4 = String(document.getElementById('bankCardLast4Input')?.value || '').replace(/\D/g, '').slice(0, 4);
        if (cardName && last4) return `${cardName} • Final ${last4}`;
        if (cardName) return cardName;
        if (last4) return `Cartão • Final ${last4}`;
        return 'Cartão de Crédito';
    }
    const ag = formatAgencyDigits(document.getElementById('bankAgencyInput')?.value || '');
    const acc = formatAccountWithDigit(document.getElementById('bankAccountInput')?.value || '');
    const prefix = type === 'Conta Poupança' ? 'CP' : (type === 'Conta PJ' ? 'PJ' : 'CC');
    if (ag && acc) return `Ag ${ag} • ${prefix} ${acc}`;
    if (ag) return `Ag ${ag}`;
    if (acc) return `${prefix} ${acc}`;
    return '';
}

function syncBankAccountPreview() {
    const formatted = buildFormattedBankAccountLabel();
    const hiddenEl = document.getElementById('bankAgencyAccount');
    const prevVal = document.getElementById('bankAgencyAccountPreviewVal');
    if (hiddenEl) hiddenEl.value = formatted;
    if (prevVal) {
        const isCard = document.getElementById('bankAccountType')?.value === 'Cartão de Crédito';
        prevVal.textContent = formatted || (isCard ? 'Cartão • Final 4821' : 'Ag 0001 • CC 55006-4');
    }
}

function onBankAccountTypeChange() {
    const isCard = document.getElementById('bankAccountType')?.value === 'Cartão de Crédito';
    const stdRow = document.getElementById('bankStandardAcctRow');
    const cardRow = document.getElementById('bankCardAcctRow');
    if (stdRow) stdRow.style.display = isCard ? 'none' : '';
    if (cardRow) cardRow.style.display = isCard ? '' : 'none';
    syncBankAccountPreview();
}

function onBankMethodChange() {
    const method = document.getElementById('bankMethod')?.value || '';
    const isEdit = !!document.getElementById('bankId')?.value;
    const shortcut = document.getElementById('bankPluggyShortcut');
    if (shortcut) {
        shortcut.style.display = (!isEdit && /pluggy/i.test(method)) ? 'flex' : 'none';
    }
}

function populateBankAccountInputsFromSaved(rawText, accountType) {
    const agEl = document.getElementById('bankAgencyInput');
    const accEl = document.getElementById('bankAccountInput');
    const cardNameEl = document.getElementById('bankCardNameInput');
    const cardLast4El = document.getElementById('bankCardLast4Input');
    if (agEl) agEl.value = '';
    if (accEl) accEl.value = '';
    if (cardNameEl) cardNameEl.value = '';
    if (cardLast4El) cardLast4El.value = '';

    const txt = String(rawText || '').trim();
    if (accountType === 'Cartão de Crédito') {
        const last4Match = txt.match(/final\s*(\d{4})/i) || txt.match(/(\d{4})$/);
        const cleanedName = txt.replace(/[•·-]?\s*final\s*\d{4}/i, '').trim();
        if (cardNameEl) cardNameEl.value = cleanedName || txt;
        if (cardLast4El && last4Match) cardLast4El.value = last4Match[1];
    } else if (txt) {
        // Aceita formatos como "Ag 9107 • CC 55006-4", "9107 55006-4", "2963 030824005", "0001 / 12345-6"
        const explicitMatch = txt.match(/ag[eê]ncia?\s*[:.]?\s*(\d{3,5})\D+(?:cc|cp|pj|conta)?\s*[:.]?\s*([0-9xX-]{2,14})/i)
            || txt.match(/^\s*(\d{3,5})[\s/•·-]+([0-9xX-]{3,14})\s*$/);
        if (explicitMatch) {
            if (agEl) agEl.value = formatAgencyDigits(explicitMatch[1]);
            if (accEl) accEl.value = formatAccountWithDigit(explicitMatch[2]);
        } else {
            const digitsOnly = txt.replace(/[^0-9xX-]/g, '');
            if (digitsOnly.length >= 3 && accEl) {
                accEl.value = formatAccountWithDigit(digitsOnly);
            }
        }
    }
    onBankAccountTypeChange();
    if (txt && !buildFormattedBankAccountLabel()) {
        const hiddenEl = document.getElementById('bankAgencyAccount');
        const prevVal = document.getElementById('bankAgencyAccountPreviewVal');
        if (hiddenEl) hiddenEl.value = txt;
        if (prevVal) prevVal.textContent = txt;
    }
}

function initBankAccountMasks() {
    if (bankAccountMasksBound) return;
    bankAccountMasksBound = true;
    const agEl = document.getElementById('bankAgencyInput');
    const accEl = document.getElementById('bankAccountInput');
    const cardNameEl = document.getElementById('bankCardNameInput');
    const cardLast4El = document.getElementById('bankCardLast4Input');

    if (agEl) {
        agEl.addEventListener('input', () => {
            agEl.value = formatAgencyDigits(agEl.value);
            syncBankAccountPreview();
        });
    }
    if (accEl) {
        accEl.addEventListener('input', () => {
            accEl.value = formatAccountWithDigit(accEl.value);
            syncBankAccountPreview();
        });
    }
    if (cardNameEl) {
        cardNameEl.addEventListener('input', syncBankAccountPreview);
    }
    if (cardLast4El) {
        cardLast4El.addEventListener('input', () => {
            cardLast4El.value = cardLast4El.value.replace(/\D/g, '').slice(0, 4);
            syncBankAccountPreview();
        });
    }
}

async function openBankModal(editId) {
    initBankAccountMasks();
    document.getElementById('bankModal').classList.add('open');
    document.getElementById('bankId').value = editId || '';
    const instSelect = document.getElementById('bankInstitution');
    const customInput = document.getElementById('bankCustomInstitution');

    if (editId) {
        const banks = await loadBanks();
        const b = banks.find(x => x.id === editId);
        if (b) {
            document.getElementById('bankModalTitle').textContent = 'Configurar Conexão API — ' + b.instituicao;
            const hasOption = [...instSelect.options].some(opt => opt.value === b.instituicao);
            if (hasOption) {
                instSelect.value = b.instituicao;
                if (customInput) customInput.value = '';
            } else {
                instSelect.value = '__custom__';
                if (customInput) customInput.value = b.instituicao || '';
            }
            onBankInstitutionChange();
            document.getElementById('bankAccountType').value = b.tipoConta;
            document.getElementById('bankMethod').value = b.metodo;
            populateBankAccountInputsFromSaved(b.agenciaConta || '', b.tipoConta);
            document.getElementById('bankBalance').value = b.saldo ?? 0;
            document.getElementById('bankApiKey').value = b.apiKey || '';
            document.getElementById('bankAutoSync').checked = b.autoSync !== false;
            onBankMethodChange();
        }
    } else {
        document.getElementById('bankModalTitle').textContent = 'Conectar Instituição Bancária (API)';
        instSelect.value = 'Nubank';
        if (customInput) customInput.value = '';
        onBankInstitutionChange();
        document.getElementById('bankAccountType').value = 'Conta Corrente';
        document.getElementById('bankMethod').value = 'Open Finance (Pluggy OAuth2)';
        populateBankAccountInputsFromSaved('', 'Conta Corrente');
        document.getElementById('bankBalance').value = '';
        document.getElementById('bankApiKey').value = '';
        document.getElementById('bankAutoSync').checked = true;
        onBankMethodChange();
    }
}

function closeBankModal() {
    document.getElementById('bankModal').classList.remove('open');
}

async function saveBankConnection() {
    const id = document.getElementById('bankId').value;
    const rawInst = document.getElementById('bankInstitution').value;
    const customInst = document.getElementById('bankCustomInstitution')?.value.trim() || '';
    const instituicao = rawInst === '__custom__' ? customInst : rawInst;
    if (!instituicao) {
        showToast('Digite o nome da instituição financeira.', 'warning');
        return;
    }
    const tipoConta = document.getElementById('bankAccountType').value;
    const metodo = document.getElementById('bankMethod').value;
    const formattedAcct = buildFormattedBankAccountLabel();
    const fallbackSaved = document.getElementById('bankAgencyAccount').value.trim();
    const agenciaConta = formattedAcct || fallbackSaved || (tipoConta === 'Cartão de Crédito' ? 'Cartão de Crédito' : 'Ag 0001 • Conta API');
    const saldo = roundCents(parseFloat(document.getElementById('bankBalance').value) || 0);
    const apiKey = document.getElementById('bankApiKey').value.trim() || ('of_' + Math.random().toString(36).slice(2, 10));
    const autoSync = document.getElementById('bankAutoSync').checked;

    const payload = {
        instituicao,
        tipoConta,
        metodo,
        agenciaConta,
        saldo,
        apiKey,
        autoSync,
        status: 'Conectada',
        lastSync: new Date().toISOString()
    };
    if (id) payload.id = id;

    await upsertDoc('banks', payload);

    closeBankModal();
    appendApiLog(`Conta salva [${instituicao} | ${metodo}]`, 'ok');
    invalidateAndRefreshCurrent();
    showToast(`${instituicao} conectada com sucesso!`, 'success');
}

function deleteBankConnection(id) {
    showConfirm('Desconectar esta instituição bancária? O histórico de transações será mantido.', async () => {
        await removeDoc('banks', id);
        appendApiLog(`DELETE /open-finance/connections/${id} -> 204 No Content`, 'warn');
        invalidateAndRefreshCurrent();
        showToast('Instituição desconectada.', 'info');
    });
}

/* ---------- MODALS: TRANSACTION ---------- */
async function populateTransactionBankSelect(selectedBank) {
    const sel = document.getElementById('tConta');
    if (!sel) return;
    const banks = await loadBanks();
    const options = banks.map(b => `<option value="${esc(b.instituicao)}">${esc(b.instituicao)} (${esc(b.tipoConta)})</option>`);
    options.push('<option value="Carteira / Dinheiro">Carteira / Dinheiro</option>');
    sel.innerHTML = options.join('');
    if (selectedBank) sel.value = selectedBank;
}

const TX_PRESETS = {
    receita: [
        { icon: '💼', label: 'Salário', desc: 'Salário Mensal', cat: 'Salário', cls: 'Ativa', rec: 'Mensal' },
        { icon: '⚡', label: 'Freela / Extra', desc: 'Renda Extra / Freelance', cat: 'Freelance / Consultoria', cls: 'Ativa', rec: 'Única' },
        { icon: '📈', label: 'Rendimento', desc: 'Rendimento / Dividendos', cat: 'Rendimentos Renda Fixa', cls: 'Passiva', rec: 'Mensal' }
    ],
    despesa: [
        { icon: '🛒', label: 'Mercado', desc: 'Supermercado', cat: 'Alimentação', cls: '', rec: 'Única' },
        { icon: '🏠', label: 'Aluguel / Casa', desc: 'Aluguel / Moradia', cat: 'Moradia', cls: '', rec: 'Mensal' },
        { icon: '💡', label: 'Contas (Luz/Net)', desc: 'Energia / Internet', cat: 'Utilidades', cls: '', rec: 'Mensal' },
        { icon: '🚗', label: 'Transporte', desc: 'Transporte / Combustível', cat: 'Transporte', cls: '', rec: 'Única' },
        { icon: '🍔', label: 'Delivery / Lazer', desc: 'Restaurante / Lazer', cat: 'Lazer', cls: '', rec: 'Única' }
    ]
};

function renderTxPresetChips(type) {
    const wrap = document.getElementById('txPresetChips');
    if (!wrap) return;
    const list = TX_PRESETS[type] || TX_PRESETS.despesa;
    wrap.innerHTML = '';
    list.forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'preset-chip';
        btn.textContent = `${p.icon} ${p.label}`;
        btn.onclick = () => applyTxPreset(p);
        wrap.appendChild(btn);
    });
}

/* ---------- MÁSCARA DE MOEDA BRL NO FORMULÁRIO DE LANÇAMENTO ---------- */
let txMoneyMaskBound = false;
function setTxMoneyInputValue(val) {
    const hiddenEl = document.getElementById('tValor');
    const dispEl = document.getElementById('tValorDisplay');
    const num = parseFloat(String(val ?? '').replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) {
        if (hiddenEl) hiddenEl.value = '';
        if (dispEl) dispEl.value = '';
        return;
    }
    const clean = roundCents(num);
    if (hiddenEl) hiddenEl.value = clean.toFixed(2);
    if (dispEl) {
        dispEl.value = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(clean);
    }
}

function initTxCurrencyMask() {
    if (txMoneyMaskBound) return;
    const dispEl = document.getElementById('tValorDisplay');
    const hiddenEl = document.getElementById('tValor');
    if (!dispEl || !hiddenEl) return;
    txMoneyMaskBound = true;

    dispEl.addEventListener('input', () => {
        const digits = dispEl.value.replace(/\D/g, '');
        if (!digits) {
            hiddenEl.value = '';
            dispEl.value = '';
            return;
        }
        const cents = parseInt(digits.slice(0, 12), 10) || 0;
        const reais = cents / 100;
        hiddenEl.value = reais.toFixed(2);
        dispEl.value = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(reais);
    });
}

function applyTxPreset(preset) {
    const descEl = document.getElementById('tDescricao');
    const catEl = document.getElementById('tCategoria');
    const clsEl = document.getElementById('tClassificacao');
    const recEl = document.getElementById('tRecorrencia');
    const valEl = document.getElementById('tValorDisplay') || document.getElementById('tValor');
    if (descEl) descEl.value = preset.desc;
    if (catEl) catEl.value = preset.cat;
    if (clsEl && preset.cls) clsEl.value = preset.cls;
    if (recEl && preset.rec) recEl.value = preset.rec;
    updateTxRecurringHint(false);
    if (valEl) valEl.focus();
}

function toggleTxAdvancedFields(forceOpen) {
    const box = document.getElementById('txAdvancedFields');
    const btn = document.getElementById('txMoreOptionsBtn');
    if (!box || !btn) return;
    const isSimple = userPrefs.experienceMode !== 'advanced';
    if (!isSimple) {
        box.style.display = 'block';
        btn.style.display = 'none';
        return;
    }
    const open = typeof forceOpen === 'boolean' ? forceOpen : box.style.display === 'none';
    box.style.display = open ? 'block' : 'none';
    btn.style.display = 'flex';
    btn.innerHTML = open
        ? '<i class="fa-solid fa-chevron-up"></i> Ocultar opções extras'
        : '<i class="fa-solid fa-sliders"></i> Mais opções (conta, recorrência, pagamento, status)';
}

let txStatusManuallyEdited = false;

function onTransactionStatusManualChange() {
    txStatusManuallyEdited = true;
}

function onTransactionDateChange() {
    const dateVal = document.getElementById('tData')?.value || '';
    const stEl = document.getElementById('tStatus');
    if (!stEl || txStatusManuallyEdited) {
        updateTxRecurringHint(!!document.getElementById('transactionParentRecurringId')?.value);
        return;
    }
    stEl.value = isFutureDateIso(dateVal) ? 'Pendente' : 'Confirmado';
    updateTxRecurringHint(!!document.getElementById('transactionParentRecurringId')?.value);
}

function updateTxRecurringHint(isVirtualOverride = false) {
    const hint = document.getElementById('txRecurringHint');
    if (!hint) return;
    const cat = document.getElementById('tCategoria')?.value || '';
    const rec = document.getElementById('tRecorrencia')?.value || 'Única';
    const tipo = document.querySelector('#typeToggle input:checked')?.value || 'receita';
    const dateVal = document.getElementById('tData')?.value || '';
    const isFuture = isFutureDateIso(dateVal);

    if (isVirtualOverride) {
        hint.style.display = 'flex';
        hint.innerHTML = '<i class="fa-solid fa-calendar-check"></i><span><strong>Ajuste mensal:</strong> você está editando apenas este mês (útil quando o salário varia). Os próximos meses continuam com o valor padrão.</span>';
    } else if (isFuture) {
        hint.style.display = 'flex';
        hint.innerHTML = '<i class="fa-solid fa-clock" style="color:var(--warning);"></i><span><strong>Data futura:</strong> este lançamento será salvo como <strong>Pendente</strong> até o dia chegar (quando poderá ser confirmado).</span>';
    } else if (tipo === 'receita' && (cat === 'Salário' || rec === 'Mensal')) {
        hint.style.display = 'flex';
        hint.innerHTML = '<i class="fa-solid fa-repeat"></i><span><strong>Salário / Renda Mensal:</strong> entra automaticamente como <strong>Confirmado</strong> no dia do recebimento todo mês (e como <em>Pendente</em> antes da data).</span>';
    } else {
        hint.style.display = 'none';
    }
}

function onTransactionCategoryChange() {
    const cat = document.getElementById('tCategoria')?.value || '';
    const tipo = document.querySelector('#typeToggle input:checked')?.value || 'receita';
    const ignEl = document.getElementById('tIgnoreTotals');
    if (ignEl) {
        if (cat === 'Transferência Interna') ignEl.checked = true;
    }
    const isEditing = !!document.getElementById('transactionId')?.value || !!document.getElementById('transactionParentRecurringId')?.value;
    if (!isEditing && tipo === 'receita' && cat === 'Salário') {
        const recEl = document.getElementById('tRecorrencia');
        const stEl = document.getElementById('tStatus');
        const dateVal = document.getElementById('tData')?.value || '';
        if (recEl) recEl.value = 'Mensal';
        if (stEl && !txStatusManuallyEdited) stEl.value = isFutureDateIso(dateVal) ? 'Pendente' : 'Confirmado';
    }
    updateTxRecurringHint(!!document.getElementById('transactionParentRecurringId')?.value);
}

function onTransactionIgnoreTotalsChange() {
    const ignEl = document.getElementById('tIgnoreTotals');
    const catEl = document.getElementById('tCategoria');
    if (ignEl && catEl && ignEl.checked) {
        catEl.value = 'Transferência Interna';
    }
}

let editingTxOriginalMeta = null;

async function openTransactionModal(type, editId, editData) {
    txStatusManuallyEdited = !!editId;
    editingTxOriginalMeta = editData ? { source: editData.source, pluggyTxId: editData.pluggyTxId } : null;
    document.getElementById('transactionModal').classList.add('open');
    const isVirtual = !!(editData && editData.virtual);
    document.getElementById('transactionId').value = (!isVirtual && editId) ? editId : '';
    document.getElementById('transactionParentRecurringId').value = isVirtual ? (editData.parentRecurringId || '') : (editData?.parentRecurringId || '');
    initTxCurrencyMask();
    document.getElementById('tDescricao').value = editData ? editData.descricao : '';
    setTxMoneyInputValue(editData ? editData.valor : '');
    const resolvedDate = editData ? editData.data : getTodayIsoDate();
    document.getElementById('tData').value = resolvedDate;
    const horaEl = document.getElementById('tHora');
    if (horaEl) horaEl.value = editData ? normalizeTimeHHMM(editData.hora) : getCurrentTimeHHMM();

    const resolvedType = type || (editData ? editData.tipo : 'receita');
    const defaultCat = resolvedType === 'despesa' ? 'Alimentação' : 'Salário';
    document.getElementById('tCategoria').value = editData ? (editData.categoria || defaultCat) : defaultCat;
    const ignEl = document.getElementById('tIgnoreTotals');
    if (ignEl) ignEl.checked = !!(editData && isInternalTransfer(editData));
    const remEl = document.getElementById('tRememberCategoryRule');
    if (remEl) remEl.checked = false;
    document.getElementById('tClassificacao').value = editData ? (editData.classificacao || 'Ativa') : 'Ativa';
    document.getElementById('tMetodo').value = editData ? (editData.metodo || 'PIX') : 'PIX';
    const defaultRec = isVirtual ? 'Única' : (editData ? (editData.recorrencia || 'Única') : (resolvedType === 'receita' ? 'Mensal' : 'Única'));
    document.getElementById('tRecorrencia').value = defaultRec;
    const defaultStatus = editData ? (editData.status || 'Confirmado') : (isFutureDateIso(resolvedDate) ? 'Pendente' : 'Confirmado');
    document.getElementById('tStatus').value = defaultStatus;

    await populateTransactionBankSelect(editData ? editData.conta : '');
    document.getElementById('transactionModalTitle').textContent = (editId || isVirtual)
        ? `Editar ${resolvedType === 'receita' ? 'Entrada' : 'Gasto'}`
        : (resolvedType === 'receita' ? 'Nova Entrada (Receita)' : resolvedType === 'despesa' ? 'Novo Gasto (Despesa)' : 'Novo Lançamento');
    setTransactionType(resolvedType);
    toggleTxAdvancedFields(!!(editId || isVirtual));
    updateTxRecurringHint(isVirtual);
}

function closeTransactionModal() {
    document.getElementById('transactionModal').classList.remove('open');
}

const INCOME_ONLY_CATEGORIES = ['Salário', 'Pró-labore / PJ', 'Freelance / Consultoria', 'Dividendos / JCP', 'Aluguéis / FIIs', 'Rendimentos Renda Fixa'];

function setTransactionType(type) {
    const labels = document.querySelectorAll('#typeToggle label');
    labels.forEach(l => l.classList.remove('checked'));
    const idx = type === 'receita' ? 0 : 1;
    if (labels[idx]) {
        labels[idx].classList.add('checked');
        labels[idx].querySelector('input').checked = true;
    }
    const clsWrap = document.getElementById('tClassificacaoWrap');
    if (clsWrap) clsWrap.style.display = type === 'receita' ? 'block' : 'none';
    const catEl = document.getElementById('tCategoria');
    const descVal = document.getElementById('tDescricao')?.value || '';
    if (catEl && type === 'despesa' && INCOME_ONLY_CATEGORIES.includes(catEl.value)) {
        catEl.value = autoCategorize(descVal, 'despesa').cat;
    } else if (catEl && type === 'receita' && !INCOME_ONLY_CATEGORIES.includes(catEl.value) && catEl.value !== 'Transferência Interna' && catEl.value !== 'Outros') {
        catEl.value = autoCategorize(descVal, 'receita').cat;
    }
    renderTxPresetChips(type);
    updateTxRecurringHint(!!document.getElementById('transactionParentRecurringId')?.value);
}

async function saveTransaction() {
    if (_core.clearFormErrors) _core.clearFormErrors('transactionModal');
    const rawId = document.getElementById('transactionId').value;
    const parentRecurringId = document.getElementById('transactionParentRecurringId')?.value || '';
    const id = rawId && !rawId.startsWith('virt_') ? rawId : '';
    const descricao = document.getElementById('tDescricao').value.trim();
    const rawValor = parseFloat(String(document.getElementById('tValor').value || '').replace(',', '.'));
    const valor = roundCents(rawValor);
    const data = document.getElementById('tData').value;
    const hora = normalizeTimeHHMM(document.getElementById('tHora')?.value || '');
    const categoria = document.getElementById('tCategoria').value;
    const classificacao = document.getElementById('tClassificacao').value;
    const conta = document.getElementById('tConta').value;
    const metodo = document.getElementById('tMetodo').value;
    const recorrencia = document.getElementById('tRecorrencia').value;
    let status = document.getElementById('tStatus').value;
    const tipo = document.querySelector('#typeToggle input:checked')?.value || 'receita';

    let hasErr = false;
    if (!descricao) {
        if (_core.setFieldError) _core.setFieldError('tDescricao', 'Informe uma descrição para o lançamento.');
        hasErr = true;
    }
    if (!Number.isFinite(rawValor) || valor <= 0) {
        if (_core.setFieldError) _core.setFieldError('tValorDisplay', 'Informe um valor maior que R$ 0,00.');
        hasErr = true;
    }
    if (!data || (_core.isValidIsoDate && !_core.isValidIsoDate(data))) {
        if (_core.setFieldError) _core.setFieldError('tData', 'Informe uma data válida.');
        hasErr = true;
    }
    if (hasErr) {
        if (_core.focusFirstInvalid) _core.focusFirstInvalid('transactionModal');
        showToast('Revise os campos destacados em vermelho.', 'warning');
        return;
    }

    // Novo lançamento com data futura entra automaticamente como Pendente (a menos que o usuário tenha forçado manualmente)
    if (!id && !txStatusManuallyEdited && isFutureDateIso(data)) {
        status = 'Pendente';
    }

    const ignorarNosTotais = !!(document.getElementById('tIgnoreTotals')?.checked || categoria === 'Transferência Interna');
    const finalCategoria = ignorarNosTotais ? 'Transferência Interna' : categoria;

    const payload = {
        descricao: descricao.slice(0, 175),
        valor,
        data,
        hora,
        categoria: finalCategoria,
        classificacao: tipo === 'receita' ? classificacao : '',
        conta,
        metodo,
        recorrencia,
        status,
        tipo,
        ignorarNosTotais,
        source: (id && editingTxOriginalMeta?.source) ? editingTxOriginalMeta.source : 'Manual',
        meta: {
            ...(editingTxOriginalMeta?.meta || {}),
            accountId: editingTxOriginalMeta?.meta?.accountId || editingTxOriginalMeta?.pluggyAccountId || '',
            accountType: editingTxOriginalMeta?.meta?.accountType || editingTxOriginalMeta?.pluggyAccountType || '',
            billId: editingTxOriginalMeta?.meta?.billId || editingTxOriginalMeta?.billId || '',
            userEditedIgnore: true
        }
    };
    if (id && editingTxOriginalMeta?.pluggyTxId) payload.pluggyTxId = editingTxOriginalMeta.pluggyTxId;
    if (id && editingTxOriginalMeta?.createdAt) payload.createdAt = editingTxOriginalMeta.createdAt;
    if (parentRecurringId) payload.parentRecurringId = parentRecurringId;
    if (id) payload.id = id;

    await upsertDoc('transactions', payload, { replace: !!id });

    let learnedExtraMsg = '';
    const rememberRule = !!document.getElementById('tRememberCategoryRule')?.checked;
    if (rememberRule && !ignorarNosTotais) {
        const pattern = saveLearnedCategoryRule(descricao, finalCategoria, tipo);
        if (pattern) {
            const retroCount = await applyLearnedRuleRetroactively(pattern, finalCategoria, tipo);
            learnedExtraMsg = retroCount > 0
                ? ` Regra "${pattern}" salva e aplicada a mais ${retroCount} lançamento(s)!`
                : ` Regra "${pattern}" → ${finalCategoria} aprendida para futuros lançamentos!`;
        }
    }

    closeTransactionModal();
    invalidateAndRefreshCurrent();
    showToast(
        (ignorarNosTotais
            ? 'Salvo como Transferência Interna (não soma nas receitas/despesas).'
            : (parentRecurringId ? 'Valor deste mês ajustado com sucesso!' : 'Lançamento salvo com sucesso!')) + learnedExtraMsg,
        'success'
    );
}

/* ---------- TERMÔMETRO DIÁRIO, INSIGHTS PROATIVOS & RADAR DE ASSINATURAS ---------- */
let latestFinancialSnapshot = null;

function setSavingsTargetPct(pct) {
    userPrefs.savingsTargetPct = Number(pct) || 0;
    persistPrefs();
    invalidateAndRefreshCurrent();
}

function renderSafeToSpendAndInsights(allTransactions, banks, monthTxs, monthConfirmed, totalIncome, totalExpense, bankTotal) {
    const pct = typeof userPrefs.savingsTargetPct === 'number' ? userPrefs.savingsTargetPct : 20;
    document.querySelectorAll('#safeGoalPills .safe-goal-pill').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.pct) === pct);
    });

    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const now = new Date();
    const isCurrentMonth = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
    const isPastMonth = selectedYear < now.getFullYear() || (selectedYear === now.getFullYear() && selectedMonth < now.getMonth());
    const dayOfMonth = isCurrentMonth ? Math.max(1, now.getDate()) : (isPastMonth ? daysInMonth : 1);
    const remainingDays = isCurrentMonth ? Math.max(1, daysInMonth - now.getDate() + 1) : (isPastMonth ? 1 : daysInMonth);

    const pendingIncome = monthTxs.filter(t => t.tipo === 'receita' && t.status === 'Pendente' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const pendingExpense = monthTxs.filter(t => t.tipo === 'despesa' && t.status === 'Pendente' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);

    const expectedIncome = totalIncome + pendingIncome;
    const baseBudget = expectedIncome > 0 ? expectedIncome : bankTotal;
    const savingsReserve = expectedIncome > 0 ? (expectedIncome * (pct / 100)) : 0;
    const remainingBudget = baseBudget - totalExpense - pendingExpense - savingsReserve;
    const dailyAllowance = remainingBudget / remainingDays;

    const currentDailyPace = totalExpense / dayOfMonth;
    const projectedMonthExpense = currentDailyPace * daysInMonth;
    const projectedBalance = (expectedIncome > 0 ? expectedIncome : baseBudget) - Math.max(projectedMonthExpense, totalExpense + pendingExpense);

    const dailyValEl = document.getElementById('safeDailyVal');
    const dailySubEl = document.getElementById('safeDailySub');
    const projEl = document.getElementById('safeMonthProjection');

    if (dailyValEl) {
        dailyValEl.textContent = dailyAllowance >= 0 ? `${formatMoney(dailyAllowance)}/dia` : `Estourado (${formatMoney(Math.abs(remainingBudget))})`;
        dailyValEl.classList.toggle('danger', dailyAllowance < 0);
    }
    if (dailySubEl) {
        if (baseBudget <= 0) {
            dailySubEl.textContent = 'Cadastre sua renda ou conecte seu banco para calcular seu limite diário.';
        } else if (isPastMonth) {
            dailySubEl.textContent = `Mês encerrado · Sobrou ${formatMoney(totalIncome - totalExpense)} após despesas.`;
        } else {
            dailySubEl.textContent = `Faltam ${remainingDays} dia(s) · Disponível: ${formatMoney(Math.max(0, remainingBudget))}${pct > 0 ? ` (guardando ${pct}%)` : ''}${pendingExpense > 0 ? ` · ${formatMoney(pendingExpense)} pendentes` : ''}`;
        }
    }
    if (projEl) {
        projEl.textContent = projectedBalance >= 0 ? `+ ${formatMoney(projectedBalance)}` : `- ${formatMoney(Math.abs(projectedBalance))}`;
        projEl.style.color = projectedBalance >= 0 ? 'var(--success)' : 'var(--error)';
    }

    // Insights proativos (comparativo com mês anterior + top 3 gastos)
    const prevDate = new Date(selectedYear, selectedMonth - 1, 1);
    const prevConfirmed = getMonthTransactions(allTransactions, prevDate.getFullYear(), prevDate.getMonth())
        .filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));
    const prevExpenseTotal = prevConfirmed.filter(t => t.tipo === 'despesa').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);

    const curCatMap = {};
    const curIncomeCatMap = {};
    const prevCatMap = {};
    const isBillPayDesc = d => /pagamento de fatura|pagamento fatura|pgto fatura|pagto fatura/.test(normalizeStr(d));

    monthConfirmed.filter(t => t.tipo === 'despesa').forEach(t => {
        const rawCat = t.categoria || 'Outros';
        const c = INCOME_ONLY_CATEGORIES.includes(rawCat) ? autoCategorize(t.descricao, 'despesa').cat : rawCat;
        curCatMap[c] = (curCatMap[c] || 0) + (parseFloat(t.valor) || 0);
    });
    monthConfirmed.filter(t => t.tipo === 'receita').forEach(t => {
        const c = t.categoria || 'Outros';
        curIncomeCatMap[c] = (curIncomeCatMap[c] || 0) + (parseFloat(t.valor) || 0);
    });
    prevConfirmed.filter(t => t.tipo === 'despesa').forEach(t => {
        const rawCat = t.categoria || 'Outros';
        const c = INCOME_ONLY_CATEGORIES.includes(rawCat) ? autoCategorize(t.descricao, 'despesa').cat : rawCat;
        prevCatMap[c] = (prevCatMap[c] || 0) + (parseFloat(t.valor) || 0);
    });

    const insights = [];
    if (prevExpenseTotal > 0 && totalExpense > 0) {
        const diffPct = ((totalExpense - prevExpenseTotal) / prevExpenseTotal) * 100;
        const up = diffPct > 0;
        insights.push({
            icon: up ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down',
            color: up ? 'var(--warning)' : 'var(--success)',
            html: `Gastos acumulados estão <strong>${up ? '+' : ''}${diffPct.toFixed(0)}%</strong> em relação ao mês passado (${formatMoney(prevExpenseTotal)}).`
        });
    }

    // Maior categoria em alta vs mês passado
    let topJumpCat = '', topJumpDiff = 0;
    Object.entries(curCatMap).forEach(([cat, val]) => {
        const prev = prevCatMap[cat] || 0;
        const diff = val - prev;
        if (prev > 0 && diff > topJumpDiff && diff >= 30) {
            topJumpDiff = diff;
            topJumpCat = cat;
        }
    });
    if (topJumpCat) {
        insights.push({
            icon: 'fa-fire-flame-curved',
            color: 'var(--error)',
            html: `<strong>${esc(topJumpCat)}</strong> subiu <strong>+${formatMoney(topJumpDiff)}</strong> comparado ao mês passado.`
        });
    }

    // Top maiores gastos reais do mês (exclui pagamento de fatura para não esconder compras reais)
    const realExpensesSorted = [...monthConfirmed.filter(t => t.tipo === 'despesa' && !isBillPayDesc(t.descricao))]
        .sort((a, b) => (parseFloat(b.valor) || 0) - (parseFloat(a.valor) || 0));
    const fallbackSorted = realExpensesSorted.length
        ? realExpensesSorted
        : [...monthConfirmed.filter(t => t.tipo === 'despesa')].sort((a, b) => (parseFloat(b.valor) || 0) - (parseFloat(a.valor) || 0));
    const top3 = fallbackSorted.slice(0, 3);
    if (top3.length) {
        const summaryTop = top3.map(t => `${esc(t.descricao.slice(0, 22))} (${formatMoney(t.valor)})`).join(' · ');
        insights.push({
            icon: 'fa-ranking-star',
            color: 'var(--accent)',
            html: `<strong>Maiores gastos:</strong> ${summaryTop}`
        });
    } else {
        insights.push({
            icon: 'fa-sparkles',
            color: 'var(--accent)',
            html: 'Sincronize seus bancos ou adicione seus gastos para receber alertas e previsões automáticas.'
        });
    }

    const listEl = document.getElementById('proactiveInsightsList');
    if (listEl) {
        listEl.innerHTML = insights.map(ins =>
            `<div class="insight-row"><i class="fa-solid ${ins.icon}" style="color:${ins.color};"></i><span>${ins.html}</span></div>`
        ).join('');
    }

    // Guarda snapshot atualizado para o Aureon Copilot responder perguntas com exatidão
    latestFinancialSnapshot = {
        period: `${getMonthName(selectedMonth)} de ${selectedYear}`,
        totalIncome,
        pendingIncome,
        totalExpense,
        pendingExpense,
        prevExpenseTotal,
        bankTotal,
        remainingDays,
        savingsTargetPct: pct,
        remainingBudget,
        dailyAllowance,
        projectedMonthExpense,
        projectedBalance,
        byCategory: curCatMap,
        byIncomeCategory: curIncomeCatMap,
        prevByCategory: prevCatMap,
        topExpenses: fallbackSorted.slice(0, 8).map(t => ({
            descricao: t.descricao,
            valor: parseFloat(t.valor) || 0,
            data: t.data,
            hora: t.hora || '',
            conta: t.conta || 'Manual',
            categoria: INCOME_ONLY_CATEGORIES.includes(t.categoria) ? autoCategorize(t.descricao, 'despesa').cat : (t.categoria || 'Outros')
        })),
        monthTxs: monthConfirmed,
        monthAllTxs: monthTxs,
        allTxs: allTransactions,
        banks
    };
}

function detectSubscriptionsAndInstallments(allTransactions) {
    const expenses = allTransactions.filter(t => t.tipo === 'despesa' && !t.virtual && !isInternalTransfer(t));
    const installments = [];
    const seenInst = new Set();

    // 1. Detecta SOMENTE compras parceladas reais (nunca confunde datas DD/MM em débitos como "06/12"!)
    const monthExpenses = getMonthTransactions(expenses);
    monthExpenses.forEach(t => {
        const rawDesc = String(t.descricao || '');
        const normDesc = normalizeStr(rawDesc);
        // Débito em conta, PIX, boleto ou saque nunca é parcela de cartão
        if (/debito|visa electron|elo debito|maestro|pix |pix$|boleto|saque|tarifa|fatura/.test(normDesc)) return;

        // Exige padrão explícito de parcela: "PARC 06/06", "PARCELA 2/6" ou "(2/6)" (formato da Pluggy em cartão)
        const explicitMatch = rawDesc.match(/parc(?:ela)?\.?\s*0?(\d{1,2})\s*\/\s*0?(\d{1,2})/i)
            || (t.metodo === 'Cartão de Crédito' ? rawDesc.match(/\(0?(\d{1,2})\s*\/\s*0?(\d{1,2})\)/) : null);
        if (!explicitMatch) return;

        const cur = parseInt(explicitMatch[1], 10);
        const tot = parseInt(explicitMatch[2], 10);
        if (cur >= 1 && tot >= 2 && cur <= tot && tot <= 36) {
            const key = `${normDesc}|${Number(t.valor).toFixed(2)}`;
            if (seenInst.has(key)) return;
            seenInst.add(key);
            installments.push({
                kind: 'parcela',
                nome: rawDesc,
                conta: t.conta || 'Cartão',
                valor: parseFloat(t.valor) || 0,
                atual: cur,
                total: tot,
                restantes: tot - cur
            });
        }
    });

    // 2. Detecta assinaturas recorrentes (exclui pagamentos de fatura, transferências, débitos genéricos e parcelas)
    const subKeywords = /netflix|spotify|amazon prime|prime video|disney|hbo|max |globoplay|youtube|apple\.com|icloud|google one|chatgpt|openai|microsoft|adobe|canva|gympass|wellhub|smart fit|academia|vivo|claro|tim |oi fibra|internet|seguro|plano de saude|unimed|meli\+|clube|assinatura|telefonia|telecom/;
    const excludeFromSub = /pagamento de fatura|pagamento fatura|pgto fatura|pagto fatura|fatura cartao|fatura paga|quitacao|debito visa electron|compra no debito|saque|transferencia entre|parc\d|parc /;
    const merchantMonths = {};
    expenses.forEach(t => {
        const normDesc = normalizeStr(t.descricao || '');
        if (excludeFromSub.test(normDesc)) return;
        const pat = extractRulePattern(t.descricao);
        if (!pat || pat.length < 3) return;
        const ym = String(t.data || '').slice(0, 7);
        if (!merchantMonths[pat]) merchantMonths[pat] = { months: new Set(), sample: t, vals: [] };
        merchantMonths[pat].months.add(ym);
        merchantMonths[pat].vals.push(parseFloat(t.valor) || 0);
        if (String(t.data) > String(merchantMonths[pat].sample.data)) merchantMonths[pat].sample = t;
    });

    const subscriptions = [];
    const usedSubNames = new Set();
    Object.entries(merchantMonths).forEach(([pat, info]) => {
        const sample = info.sample;
        const avgVal = info.vals.reduce((a, b) => a + b, 0) / info.vals.length;
        const normSample = normalizeStr(sample.descricao || '');
        if (excludeFromSub.test(normSample)) return;
        const isKnownSub = subKeywords.test(normSample);
        const isMultiMonthSameVal = info.months.size >= 2 && info.vals.every(v => Math.abs(v - avgVal) <= Math.max(5, avgVal * 0.15));
        const isMarkedMonthly = sample.recorrencia === 'Mensal';
        if ((isKnownSub || isMultiMonthSameVal || isMarkedMonthly) && !usedSubNames.has(pat)) {
            usedSubNames.add(pat);
            subscriptions.push({
                kind: 'assinatura',
                nome: sample.descricao,
                conta: sample.conta || 'Conta',
                valor: avgVal,
                meses: info.months.size
            });
        }
    });

    subscriptions.sort((a, b) => b.valor - a.valor);
    installments.sort((a, b) => b.valor - a.valor);
    const monthlyTotal = subscriptions.reduce((s, x) => s + x.valor, 0) + installments.reduce((s, x) => s + x.valor, 0);
    const nextMonthCommitted = subscriptions.reduce((s, x) => s + x.valor, 0) + installments.filter(i => i.restantes > 0).reduce((s, x) => s + x.valor, 0);

    return { subscriptions, installments, monthlyTotal, nextMonthCommitted };
}

function renderRecurringRadar(allTransactions) {
    const listEl = document.getElementById('recurringRadarList');
    const badgeEl = document.getElementById('radarMonthlyBadge');
    if (!listEl || !badgeEl) return;

    const radar = detectSubscriptionsAndInstallments(allTransactions);
    if (latestFinancialSnapshot) latestFinancialSnapshot.radar = radar;
    badgeEl.textContent = `${formatMoney(radar.monthlyTotal)}/mês`;

    const items = [
        ...radar.installments.slice(0, 4).map(it => `
            <div class="radar-item">
                <div class="radar-item-left">
                    <strong>${esc(it.nome)}</strong>
                    <small><span class="tag" style="padding:1px 6px; font-size:10px; background:rgba(167,139,250,0.16); color:var(--purple);">Parcela ${it.atual}/${it.total}</span> ${esc(it.conta)} · ${it.restantes > 0 ? `faltam ${it.restantes}x` : 'última parcela!'}</small>
                </div>
                <strong class="sensitive-val" style="color:var(--error); white-space:nowrap;">${formatMoney(it.valor)}</strong>
            </div>
        `),
        ...radar.subscriptions.slice(0, 5).map(sub => `
            <div class="radar-item">
                <div class="radar-item-left">
                    <strong>${esc(sub.nome)}</strong>
                    <small><span class="tag" style="padding:1px 6px; font-size:10px; background:var(--info-soft); color:var(--accent);">Assinatura</span> ${esc(sub.conta)} · ~${formatMoney(sub.valor * 12)}/ano</small>
                </div>
                <strong class="sensitive-val" style="color:var(--text-main); white-space:nowrap;">${formatMoney(sub.valor)}</strong>
            </div>
        `)
    ];

    if (!items.length) {
        listEl.innerHTML = '<div style="font-size:12.5px; color:var(--text-sec); padding:14px 4px; text-align:center;">Nenhuma assinatura ou parcela detectada neste mês ainda. Conforme seus extratos entram pela Pluggy, elas aparecem aqui automaticamente!</div>';
    } else {
        const footerNote = radar.nextMonthCommitted > 0
            ? `<div style="font-size:11.5px; color:var(--text-sec); padding:6px 4px 0; display:flex; justify-content:space-between;"><span>Comprometido próx. mês:</span><strong style="color:var(--warning);">${formatMoney(radar.nextMonthCommitted)}</strong></div>`
            : '';
        listEl.innerHTML = items.join('') + footerNote;
    }
}

/* ---------- AUREON COPILOT (ASSISTENTE FINANCEIRO GRATUITO ESTILO PIERRE) ---------- */
let aiChatInitialized = false;
let aiServerAvailable = null; // null = ainda não testado, true = Gemini configurado, false = modo 100% local gratuito
let aiChatHistory = [];

function toggleAiCopilot(forceOpen) {
    const drawer = document.getElementById('aiChatDrawer');
    if (!drawer) return;
    const willOpen = typeof forceOpen === 'boolean' ? forceOpen : !drawer.classList.contains('open');
    drawer.classList.toggle('open', willOpen);
    if (willOpen) {
        if (!aiChatInitialized) {
            aiChatInitialized = true;
            appendAiMessage(
                'Olá! Sou o **Aureon Copilot** — seu assistente financeiro 100% gratuito e privado.\n\nVocê pode me perguntar ou simular cenários reais, por exemplo:\n• "Vou receber R$ 1.500 de renda extra"\n• "Posso gastar R$ 200 hoje?"\n• "Qual foi meu maior gasto?"\n• "Quanto gastei com alimentação ou PIX?"',
                'bot'
            );
        }
        setTimeout(() => document.getElementById('aiChatInput')?.focus(), 100);
    }
}

function appendAiMessage(text, role = 'bot', actions = []) {
    const wrap = document.getElementById('aiChatMessages');
    if (!wrap) return null;
    const div = document.createElement('div');
    div.className = `ai-msg ${role}`;
    const safeHtml = esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    div.innerHTML = safeHtml;
    if (Array.isArray(actions) && actions.length) {
        const actWrap = document.createElement('div');
        actWrap.className = 'ai-msg-actions';
        actions.forEach(act => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ai-action-pill';
            btn.innerHTML = act.icon ? `<i class="fa-solid ${act.icon}"></i> ${esc(act.label)}` : esc(act.label);
            btn.onclick = act.onClick;
            actWrap.appendChild(btn);
        });
        div.appendChild(actWrap);
    }
    wrap.appendChild(div);
    wrap.scrollTop = wrap.scrollHeight;
    return div;
}

function askAiSuggestion(question) {
    const input = document.getElementById('aiChatInput');
    if (input) input.value = question;
    handleAiChatSubmit();
}

function openPrefilledTxFromCopilot(tipo, valor, descricao, categoria, status = 'Pendente') {
    toggleAiCopilot(false);
    openTransactionModal(tipo, '', {
        tipo,
        valor: Number(valor.toFixed(2)),
        descricao,
        categoria,
        data: getTodayIsoDate(),
        status,
        recorrencia: 'Única',
        metodo: 'PIX',
        classificacao: tipo === 'receita' ? 'Ativa' : ''
    });
}

async function refreshCopilotSnapshot() {
    const [transactions, banks] = await Promise.all([loadTransactions(), loadBanks()]);
    const isCard = b => b.tipoConta === 'Cartão de Crédito' || b.pluggyAccountType === 'CREDIT';
    const bankTotal = banks.filter(b => !isCard(b)).reduce((s, b) => s + (parseFloat(b.saldo) || 0), 0);
    const monthTxs = getMonthTransactions(transactions);
    const monthConfirmed = monthTxs.filter(t => (t.status || 'Confirmado') === 'Confirmado' && !isInternalTransfer(t));
    const totalIncome = monthConfirmed.filter(t => t.tipo === 'receita').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const totalExpense = monthConfirmed.filter(t => t.tipo === 'despesa').reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    renderSafeToSpendAndInsights(transactions, banks, monthTxs, monthConfirmed, totalIncome, totalExpense, bankTotal);
    renderRecurringRadar(transactions);
    return latestFinancialSnapshot;
}

function extractMoneyAmounts(text) {
    // Remove datas (06/12, 20/12/2026), ordinais (13º, 2ª), "dia 15", "em 6x / 6 vezes" e percentuais (20%)
    const cleaned = String(text || '')
        .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
        .replace(/\b\d+\s*[º°ª]\b/g, ' ')
        .replace(/\b(?:dia|dias)\s+\d{1,2}\b/gi, ' ')
        .replace(/\b\d{1,2}\s*(?:x|vezes|parcelas?)\b/gi, ' ')
        .replace(/\b\d+(?:[.,]\d+)?\s*%/g, ' ')
        .replace(/\b13\s*(?:salario|terceiro)\b/gi, ' decimo terceiro ');

    const matches = cleaned.match(/\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?/g) || [];
    const nums = matches
        .map(m => parseFlexibleAmount(m))
        .filter(n => !isNaN(n) && n > 0 && n < 100000000);
    return nums;
}

function answerWithLocalFinancialBrain(question, snap) {
    const q = normalizeStr(question);
    const radar = snap.radar || detectSubscriptionsAndInstallments(snap.allTxs || []);
    const amounts = extractMoneyAmounts(question);
    const amountsSum = amounts.reduce((a, b) => a + b, 0);

    // 0. Saudações / agradecimentos humanos
    if (/^(oi|ola|e ai|eai|bom dia|boa tarde|boa noite|tudo bem|fala|salve)\b/.test(q) && q.length < 30) {
        const netNow = (snap.totalIncome + snap.pendingIncome) - (snap.totalExpense + snap.pendingExpense);
        return {
            text: `Olá! 👋 Tudo certo por aqui! Em **${snap.period}**, você está com **${formatMoney(snap.totalIncome)}** de entradas${snap.pendingIncome > 0 ? ` (+ ${formatMoney(snap.pendingIncome)} a receber)` : ''} e **${formatMoney(snap.totalExpense)}** de saídas (${netNow >= 0 ? `no azul em +${formatMoney(netNow)}` : `no vermelho em ${formatMoney(netNow)}`}).\n\nComo posso te ajudar hoje? Pode perguntar sobre limites diários, contas, faturas ou pedir dicas para economizar!`,
            actions: []
        };
    }
    if (/^(obrigad|valeu|show|perfeito|top|blz|beleza|legal)\b/.test(q) && q.length < 30) {
        return { text: 'Por nada! 😊 Sempre que quiser simular uma compra, conferir seu limite diário ou analisar seus gastos, é só chamar por aqui.', actions: [] };
    }

    // 0.5. Pergunta conversacional sobre "ficar no verde / no azul / sair do vermelho / gastar menos de X"
    if (/ficar no verde|ficar no azul|fechar no verde|fechar no azul|sair do vermelho|estou no vermelho|no positivo|gastar menos de|menos de /.test(q)) {
        const expectedIn = snap.totalIncome + snap.pendingIncome;
        const totalOut = snap.totalExpense + snap.pendingExpense;
        const freeZeroPct = expectedIn - totalOut;
        const dailyZeroPct = freeZeroPct / Math.max(1, snap.remainingDays);
        const dailyWithGoal = snap.dailyAllowance;
        const askedVal = amounts.length ? amounts[0] : null;
        const varCats = Object.entries(snap.byCategory || {})
            .filter(([c]) => !['Moradia', 'Utilidades', 'Impostos', 'Saúde'].includes(c))
            .sort((a, b) => b[1] - a[1]);

        const lines = [];
        if (freeZeroPct < 0) {
            lines.push(`⚠️ **Neste momento, suas saídas em ${snap.period} (${formatMoney(totalOut)}) já passaram das entradas registradas (${formatMoney(expectedIn)}) em ${formatMoney(Math.abs(freeZeroPct))}.**`);
            lines.push(`• Para ficar no verde **sem novas entradas**, você precisaria reduzir ou compensar **${formatMoney(Math.abs(freeZeroPct))}** (ou registrar alguma renda que ainda vai cair este mês, como 2ª parcela do salário / 13º).`);
            if (snap.bankTotal > 0) {
                lines.push(`• Olhando apenas o **dinheiro disponível em conta hoje (${formatMoney(snap.bankTotal)})**, o ritmo máximo até o fim do mês seria **${formatMoney(snap.bankTotal / Math.max(1, snap.remainingDays))}/dia** nos próximos ${snap.remainingDays} dia(s).`);
            }
        } else {
            if (askedVal) {
                const fitsZero = askedVal <= dailyZeroPct + 0.05;
                const fitsGoal = askedVal <= dailyWithGoal + 0.05;
                if (fitsGoal) {
                    lines.push(`✅ **Sim!** Gastando até **${formatMoney(askedVal)}/dia** você fecha **${snap.period} no verde** e ainda bate sua meta de guardar **${snap.savingsTargetPct}%**!`);
                } else if (fitsZero) {
                    lines.push(`👍 **Sim, para empatar no verde dá!** Seu teto para fechar no azul (sem sobrar extra) é **${formatMoney(dailyZeroPct)}/dia**, e para ainda guardar **${snap.savingsTargetPct}%** o ideal é ficar abaixo de **${formatMoney(Math.max(0, dailyWithGoal))}/dia**.`);
                } else {
                    lines.push(`⚠️ **Precisa gastar um pouco menos que ${formatMoney(askedVal)}/dia.**`);
                    lines.push(`• Para fechar **no verde (zero a zero)**: até **${formatMoney(dailyZeroPct)}/dia** nos próximos ${snap.remainingDays} dia(s).`);
                    lines.push(`• Para fechar **guardando ${snap.savingsTargetPct}%**: até **${formatMoney(Math.max(0, dailyWithGoal))}/dia**.`);
                }
            } else {
                lines.push(`💚 **Para fechar ${snap.period} no verde:**`);
                lines.push(`• Teto para empatar no azul (0% meta): **${formatMoney(dailyZeroPct)}/dia** (saldo livre: ${formatMoney(freeZeroPct)})`);
                lines.push(`• Teto guardando ${snap.savingsTargetPct}%: **${formatMoney(Math.max(0, dailyWithGoal))}/dia**`);
            }
        }

        if (varCats.length) {
            lines.push(`\n💡 **Dica prática:** sua maior categoria variável hoje é **${varCats[0][0]}** (${formatMoney(varCats[0][1])}). Segurar ~20% nela já libera **${formatMoney(varCats[0][1] * 0.2)}** no mês!`);
        }
        return { text: lines.join('\n'), actions: [] };
    }

    // 1. SIMULAÇÃO DE RENDA FUTURA ("irei receber 740 + 600 de 13º e segunda parte do salário", "vou receber...", "vai entrar...")
    const isFutureIncomeIntent = amountsSum > 0 && /irei receber|vou receber|vai entrar|vou ganhar|receberei|devo receber|a receber|vai cair|decimo terceiro|13o|segunda parte|bonus|freela de|entrada de/.test(q);
    if (isFutureIncomeIntent) {
        const expectedBefore = snap.totalIncome + snap.pendingIncome;
        const newTotalIncome = expectedBefore + amountsSum;
        const newSavingsReserve = newTotalIncome * (snap.savingsTargetPct / 100);
        const newRemaining = newTotalIncome - snap.totalExpense - snap.pendingExpense - newSavingsReserve;
        const newDaily = newRemaining / Math.max(1, snap.remainingDays);
        const newFreeNoTarget = newTotalIncome - snap.totalExpense - snap.pendingExpense;
        const breakdownStr = amounts.length > 1
            ? `${amounts.map(v => formatMoney(v)).join(' + ')} = ${formatMoney(amountsSum)}`
            : formatMoney(amountsSum);

        const lines = [
            `💰 **Simulação com sua nova entrada (${breakdownStr}):**`,
            `• Renda prevista em ${snap.period}: ${formatMoney(expectedBefore)} → **${formatMoney(newTotalIncome)}**`,
            `• Despesas já pagas + pendentes: **${formatMoney(snap.totalExpense + snap.pendingExpense)}**`,
            `• Saldo livre no mês (sem meta): **${newFreeNoTarget >= 0 ? '+ ' : '- '}${formatMoney(Math.abs(newFreeNoTarget))}**`,
            newRemaining >= 0
                ? `• Novo limite diário seguro (guardando ${snap.savingsTargetPct}%): **${formatMoney(newDaily)}/dia** pelos próximos ${snap.remainingDays} dia(s)!`
                : `• Mesmo com essa entrada, considerando a meta de guardar ${snap.savingsTargetPct}%, faltariam **${formatMoney(Math.abs(newRemaining))}** (reduzindo a meta para 0%, sobra **${formatMoney(Math.max(0, newFreeNoTarget))}**).`
        ];

        const suggestedLabel = /decimo|13/.test(q) ? '13º / Salário' : 'Entrada Prevista';
        const actions = [];
        if (amounts.length === 2) {
            actions.push({
                icon: 'fa-plus',
                label: `Lançar ${formatMoney(amounts[0])} (Pendente)`,
                onClick: () => openPrefilledTxFromCopilot('receita', amounts[0], /decimo|13/.test(q) ? '2ª Parcela Salário' : suggestedLabel, 'Salário', 'Pendente')
            });
            actions.push({
                icon: 'fa-plus',
                label: `Lançar ${formatMoney(amounts[1])} (Pendente)`,
                onClick: () => openPrefilledTxFromCopilot('receita', amounts[1], /decimo|13/.test(q) ? 'Décimo Terceiro (13º)' : suggestedLabel, 'Salário', 'Pendente')
            });
        } else {
            actions.push({
                icon: 'fa-plus',
                label: `Lançar ${formatMoney(amountsSum)} como Pendente`,
                onClick: () => openPrefilledTxFromCopilot('receita', amountsSum, suggestedLabel, 'Salário', 'Pendente')
            });
        }
        return { text: lines.join('\n'), actions };
    }

    // 1.5. MONTAR OBJETIVO / META FINANCEIRA ("quero montar um objetivo de 8000", "juntar 5000 em 10 meses", "meta de 10000")
    if (amountsSum > 0 && /objetivo|meta|juntar|guardar|reserva|acumular|economizar para|plano para/.test(q)) {
        const targetVal = amounts[0];
        const monthsMatch = question.match(/(\d{1,3})\s*(?:mes(?:es)?|m\b)/i);
        const yearsMatch = question.match(/(\d{1,2})\s*(?:anos?)/i);
        const desiredMonths = monthsMatch
            ? Math.max(1, parseInt(monthsMatch[1], 10))
            : (yearsMatch ? Math.max(1, parseInt(yearsMatch[1], 10) * 12) : null);

        const expectedIn = snap.totalIncome + snap.pendingIncome;
        const baseIncome = expectedIn > 0 ? expectedIn : Math.max(snap.totalExpense, 1500);
        const suggested10 = baseIncome * 0.10;
        const suggested20 = baseIncome * 0.20;
        const suggested30 = baseIncome * 0.30;

        const lines = [`🎯 **Plano para o seu objetivo de ${formatMoney(targetVal)}:**`];
        if (desiredMonths) {
            const perMonth = targetVal / desiredMonths;
            const perDay = perMonth / 30;
            lines.push(`• Para atingir em **${desiredMonths} mês(es)**, você precisa guardar **${formatMoney(perMonth)}/mês** (~${formatMoney(perDay)}/dia).`);
            if (expectedIn > 0) {
                const pctOfIncome = ((perMonth / expectedIn) * 100).toFixed(0);
                lines.push(`• Isso representa **${pctOfIncome}%** da sua renda registrada em ${snap.period} (${formatMoney(expectedIn)}).`);
            }
        } else {
            const m10 = Math.ceil(targetVal / Math.max(1, suggested10));
            const m20 = Math.ceil(targetVal / Math.max(1, suggested20));
            const m30 = Math.ceil(targetVal / Math.max(1, suggested30));
            lines.push(`Com base na sua renda atual (${formatMoney(baseIncome)}/mês), veja 3 ritmos possíveis:`);
            lines.push(`• **Ritmo leve (10% · ${formatMoney(suggested10)}/mês):** ~**${m10} meses**`);
            lines.push(`• **Ritmo ideal (20% · ${formatMoney(suggested20)}/mês):** ~**${m20} meses**`);
            lines.push(`• **Ritmo acelerado (30% · ${formatMoney(suggested30)}/mês):** ~**${m30} meses**`);
        }
        const varCats = Object.entries(snap.byCategory || {})
            .filter(([c]) => !['Moradia', 'Utilidades', 'Impostos', 'Saúde'].includes(c))
            .sort((a, b) => b[1] - a[1]);
        if (varCats.length) {
            lines.push(`\n💡 **Dica prática:** reduzir 20% em **${varCats[0][0]}** (${formatMoney(varCats[0][1])}) já garante **${formatMoney(varCats[0][1] * 0.2)}/mês** direto para esse objetivo!`);
        }
        lines.push('Toque no botão abaixo para já cadastrar essa meta no Aureon 👇');
        return {
            text: lines.join('\n'),
            actions: [{
                icon: 'fa-bullseye',
                label: `Criar Meta de ${formatMoney(targetVal)}`,
                onClick: () => openPrefilledGoalFromCopilot(targetVal, 'Meu Objetivo', desiredMonths)
            }]
        };
    }

    // 2. SIMULAÇÃO DE PARCELAMENTO ("parcelar 1200 em 6x", "dividir 900 em 3 vezes")
    const instCountMatch = question.match(/(\d{1,2})\s*(?:x|vezes|parcelas?)\b/i);
    if (amountsSum > 0 && instCountMatch && /parcel|divid|comprar|gastar|pagar/.test(q)) {
        const nParc = Math.max(2, parseInt(instCountMatch[1], 10));
        const perMonth = amountsSum / nParc;
        const afterRem = snap.remainingBudget - perMonth;
        const afterDaily = afterRem / Math.max(1, snap.remainingDays);
        const nextCommitted = radar.nextMonthCommitted + perMonth;
        return {
            text: [
                `💳 **Simulação de Parcelamento (${formatMoney(amountsSum)} em ${nParc}x):**`,
                `• Parcela mensal: **${formatMoney(perMonth)}/mês** por ${nParc} meses`,
                afterRem >= 0
                    ? `• Neste mês ainda sobram **${formatMoney(afterRem)}** (**${formatMoney(afterDaily)}/dia**)`
                    : `• Atenção: esta parcela faz o mês passar do planejado em **${formatMoney(Math.abs(afterRem))}**`,
                `• Comprometimento dos próximos meses (assinaturas + parcelas): **${formatMoney(nextCommitted)}/mês**.`
            ].join('\n'),
            actions: []
        };
    }

    // 3. SIMULAÇÃO DE GASTO / CONTA A PAGAR ("posso gastar 200", "vou pagar 350 + 120", "tenho uma conta de 400")
    if (amountsSum > 0 && /posso gastar|posso comprar|se eu gastar|se eu comprar|vou gastar|vou pagar|irei pagar|tenho que pagar|conta de|cabe no orcamento|da pra comprar|sobra se/.test(q)) {
        const afterRem = snap.remainingBudget - amountsSum;
        const afterDaily = afterRem / Math.max(1, snap.remainingDays);
        const freeNoTarget = (snap.totalIncome + snap.pendingIncome) - snap.totalExpense - snap.pendingExpense - amountsSum;
        const breakdownStr = amounts.length > 1
            ? `${amounts.map(v => formatMoney(v)).join(' + ')} = ${formatMoney(amountsSum)}`
            : formatMoney(amountsSum);
        const actions = [{
            icon: 'fa-minus',
            label: `Lançar gasto de ${formatMoney(amountsSum)}`,
            onClick: () => openPrefilledTxFromCopilot('despesa', amountsSum, 'Gasto Planejado', 'Outros', 'Pendente')
        }];
        if (afterRem >= 0) {
            return {
                text: `✅ **Sim, cabe no seu mês!**\n\nConsiderando o gasto de ${breakdownStr}:\n• Ainda restam **${formatMoney(afterRem)}** disponíveis até o fim de ${snap.period}\n• Novo limite diário: **${formatMoney(afterDaily)}/dia** pelos próximos ${snap.remainingDays} dia(s) (preservando sua meta de guardar ${snap.savingsTargetPct}%).`,
                actions
            };
        }
        return {
            text: `⚠️ **Atenção:** gastar ${breakdownStr} estoura seu limite planejado em **${formatMoney(Math.abs(afterRem))}**.\n\n• Disponível atual (guardando ${snap.savingsTargetPct}%): **${formatMoney(Math.max(0, snap.remainingBudget))}**\n• Saldo livre sem meta de economia (0%): **${freeNoTarget >= 0 ? '+ ' : '- '}${formatMoney(Math.abs(freeNoTarget))}**.`,
            actions
        };
    }

    // 4. MAIOR GASTO / ONDE GASTEI MAIS / TOP GASTOS (verificado ANTES de busca genérica!)
    if (/maior gasto|maiores gastos|maiores saidas|onde gastei mais|top gastos|gastei mais/.test(q)) {
        const topList = snap.topExpenses || [];
        const sortedCats = Object.entries(snap.byCategory).sort((a, b) => b[1] - a[1]);
        if (!topList.length) {
            return { text: `Ainda não há despesas confirmadas em ${snap.period}.`, actions: [] };
        }
        const biggest = topList[0];
        const lines = [
            `🏆 **Seu maior gasto em ${snap.period}:**`,
            `• **${biggest.descricao}** — **${formatMoney(biggest.valor)}** (${formatDate(biggest.data)} · ${biggest.conta} · ${biggest.categoria})`,
            '',
            '**Top 5 maiores gastos individuais:**',
            ...topList.slice(0, 5).map((t, idx) => `${idx + 1}. ${t.descricao} — **${formatMoney(t.valor)}** (${t.conta})`),
            '',
            '**Top categorias de despesa:**',
            ...sortedCats.slice(0, 4).map(([c, v]) => {
                const pct = snap.totalExpense > 0 ? ((v / snap.totalExpense) * 100).toFixed(0) : 0;
                return `• **${c}**: ${formatMoney(v)} (${pct}%)`;
            })
        ];
        return { text: lines.join('\n'), actions: [] };
    }

    // 5. PERGUNTAS SOBRE RENDA / ENTRADAS / SALÁRIO RECEBIDO
    if (/quanto recebi|minhas receitas|minhas entradas|quanto entrou|meu salario|meus ganhos|renda total|salarios/.test(q)) {
        const incCats = Object.entries(snap.byIncomeCategory || {}).sort((a, b) => b[1] - a[1]);
        const lines = [
            `📈 **Suas Entradas em ${snap.period}:**`,
            `• Confirmadas: **${formatMoney(snap.totalIncome)}**`,
            snap.pendingIncome > 0 ? `• Pendentes (a receber): **${formatMoney(snap.pendingIncome)}**` : null,
            incCats.length ? '\n**Por fonte:**' : null,
            ...incCats.map(([c, v]) => `• **${c}**: ${formatMoney(v)}`)
        ].filter(Boolean);
        return { text: lines.join('\n'), actions: [] };
    }

    // 6. ORÇAMENTO DIÁRIO / QUANTO POSSO GASTAR / RESUMO DO MÊS
    if (/por dia|diario|posso gastar|quanto sobra|fechar o mes|projecao|como esta meu mes|resumo/.test(q)) {
        const statusLine = snap.dailyAllowance >= 0
            ? `Você pode gastar até **${formatMoney(snap.dailyAllowance)}/dia** nos próximos **${snap.remainingDays} dia(s)**.`
            : `Seu orçamento do mês (com meta de ${snap.savingsTargetPct}%) foi excedido em **${formatMoney(Math.abs(snap.remainingBudget))}**.`;
        return {
            text: [
                `📊 **Resumo de ${snap.period}:**`,
                `• ${statusLine}`,
                `• Entradas: **${formatMoney(snap.totalIncome)}**${snap.pendingIncome > 0 ? ` (+ ${formatMoney(snap.pendingIncome)} a receber)` : ''}`,
                `• Saídas: **${formatMoney(snap.totalExpense)}**${snap.pendingExpense > 0 ? ` (+ ${formatMoney(snap.pendingExpense)} pendentes)` : ''}`,
                `• Saldo em contas hoje: **${formatMoney(snap.bankTotal)}**`,
                `• Projeção de fechamento no ritmo atual: **${snap.projectedBalance >= 0 ? '+ ' : '- '}${formatMoney(Math.abs(snap.projectedBalance))}**.`
            ].join('\n'),
            actions: []
        };
    }

    // 7. COMPARATIVO COM MÊS PASSADO
    if (/mes passado|mes anterior|comparar|comparativo|evolucao/.test(q)) {
        if (snap.prevExpenseTotal <= 0) {
            return {
                text: `Ainda não há despesas suficientes no mês anterior para comparar com ${snap.period}. Até agora neste mês você gastou **${formatMoney(snap.totalExpense)}**.`,
                actions: []
            };
        }
        const diff = snap.totalExpense - snap.prevExpenseTotal;
        const pct = (diff / snap.prevExpenseTotal) * 100;
        const lines = [
            `📈 **Comparativo (${snap.period} vs. mês anterior):**`,
            `• Mês atual: **${formatMoney(snap.totalExpense)}** | Mês anterior: **${formatMoney(snap.prevExpenseTotal)}**`,
            `• Diferença: **${diff >= 0 ? '+' : ''}${formatMoney(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%)**`
        ];
        const jumps = Object.entries(snap.byCategory)
            .map(([cat, v]) => ({ cat, diff: v - (snap.prevByCategory[cat] || 0) }))
            .sort((a, b) => b.diff - a.diff)
            .slice(0, 2);
        if (jumps.length && jumps[0].diff > 0) {
            lines.push(`• O que mais subiu: ${jumps.map(j => `**${j.cat}** (+${formatMoney(j.diff)})`).join(', ')}.`);
        }
        return { text: lines.join('\n'), actions: [] };
    }

    // 8. ASSINATURAS E PARCELAS
    if (/assinatura|parcela|recorrente|fixo|netflix|spotify|comprometido/.test(q)) {
        if (!radar.subscriptions.length && !radar.installments.length) {
            return { text: 'Não detectei assinaturas recorrentes nem compras parceladas neste mês ainda.', actions: [] };
        }
        const parts = [`🔁 **Radar de Assinaturas & Parcelas (${formatMoney(radar.monthlyTotal)}/mês):**`];
        if (radar.installments.length) {
            parts.push('\n**Parcelas ativas:**');
            radar.installments.slice(0, 5).forEach(i => {
                const restTxt = i.restantes > 0 ? `faltam ${i.restantes}x` : 'última parcela';
                parts.push(`• ${i.nome} — **${formatMoney(i.valor)}** (${i.atual}/${i.total} · ${restTxt})`);
            });
        }
        if (radar.subscriptions.length) {
            parts.push('\n**Assinaturas & Fixos:**');
            radar.subscriptions.slice(0, 6).forEach(s => {
                parts.push(`• ${s.nome} — **${formatMoney(s.valor)}/mês**`);
            });
        }
        parts.push(`\n📅 Comprometido para o próximo mês: **${formatMoney(radar.nextMonthCommitted)}**.`);
        return { text: parts.join('\n'), actions: [] };
    }

    // 9. CONTAS BANCÁRIAS E FATURAS DE CARTÃO
    if (/conta|saldo|fatura|cartao|picpay|santander|itau|nubank|inter|banco/.test(q)) {
        const banks = snap.banks || [];
        if (!banks.length) return { text: 'Nenhuma conta conectada ainda. Conecte seus bancos na aba **Open Finance & CSV**!', actions: [] };
        const specificBank = banks.filter(b => q.includes(normalizeStr(resolveBankName(b.instituicao, b.agenciaConta))));
        const list = specificBank.length ? specificBank : banks;
        const lines = list.map(b => {
            const { name } = getBankBrandInfo(b.instituicao, b.agenciaConta);
            const isCard = b.tipoConta === 'Cartão de Crédito' || b.pluggyAccountType === 'CREDIT';
            return `• **${name}** (${b.tipoConta}): ${isCard ? 'Fatura' : 'Saldo'} **${formatMoney(b.saldo)}**${isCard && b.balanceDueDate ? ` (venc. ${formatDate(b.balanceDueDate)})` : ''}`;
        });
        return { text: `🏦 **Suas Contas & Faturas:**\n${lines.join('\n')}\n• Liquidez total em conta: **${formatMoney(snap.bankTotal)}**.`, actions: [] };
    }

    // 10. ONDE ECONOMIZAR / DICAS / AJUDA / ORGANIZAÇÃO
    if (/economiz|cortar|reduzir|dica|poupar|guardar|me ajuda|o que eu faco|como organiz|gastando muito|conselho/.test(q)) {
        const varCats = Object.entries(snap.byCategory)
            .filter(([c]) => !['Moradia', 'Utilidades', 'Impostos', 'Saúde'].includes(c))
            .sort((a, b) => b[1] - a[1]);
        const expectedIn = snap.totalIncome + snap.pendingIncome;
        const totalOut = snap.totalExpense + snap.pendingExpense;
        const freeNow = expectedIn - totalOut;
        const lines = [`💡 **Dicas personalizadas para o seu ${snap.period}:**`];
        if (freeNow < 0) {
            lines.push(`• **Prioridade 1:** suas saídas (${formatMoney(totalOut)}) superam as entradas cadastradas (${formatMoney(expectedIn)}) em **${formatMoney(Math.abs(freeNow))}**. Se ainda vai receber algum valor este mês, cadastre como **Pendente** para o cálculo ficar exato!`);
        } else {
            lines.push(`• **Ritmo seguro:** mantendo seus gastos em até **${formatMoney(Math.max(0, snap.dailyAllowance))}/dia**, você fecha no azul e guarda sua meta de ${snap.savingsTargetPct}%.`);
        }
        if (varCats.length) {
            lines.push(`• **Onde cortar mais fácil:** sua maior categoria variável é **${varCats[0][0]}** (**${formatMoney(varCats[0][1])}**). Cortar 20% libera **${formatMoney(varCats[0][1] * 0.2)}** imediatamente.`);
        }
        if (radar.subscriptions.length) {
            const subSum = radar.subscriptions.reduce((s, x) => s + x.valor, 0);
            lines.push(`• **Assinaturas:** você tem **${formatMoney(subSum)}/mês** (${formatMoney(subSum * 12)}/ano) em recorrentes — vale revisar se está usando todas.`);
        }
        return { text: lines.join('\n'), actions: [] };
    }

    // 11. BUSCA POR CATEGORIA DE DESPESA (nunca casa categorias de renda como Salário!) ou PALAVRA-CHAVE
    const expenses = (snap.monthTxs || []).filter(t => t.tipo === 'despesa');
    const validExpCats = Object.keys(snap.byCategory).filter(c => !INCOME_ONLY_CATEGORIES.includes(c));
    const matchedCat = validExpCats.find(c => q.includes(normalizeStr(c)));
    if (matchedCat) {
        const catTotal = snap.byCategory[matchedCat] || 0;
        const catItems = expenses
            .filter(t => (INCOME_ONLY_CATEGORIES.includes(t.categoria) ? autoCategorize(t.descricao, 'despesa').cat : (t.categoria || 'Outros')) === matchedCat)
            .sort((a, b) => (parseFloat(b.valor) || 0) - (parseFloat(a.valor) || 0));
        const share = snap.totalExpense > 0 ? ((catTotal / snap.totalExpense) * 100).toFixed(0) : 0;
        return {
            text: [
                `🏷️ **${matchedCat} em ${snap.period}:**`,
                `• Total gasto: **${formatMoney(catTotal)}** (${share}% das despesas, em ${catItems.length} lançamento(s))`,
                catItems.length ? `• Maiores itens:\n${catItems.slice(0, 3).map(i => `  - ${i.descricao}: **${formatMoney(i.valor)}**`).join('\n')}` : ''
            ].filter(Boolean).join('\n'),
            actions: []
        };
    }

    const stopWords = /\b(quanto|gastei|gasto|com|em|no|na|nos|nas|de|do|da|dos|das|este|esse|mes|meu|minha|qual|quais|foram|foi|sobre|para|pra|irei|vou|vai|receber|pagar|parte|segunda|primeira|terceira|decimo|terceiro|salario|hoje|amanha|agora|aqui|isso|como|esta|estao|tem|tenho|pode|posso|quero|queria|saber|ver|me|te|se|por|um|uma|uns|umas|que|e|o|a|os|as)\b/g;
    const searchKeywords = q.replace(stopWords, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(w => w.length >= 3 && !/^\d+$/.test(w));
    if (searchKeywords.length) {
        const kw = searchKeywords[0];
        const found = expenses.filter(t => normalizeStr(`${t.descricao} ${t.metodo} ${t.conta}`).includes(kw));
        if (found.length) {
            const sum = found.reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
            const top3 = [...found].sort((a, b) => (parseFloat(b.valor) || 0) - (parseFloat(a.valor) || 0)).slice(0, 3);
            return {
                text: [
                    `🔎 **Busca por "${kw}" em ${snap.period}:**`,
                    `• Encontrei **${found.length} saída(s)** somando **${formatMoney(sum)}**`,
                    ...top3.map(t => `• ${t.descricao} — **${formatMoney(t.valor)}** (${formatDate(t.data)})`)
                ].join('\n'),
                actions: []
            };
        }
    }

    // 12. FALLBACK TRANSPARENTE E ÚTIL (nunca responde com dados errados!)
    return {
        text: [
            `Não entendi exatamente esse pedido no modo local, mas aqui está o seu panorama real de **${snap.period}**:`,
            `• Entradas: **${formatMoney(snap.totalIncome)}** | Saídas: **${formatMoney(snap.totalExpense)}**`,
            `• Limite sugerido hoje: **${formatMoney(Math.max(0, snap.dailyAllowance))}/dia**`,
            '',
            'Você pode testar frases como:',
            '• "Vou receber R$ 1.500 de renda extra"',
            '• "Posso gastar R$ 200 hoje?" ou "Parcelar 900 em 3x"',
            '• "Qual foi meu maior gasto?" ou "Quanto gastei com mercado?"'
        ].join('\n'),
        actions: []
    };
}

async function openPrefilledGoalFromCopilot(valorAlvo, titulo, monthsFromNow) {
    closeAiDrawer();
    await openGoalModal();
    const titleEl = document.getElementById('goalTitulo');
    const targetEl = document.getElementById('goalAlvo');
    const prazoEl = document.getElementById('goalPrazo');
    if (titleEl && titulo) titleEl.value = titulo;
    if (targetEl && valorAlvo > 0) targetEl.value = Number(valorAlvo).toFixed(2);
    if (prazoEl && monthsFromNow) {
        const d = new Date();
        d.setMonth(d.getMonth() + monthsFromNow);
        prazoEl.value = d.toISOString().slice(0, 10);
    }
}

async function handleAiChatSubmit(e) {
    if (e) e.preventDefault();
    const input = document.getElementById('aiChatInput');
    if (!input) return;
    const question = input.value.trim();
    if (!question) return;
    input.value = '';

    appendAiMessage(question, 'user');
    const snap = await refreshCopilotSnapshot();

    // Tenta Gemini gratuito na Vercel apenas se hospedado em HTTP(S) e se GEMINI_API_KEY estiver configurada
    const proxyBase = getPluggyProxyBaseUrl();
    const canTryServer = proxyBase && aiServerAvailable !== false && window.location.protocol.startsWith('http');
    if (canTryServer) {
        const thinkingEl = appendAiMessage('Analisando seus dados...', 'bot');
        try {
            const res = await fetchAureonApi(`${proxyBase}/api/ai-assistant`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    question,
                    history: aiChatHistory.slice(-6),
                    context: {
                        period: snap.period,
                        totalIncome: snap.totalIncome,
                        pendingIncome: snap.pendingIncome,
                        totalExpense: snap.totalExpense,
                        pendingExpense: snap.pendingExpense,
                        prevExpenseTotal: snap.prevExpenseTotal,
                        bankTotal: snap.bankTotal,
                        remainingDays: snap.remainingDays,
                        savingsTargetPct: snap.savingsTargetPct,
                        remainingBudget: snap.remainingBudget,
                        dailyAllowance: snap.dailyAllowance,
                        projectedBalance: snap.projectedBalance,
                        byCategory: snap.byCategory,
                        byIncomeCategory: snap.byIncomeCategory,
                        topExpenses: snap.topExpenses,
                        banks: (snap.banks || []).map(b => ({
                            nome: resolveBankName(b.instituicao, b.agenciaConta),
                            tipo: b.tipoConta,
                            saldoOuFatura: b.saldo,
                            vencimento: b.balanceDueDate || null
                        })),
                        radar: snap.radar
                    }
                })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && (data.mode === 'gemini' || data.mode === 'groq') && data.reply) {
                aiServerAvailable = true;
                const modeLbl = document.getElementById('aiModeLabel');
                if (modeLbl) modeLbl.textContent = data.mode === 'gemini' ? 'IA Gemini Flash · Grátis' : 'IA Llama 70B · Grátis';
                if (thinkingEl) thinkingEl.remove();
                aiChatHistory.push({ role: 'user', text: question }, { role: 'model', text: data.reply });
                // Oferece botão rápido de criar meta se o usuário mencionou montar objetivo/meta com valor
                const quickActions = [];
                const qNorm = normalizeStr(question);
                const qAmounts = extractMoneyAmounts(question);
                if (qAmounts.length && /objetivo|meta|juntar|reserva/.test(qNorm)) {
                    quickActions.push({
                        icon: 'fa-bullseye',
                        label: `Criar Meta de ${formatMoney(qAmounts[0])}`,
                        onClick: () => openPrefilledGoalFromCopilot(qAmounts[0], 'Meu Objetivo')
                    });
                }
                appendAiMessage(data.reply, 'bot', quickActions);
                return;
            }
            aiServerAvailable = false;
            if (thinkingEl) thinkingEl.remove();
        } catch (err) {
            aiServerAvailable = false;
            if (thinkingEl) thinkingEl.remove();
        }
    }

    // Motor analítico local 100% gratuito, instantâneo e privado!
    const result = answerWithLocalFinancialBrain(question, snap);
    const replyText = typeof result === 'string' ? result : result.text;
    const replyActions = typeof result === 'object' && Array.isArray(result.actions) ? result.actions : [];
    aiChatHistory.push({ role: 'user', text: question }, { role: 'model', text: replyText });
    appendAiMessage(replyText, 'bot', replyActions);
}

/* ---------- RAIO-X DA FATURA DO CARTÃO DE CRÉDITO ---------- */
let currentCardBillBankId = null;

async function openCardBillModal(bankId) {
    currentCardBillBankId = bankId;
    const modal = document.getElementById('cardBillModal');
    if (modal) modal.classList.add('open');
    await renderCardBillModal(bankId);
}

function closeCardBillModal() {
    const modal = document.getElementById('cardBillModal');
    if (modal) modal.classList.remove('open');
    currentCardBillBankId = null;
}

async function setCardBillDisplayMode(bankId, mode) {
    const banks = await loadBanks();
    const bank = banks.find(b => b.id === bankId);
    if (!bank) return;
    const cleanMode = mode === 'total' ? 'total' : 'open';
    const nextMeta = {
        automaticallyInvestedBalance: parseFloat(getBankMeta(bank, 'automaticallyInvestedBalance', 0)) || 0,
        availableCreditLimit: getBankMeta(bank, 'availableCreditLimit', null),
        totalUsedCredit: getBankMeta(bank, 'totalUsedCredit', null),
        billSource: getBankMeta(bank, 'billSource', null),
        lastClosedBillAmount: getBankMeta(bank, 'lastClosedBillAmount', null),
        lastClosedBillDue: getBankMeta(bank, 'lastClosedBillDue', null),
        openCycleCharges: getBankMeta(bank, 'openCycleCharges', null),
        openCyclePaid: getBankMeta(bank, 'openCyclePaid', 0),
        unpostedInstallments: getBankMeta(bank, 'unpostedInstallments', 0),
        billsSummary: getBankMeta(bank, 'billsSummary', []),
        billDisplayMode: cleanMode,
        balanceCloseDate: getBankMeta(bank, 'balanceCloseDate', null),
        lastCheckedAt: getBankMeta(bank, 'lastCheckedAt', null)
    };
    const cleanBank = {
        id: bank.id,
        instituicao: bank.instituicao || 'Cartão',
        tipoConta: bank.tipoConta || 'Cartão de Crédito',
        metodo: bank.metodo || 'Open Finance (Pluggy OAuth2)',
        agenciaConta: bank.agenciaConta || '',
        saldo: parseFloat(bank.saldo) || 0,
        creditLimit: bank.creditLimit ?? null,
        balanceDueDate: bank.balanceDueDate || null,
        apiKey: bank.apiKey || '',
        pluggyItemId: bank.pluggyItemId || '',
        pluggyAccountId: bank.pluggyAccountId || '',
        pluggyAccountType: bank.pluggyAccountType || 'CREDIT',
        autoSync: bank.autoSync !== false,
        status: bank.status || 'Conectada',
        lastSync: bank.lastSync || new Date().toISOString(),
        meta: nextMeta
    };
    if (bank.createdAt) cleanBank.createdAt = bank.createdAt;
    await upsertDoc('banks', cleanBank, { replace: true });
    invalidateAndRefreshCurrent();
    await renderCardBillModal(bankId);
    showToast(
        cleanMode === 'total'
            ? 'Card atualizado para exibir o Total Usado no Limite do Cartão.'
            : 'Card atualizado para exibir a Fatura Aberta (ciclo atual).',
        'success'
    );
}

async function toggleTxIgnoreFromCardBill(txId, bankId) {
    const txs = await loadTransactions();
    const tx = txs.find(t => t.id === txId);
    if (!tx) return;
    const currentlyIgnored = isInternalTransfer(tx);
    const nextIgnored = !currentlyIgnored;
    const restoredCat = (tx.categoria === 'Transferência Interna') ? 'Cartão' : (tx.categoria || 'Cartão');
    const cleanTx = {
        id: tx.id,
        tipo: tx.tipo || 'despesa',
        classificacao: tx.classificacao || '',
        descricao: String(tx.descricao || 'Lançamento').slice(0, 175),
        valor: parseFloat(tx.valor) || 0,
        data: tx.data || getTodayIsoDate(),
        hora: tx.hora || '',
        categoria: nextIgnored ? 'Transferência Interna' : restoredCat,
        conta: tx.conta || '',
        metodo: tx.metodo || 'Cartão de Crédito',
        recorrencia: tx.recorrencia || 'Única',
        status: tx.status || 'Confirmado',
        ignorarNosTotais: nextIgnored,
        source: tx.source || 'Pluggy Open Finance',
        meta: {
            ...(tx.meta || {}),
            accountId: getTxMeta(tx, 'accountId', tx.pluggyAccountId || ''),
            accountType: getTxMeta(tx, 'accountType', tx.pluggyAccountType || ''),
            billId: getTxMeta(tx, 'billId', tx.billId || ''),
            userEditedIgnore: true
        }
    };
    if (tx.pluggyTxId) cleanTx.pluggyTxId = tx.pluggyTxId;
    if (tx.parentRecurringId) cleanTx.parentRecurringId = tx.parentRecurringId;
    if (tx.createdAt) cleanTx.createdAt = tx.createdAt;
    await upsertDoc('transactions', cleanTx, { replace: true });
    invalidateAndRefreshCurrent();
    await renderCardBillModal(bankId);
    showToast(
        nextIgnored
            ? 'Lançamento marcado como Ignorado (não soma nas despesas do mês).'
            : 'Lançamento incluído novamente nas despesas do mês.',
        'info'
    );
}

async function renderCardBillModal(bankId) {
    const [banks, allTxs] = await Promise.all([loadBanks(), loadTransactions()]);
    const bank = banks.find(b => b.id === bankId);
    if (!bank) return;

    const bankName = resolveBankName(bank.instituicao, bank.agenciaConta);
    const titleEl = document.getElementById('cardBillModalTitle');
    const subEl = document.getElementById('cardBillModalSubtitle');
    const kpiEl = document.getElementById('cardBillSummaryKpis');
    const expEl = document.getElementById('cardBillExplainBox');
    const toggleEl = document.getElementById('cardBillModeToggleWrap');
    const histEl = document.getElementById('cardBillHistoryBox');
    const countEl = document.getElementById('cardBillTxCountLabel');
    const listEl = document.getElementById('cardBillTxList');

    const availLimitVal = getBankMeta(bank, 'availableCreditLimit', 0);
    const openBillVal = parseFloat(bank.saldo) || 0;
    const rawTotalUsed = getBankMeta(bank, 'totalUsedCredit', null);
    const totalUsedVal = typeof rawTotalUsed === 'number' ? rawTotalUsed : openBillVal;
    const diffVal = Math.max(0, totalUsedVal - openBillVal);
    const closedVal = parseFloat(getBankMeta(bank, 'lastClosedBillAmount', 0)) || 0;
    const closedDue = getBankMeta(bank, 'lastClosedBillDue', null);
    const openPaidVal = parseFloat(getBankMeta(bank, 'openCyclePaid', 0)) || 0;
    const billsSummary = getBankMeta(bank, 'billsSummary', []);
    const mode = getBankMeta(bank, 'billDisplayMode', 'open') === 'total' ? 'total' : 'open';

    if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-file-invoice-dollar" style="color:var(--accent); margin-right:8px;"></i>Raio-X · ${esc(bankName)}`;
    }
    if (subEl) {
        subEl.textContent = `${bank.agenciaConta || 'Cartão de Crédito'} · Limite: ${formatMoney(bank.creditLimit || 0)} · Disponível: ${formatMoney(availLimitVal ?? 0)}`;
    }

    if (kpiEl) {
        kpiEl.innerHTML = `
            <div class="card" style="padding:12px;">
                <small style="color:var(--text-sec); font-size:11px;">Fatura Aberta ${bank.balanceDueDate ? `(venc. ${formatDate(bank.balanceDueDate)})` : ''}</small>
                <div class="sensitive-val" style="font-size:20px; font-weight:700; color:var(--error); margin-top:4px;">${formatMoney(openBillVal)}</div>
            </div>
            <div class="card" style="padding:12px;">
                <small style="color:var(--text-sec); font-size:11px;">Limite Usado Total (c/ parcelas)</small>
                <div class="sensitive-val" style="font-size:20px; font-weight:700; color:var(--warning); margin-top:4px;">${formatMoney(totalUsedVal)}</div>
            </div>
            <div class="card" style="padding:12px;">
                <small style="color:var(--text-sec); font-size:11px;">Última Fatura Fechada ${closedDue ? `(${formatDate(closedDue)})` : ''}</small>
                <div class="sensitive-val" style="font-size:20px; font-weight:700; color:var(--text-pri); margin-top:4px;">${closedVal > 0 ? formatMoney(closedVal) : '—'}</div>
                ${openPaidVal > 0 ? `<div style="font-size:10.5px; color:var(--success); margin-top:3px;"><i class="fa-solid fa-circle-check"></i> Pagamento detectado: ${formatMoney(openPaidVal)}</div>` : ''}
            </div>
        `;
    }

    if (expEl) {
        if (diffVal >= 0.5) {
            expEl.innerHTML = `
                <i class="fa-solid fa-circle-info" style="color:var(--accent); margin-right:6px;"></i>
                <strong>Por que Fatura Aberta (${formatMoney(openBillVal)}) e Limite Usado Total (${formatMoney(totalUsedVal)}) são diferentes?</strong><br>
                A diferença de <strong>${formatMoney(diffVal)}</strong> corresponde a <strong>parcelas futuras</strong>, compras em processamento ou valores de fatura fechada ainda não compensados no limite pelo banco. O valor de <strong>${formatMoney(openBillVal)}</strong> soma apenas os lançamentos já faturados no ciclo aberto atual.
            `;
        } else {
            expEl.innerHTML = `
                <i class="fa-solid fa-circle-check" style="color:var(--success); margin-right:6px;"></i>
                <strong>Fatura sincronizada com o limite utilizado (${formatMoney(openBillVal)}).</strong> Todos os lançamentos contabilizados e ignorados deste cartão estão listados abaixo para conferência.
            `;
        }
    }

    if (toggleEl) {
        toggleEl.innerHTML = `
            <button type="button" class="btn btn-sm ${mode === 'open' ? 'btn-primary' : 'btn-outline'}" onclick="setCardBillDisplayMode('${esc(bank.id)}', 'open')">Ciclo Aberto (${formatMoney(openBillVal)})</button>
            <button type="button" class="btn btn-sm ${mode === 'total' ? 'btn-primary' : 'btn-outline'}" onclick="setCardBillDisplayMode('${esc(bank.id)}', 'total')">Total Usado (${formatMoney(totalUsedVal)})</button>
        `;
    }

    if (histEl) {
        const summary = Array.isArray(billsSummary) ? billsSummary : [];
        if (summary.length) {
            histEl.innerHTML = `
                <div style="font-size:11.5px; color:var(--text-sec); margin-bottom:6px; font-weight:600;">Últimas faturas reportadas pelo banco (Open Finance):</div>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    ${summary.map(s => `<span class="tag" style="padding:5px 10px; font-size:11.5px;">Venc. <strong>${formatDate(s.dueDate)}</strong>: ${formatMoney(s.totalAmount)}</span>`).join('')}
                </div>
            `;
        } else {
            histEl.innerHTML = '';
        }
    }

    // Filtra lançamentos deste cartão (por accountId ou por nome do banco + método Cartão)
    const bankNorm = normalizeStr(bankName);
    const cardTxs = allTxs
        .filter(t => !t.virtual && (
            (bank.pluggyAccountId && getTxMeta(t, 'accountId', t.pluggyAccountId) === bank.pluggyAccountId) ||
            (normalizeStr(t.conta || '') === bankNorm && (getTxMeta(t, 'accountType', t.pluggyAccountType) === 'CREDIT' || /cartao|cartão/i.test(t.metodo || '')))
        ))
        .sort(compareTxDateTimeDesc);

    if (countEl) {
        const activeCount = cardTxs.filter(t => !isInternalTransfer(t)).length;
        const ignoredCount = cardTxs.length - activeCount;
        countEl.textContent = `${activeCount} contabilizado(s) · ${ignoredCount} ignorado(s)`;
    }

    if (listEl) {
        if (!cardTxs.length) {
            listEl.innerHTML = '<p style="color:var(--text-sec); font-size:13px; text-align:center; padding:18px;">Nenhum lançamento individual encontrado para este cartão. Clique em "Sincronizar API" para atualizar.</p>';
        } else {
            listEl.innerHTML = cardTxs.slice(0, 60).map(t => {
                const ignored = isInternalTransfer(t);
                const isCredit = t.tipo === 'receita';
                return `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 4px; border-bottom:1px solid var(--border); opacity:${ignored ? '0.62' : '1'};">
                        <div style="min-width:0; flex:1;">
                            <div style="font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${esc(t.descricao)}">${esc(t.descricao)}</div>
                            <div style="font-size:11px; color:var(--text-sec); margin-top:2px;">
                                ${formatDate(t.data)}${t.hora ? ' · ' + esc(t.hora) : ''} · ${esc(ignored ? 'Ignorado (Pag. Fatura / Transf.)' : (t.categoria || 'Cartão'))}
                            </div>
                        </div>
                        <div style="text-align:right; flex-shrink:0;">
                            <div class="sensitive-val" style="font-size:13px; font-weight:700; color:${ignored ? 'var(--text-sec)' : (isCredit ? 'var(--success)' : 'var(--error)')};">
                                ${isCredit ? '+ ' : '- '}${formatMoney(t.valor)}
                            </div>
                        </div>
                        <button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px; font-size:11px; flex-shrink:0;" onclick="toggleTxIgnoreFromCardBill('${esc(t.id)}', '${esc(bank.id)}')">
                            ${ignored ? 'Incluir' : 'Ignorar'}
                        </button>
                    </div>
                `;
            }).join('');
        }
    }
}

/* ---------- ANALISADOR DE ENTRADAS, SAÍDAS, TRANSFERÊNCIAS E DUPLICATAS ---------- */
let lastDetectedTransfers = [];

function getDeletedPluggyIds() {
    try {
        const raw = localStorage.getItem('aureon_deleted_pluggy_ids_' + getUserStorageScope());
        return new Set(JSON.parse(raw || '[]'));
    } catch (e) {
        return new Set();
    }
}

function rememberDeletedPluggyId(pluggyTxId) {
    if (!pluggyTxId) return;
    try {
        const set = getDeletedPluggyIds();
        set.add(pluggyTxId);
        // Mantém até 1000 IDs mais recentes para evitar crescer indefinidamente
        const arr = [...set].slice(-1000);
        localStorage.setItem('aureon_deleted_pluggy_ids_' + getUserStorageScope(), JSON.stringify(arr));
    } catch (e) {}
}

function getDismissedAuditKeys() {
    try {
        const raw = localStorage.getItem('aureon_audit_dismissed_' + getUserStorageScope());
        return new Set(JSON.parse(raw || '[]'));
    } catch (e) {
        return new Set();
    }
}

function isMicroYieldTx(t) {
    const val = parseFloat(t.valor) || 0;
    if (val >= 1.0) return false;
    const desc = normalizeStr(`${t.descricao || ''} ${t.categoria || ''}`);
    return /rendim|juros|divid|cashback|cdb|selic|jcp|provent|cofrinho|caixinha|remuner|poupanca|renda fixa|picpay/.test(desc) || t.tipo === 'receita';
}

function makeTransferAuditKey(outId, inId) {
    return `tr:${outId}|${inId}`;
}

function makeDuplicateAuditKey(group) {
    const ids = group.map(i => i.id).sort().join(',');
    return `dup:${group[0].data}|${group[0].tipo}|${(parseFloat(group[0].valor) || 0).toFixed(2)}|${ids}`;
}

async function dismissAuditItem(key) {
    if (!key) return;
    try {
        const set = getDismissedAuditKeys();
        set.add(key);
        localStorage.setItem('aureon_audit_dismissed_' + getUserStorageScope(), JSON.stringify([...set]));
    } catch (e) {}
    await renderCashflowAnalysisModal();
    const txs = await loadTransactions();
    updateDashboardAuditBanner(txs);
    showToast('Marcado como correto! Não aparecerá mais nos alertas.', 'success');
}

async function restoreDismissedAuditItems() {
    try {
        localStorage.removeItem('aureon_audit_dismissed_' + getUserStorageScope());
    } catch (e) {}
    await renderCashflowAnalysisModal();
    const txs = await loadTransactions();
    updateDashboardAuditBanner(txs);
    showToast('Itens marcados como corretos foram restaurados para revisão.', 'info');
}

function analyzeCashflowAnomalies(allTransactions) {
    const dismissed = getDismissedAuditKeys();
    const realMonthTxs = getMonthTransactions(allTransactions).filter(t => !t.virtual);
    const candidates = realMonthTxs.filter(t => !isInternalTransfer(t));

    // 1. Detecta transferências entre contas próprias (ex.: -1449 Itaú -> +1449 Santander em até 2 dias)
    const usedTransferIds = new Set();
    const transfers = [];
    const outs = candidates.filter(t => t.tipo === 'despesa');
    const ins = candidates.filter(t => t.tipo === 'receita');

    outs.forEach(outTx => {
        if (usedTransferIds.has(outTx.id)) return;
        const outVal = parseFloat(outTx.valor) || 0;
        if (outVal < 1.0) return; // Ignora micro-valores (< R$ 1,00) na detecção de transferências
        const outMs = parseTxDate(outTx.data).getTime();
        const outBank = normalizeStr(outTx.conta || '');

        let bestMatch = null;
        let bestScore = -999;
        for (const inTx of ins) {
            if (usedTransferIds.has(inTx.id)) continue;
            const inVal = parseFloat(inTx.valor) || 0;
            if (Math.abs(outVal - inVal) > 0.05) continue;
            const inMs = parseTxDate(inTx.data).getTime();
            const diffDays = Math.abs(inMs - outMs) / (1000 * 60 * 60 * 24);
            if (diffDays > 2.1) continue;

            const inBank = normalizeStr(inTx.conta || '');
            const diffBanks = !!(outBank && inBank && outBank !== inBank);
            const inDescNorm = normalizeStr(inTx.descricao || '');
            const outDescNorm = normalizeStr(outTx.descricao || '');
            const inIsSalary = /salario|folha|holerite|remuneracao|13o|ferias|pro-labore|prolabore/.test(inDescNorm) || inTx.categoria === 'Salário';
            const inHasTransferHint = /pix|transf|ted|doc|titular|propria|aplicac|resgate|recebid|credito em conta/.test(inDescNorm);
            const outHasTransferHint = /pix|transf|ted|doc|titular|propria|aplicac|resgate|enviad/.test(outDescNorm);

            // Nunca parear a perna de entrada com um pagamento explícito de salário quando for na mesma conta
            if (!diffBanks && (inIsSalary || !(inHasTransferHint && outHasTransferHint))) continue;

            let score = (diffBanks ? 100 : 10) - diffDays * 5;
            if (inHasTransferHint) score += 20;
            if (outHasTransferHint) score += 10;
            if (inIsSalary) score -= 85;

            if (score > bestScore) {
                bestScore = score;
                bestMatch = inTx;
            }
        }
        if (bestMatch && bestScore > 0) {
            usedTransferIds.add(outTx.id);
            usedTransferIds.add(bestMatch.id);
            const auditKey = makeTransferAuditKey(outTx.id, bestMatch.id);
            if (!dismissed.has(auditKey)) {
                const diffDays = Math.round(Math.abs(parseTxDate(bestMatch.data).getTime() - outMs) / (1000 * 60 * 60 * 24));
                transfers.push({ auditKey, outTx, inTx: bestMatch, valor: outVal, diffDays });
            }
        }
    });

    // 2. Detecta possíveis duplicatas na mesma data (mesmo valor, mesmo tipo, mesma data)
    //    Ignora micro-rendimentos (< R$ 1,00 como R$ 0,09 de rendimento diário) e grupos já marcados como corretos!
    const duplicates = [];
    const dupGroups = {};
    candidates.forEach(t => {
        if (isMicroYieldTx(t)) return;
        const valKey = (parseFloat(t.valor) || 0).toFixed(2);
        const k = `${t.data}|${t.tipo}|${valKey}`;
        if (!dupGroups[k]) dupGroups[k] = [];
        dupGroups[k].push(t);
    });
    Object.values(dupGroups).forEach(group => {
        if (group.length >= 2) {
            const auditKey = makeDuplicateAuditKey(group);
            if (dismissed.has(auditKey)) return;
            duplicates.push({
                auditKey,
                data: group[0].data,
                tipo: group[0].tipo,
                valor: parseFloat(group[0].valor) || 0,
                items: group
            });
        }
    });

    return { realMonthTxs, transfers, duplicates, dismissedCount: dismissed.size };
}

function updateDashboardAuditBanner(transactions) {
    const banner = document.getElementById('cashflowAuditBanner');
    const titleEl = document.getElementById('cashflowAuditTitle');
    const textEl = document.getElementById('cashflowAuditText');
    if (!banner || !titleEl || !textEl) return;

    const { transfers, duplicates } = analyzeCashflowAnomalies(transactions);
    lastDetectedTransfers = transfers;

    if (!transfers.length && !duplicates.length) {
        banner.style.display = 'none';
        return;
    }

    const parts = [];
    if (transfers.length) {
        const ex = transfers[0];
        parts.push(`${transfers.length} transferência(s) entre suas contas (ex.: ${formatMoney(ex.valor)} de ${ex.outTx.conta || 'Conta'} → ${ex.inTx.conta || 'Conta'})`);
    }
    if (duplicates.length) {
        const ex = duplicates[0];
        parts.push(`${duplicates.length} grupo(s) de lançamentos repetidos na mesma data (ex.: ${ex.items.length}x ${formatMoney(ex.valor)} em ${formatDate(ex.data)})`);
    }
    titleEl.textContent = 'Detectamos movimentações que podem distorcer seus totais';
    textEl.textContent = `Encontramos ${parts.join(' e ')}. Clique em "Revisar & Corrigir" para conciliar em 1 clique.`;
    banner.style.display = 'flex';
}

async function openCashflowAnalysisModal() {
    const modal = document.getElementById('cashflowAnalysisModal');
    if (!modal) return;
    modal.classList.add('open');
    await renderCashflowAnalysisModal();
}

function closeCashflowAnalysisModal() {
    document.getElementById('cashflowAnalysisModal')?.classList.remove('open');
}

async function renderCashflowAnalysisModal() {
    const transactions = await loadTransactions();
    const { realMonthTxs, transfers, duplicates, dismissedCount } = analyzeCashflowAnomalies(transactions);
    lastDetectedTransfers = transfers;

    const restoreBtn = document.getElementById('btnRestoreDismissedAudit');
    if (restoreBtn) {
        restoreBtn.style.display = dismissedCount > 0 ? 'inline-flex' : 'none';
        restoreBtn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> Restaurar marcados como corretos (${dismissedCount})`;
    }

    const periodEl = document.getElementById('cashflowModalPeriod');
    if (periodEl) periodEl.textContent = `${getMonthName(selectedMonth)} de ${selectedYear} — Entradas reais, saídas reais, transferências internas e duplicatas`;

    const confirmed = realMonthTxs.filter(t => (t.status || 'Confirmado') === 'Confirmado');
    const realIn = confirmed.filter(t => t.tipo === 'receita' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const realOut = confirmed.filter(t => t.tipo === 'despesa' && !isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const internalVol = confirmed.filter(t => isInternalTransfer(t)).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
    const netReal = realIn - realOut;

    const summaryEl = document.getElementById('cashflowAuditSummary');
    if (summaryEl) {
        summaryEl.innerHTML = `
            <div class="audit-stat-box"><span>Entradas Reais</span><strong style="color:var(--success);">${formatMoney(realIn)}</strong></div>
            <div class="audit-stat-box"><span>Saídas Reais</span><strong style="color:var(--error);">${formatMoney(realOut)}</strong></div>
            <div class="audit-stat-box"><span>Transf. Internas (neutras)</span><strong style="color:var(--accent);">${formatMoney(internalVol)}</strong></div>
            <div class="audit-stat-box"><span>Saldo Real do Mês</span><strong style="color:${netReal >= 0 ? 'var(--success)' : 'var(--error)'};">${formatMoney(netReal)}</strong></div>
        `;
    }

    // 1. Transferências detectadas
    const fixAllBtn = document.getElementById('btnFixAllTransfers');
    if (fixAllBtn) fixAllBtn.style.display = transfers.length > 0 ? 'inline-flex' : 'none';
    const trList = document.getElementById('auditTransfersList');
    if (trList) {
        if (!transfers.length) {
            trList.innerHTML = '<div class="audit-empty"><i class="fa-solid fa-circle-check"></i> Nenhuma transferência pendente de conciliação neste mês.</div>';
        } else {
            trList.innerHTML = transfers.map(pair => `
                <div class="audit-item-card">
                    <div class="audit-item-meta">
                        <strong>${formatMoney(pair.valor)} · ${esc(pair.outTx.conta || 'Conta A')} → ${esc(pair.inTx.conta || 'Conta B')}</strong>
                        <small>Saída (${formatDateTimeInline(pair.outTx.data, pair.outTx.hora)}): "${esc(pair.outTx.descricao)}"</small>
                        <small>Entrada (${formatDateTimeInline(pair.inTx.data, pair.inTx.hora)}): "${esc(pair.inTx.descricao)}"</small>
                    </div>
                    <div style="display:flex; gap:6px; flex-wrap:wrap; flex-shrink:0;">
                        <button type="button" class="btn btn-outline btn-sm" style="color:var(--success); border-color:rgba(16,185,129,0.35);" onclick="dismissAuditItem('${esc(pair.auditKey)}')" title="Confirmar que estes lançamentos estão corretos">
                            <i class="fa-solid fa-check"></i> Está correto
                        </button>
                        <button type="button" class="btn btn-primary btn-sm" onclick="markPairAsInternalTransfer('${esc(pair.outTx.id)}', '${esc(pair.inTx.id)}')">
                            <i class="fa-solid fa-right-left"></i> É Transf. Interna
                        </button>
                    </div>
                </div>
            `).join('');
        }
    }

    // 2. Duplicatas na mesma data
    const dupList = document.getElementById('auditDuplicatesList');
    if (dupList) {
        if (!duplicates.length) {
            dupList.innerHTML = '<div class="audit-empty"><i class="fa-solid fa-circle-check"></i> Nenhum lançamento duplicado encontrado na mesma data.</div>';
        } else {
            dupList.innerHTML = duplicates.map(grp => `
                <div class="audit-item-card" style="flex-direction:column; align-items:stretch; gap:8px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <strong style="font-size:13px; color:var(--warning);"><i class="fa-solid fa-triangle-exclamation"></i> ${grp.items.length}x ${grp.tipo === 'receita' ? 'Entrada' : 'Saída'} de ${formatMoney(grp.valor)} em ${formatDate(grp.data)}</strong>
                        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                            <span class="tag">${grp.items.map(i => esc(i.conta || 'Manual')).join(' / ')}</span>
                            <button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px; font-size:11px; color:var(--success); border-color:rgba(16,185,129,0.35);" onclick="dismissAuditItem('${esc(grp.auditKey)}')" title="Confirmar que estes lançamentos estão corretos e ignorar aviso">
                                <i class="fa-solid fa-check"></i> Está correto
                            </button>
                        </div>
                    </div>
                    ${grp.items.map(item => `
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:8px 10px; border-radius:9px; background:var(--bg-input); border:1px solid var(--border-color);">
                            <div style="font-size:12px; min-width:180px; flex:1;">
                                <strong style="color:var(--text-main);">${esc(item.descricao)}</strong>
                                <div style="color:var(--text-sec); font-size:11px;">${esc(item.conta || 'Manual')} · ${esc(item.metodo || 'PIX')}${item.hora ? ' · ' + esc(item.hora) : ''} · Origem: ${esc(item.source || 'Manual')}</div>
                            </div>
                            <div style="display:flex; gap:6px; flex-shrink:0;">
                                <button type="button" class="btn btn-outline btn-sm" style="padding:4px 8px; font-size:11px;" onclick="toggleTxInternalTransfer('${esc(item.id)}', true)" title="Marcar como transferência entre suas contas (não soma)"><i class="fa-solid fa-right-left"></i> É Transf.</button>
                                <button type="button" class="btn btn-outline btn-sm" style="padding:4px 8px; font-size:11px; color:var(--error); border-color:rgba(244,63,94,0.35);" onclick="deleteDuplicateFromAudit('${esc(item.id)}')" title="Excluir este lançamento duplicado"><i class="fa-solid fa-trash-can"></i> Excluir</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `).join('');
        }
    }

    // 3. Resumo por banco / conta
    const bankMap = {};
    realMonthTxs.forEach(t => {
        const bName = t.conta || 'Manual / Carteira';
        if (!bankMap[bName]) bankMap[bName] = { inReal: 0, outReal: 0, transfer: 0 };
        const v = parseFloat(t.valor) || 0;
        if (isInternalTransfer(t)) {
            bankMap[bName].transfer += v;
        } else if (t.tipo === 'receita') {
            bankMap[bName].inReal += v;
        } else {
            bankMap[bName].outReal += v;
        }
    });
    const byBankBody = document.getElementById('auditByBankBody');
    if (byBankBody) {
        const entries = Object.entries(bankMap);
        if (!entries.length) {
            byBankBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-sec);">Sem movimentações neste mês.</td></tr>';
        } else {
            byBankBody.innerHTML = entries.map(([bankName, stats]) => {
                const net = stats.inReal - stats.outReal;
                return `
                    <tr>
                        <td><div style="display:flex; align-items:center; gap:8px;">${getBankLogoHTML(bankName, '', 'xs')}<strong>${esc(bankName)}</strong></div></td>
                        <td style="color:var(--success); font-weight:600;">${formatMoney(stats.inReal)}</td>
                        <td style="color:var(--error); font-weight:600;">${formatMoney(stats.outReal)}</td>
                        <td style="color:var(--accent);">${formatMoney(stats.transfer)}</td>
                        <td style="font-weight:700; color:${net >= 0 ? 'var(--success)' : 'var(--error)'};">${formatMoney(net)}</td>
                    </tr>
                `;
            }).join('');
        }
    }
}

async function markPairAsInternalTransfer(outId, inId) {
    try {
        await upsertDoc('transactions', { id: outId, ignorarNosTotais: true, categoria: 'Transferência Interna' });
        await upsertDoc('transactions', { id: inId, ignorarNosTotais: true, categoria: 'Transferência Interna' });
        invalidateAndRefreshCurrent();
        await renderCashflowAnalysisModal();
        showToast('Transferência entre suas contas conciliada! Não inflará mais receitas nem despesas.', 'success');
    } catch (err) {
        showToast('Erro ao conciliar transferência: ' + err.message, 'error');
    }
}

async function markAllDetectedTransfers() {
    if (!lastDetectedTransfers.length) return;
    try {
        for (const pair of lastDetectedTransfers) {
            await upsertDoc('transactions', { id: pair.outTx.id, ignorarNosTotais: true, categoria: 'Transferência Interna' });
            await upsertDoc('transactions', { id: pair.inTx.id, ignorarNosTotais: true, categoria: 'Transferência Interna' });
        }
        invalidateAndRefreshCurrent();
        await renderCashflowAnalysisModal();
        showToast(`${lastDetectedTransfers.length} transferência(s) interna(s) conciliada(s) com sucesso!`, 'success');
    } catch (err) {
        showToast('Erro ao conciliar transferências: ' + err.message, 'error');
    }
}

async function toggleTxInternalTransfer(txId, fromAuditModal = false) {
    if (!txId || txId.startsWith('virt_')) {
        showToast('Edite o lançamento original para alterar uma recorrência.', 'info');
        return;
    }
    const txs = await fetchCollection('transactions');
    const tx = txs.find(t => t.id === txId);
    if (!tx) return;
    const nextTransfer = !isInternalTransfer(tx);
    const nextCat = nextTransfer ? 'Transferência Interna' : autoCategorize(tx.descricao, tx.tipo).cat;
    await upsertDoc('transactions', {
        id: tx.id,
        ignorarNosTotais: nextTransfer,
        categoria: nextCat
    });
    invalidateAndRefreshCurrent();
    if (fromAuditModal) await renderCashflowAnalysisModal();
    showToast(
        nextTransfer
            ? `"${tx.descricao}" marcada como Transferência Interna (não soma nos totais).`
            : `"${tx.descricao}" voltou a somar nos totais (${nextCat}).`,
        'success'
    );
}

function deleteDuplicateFromAudit(txId) {
    showConfirm('Excluir este lançamento duplicado permanentemente?', async () => {
        const all = await fetchCollection('transactions');
        const target = all.find(t => t.id === txId);
        if (target?.pluggyTxId) rememberDeletedPluggyId(target.pluggyTxId);
        await removeDoc('transactions', txId);
        await renderCashflowAnalysisModal();
        invalidateAndRefreshCurrent();
        showToast('Lançamento duplicado excluído!', 'success');
    });
}

async function editTransaction(id) {
    const txs = await loadTransactions();
    const found = txs.find(t => t.id === id);
    if (!found) return;
    const editId = found.virtual ? '' : found.id;
    openTransactionModal(found.tipo, editId, found);
}

async function confirmTransaction(id) {
    const txs = await loadTransactions();
    const found = txs.find(t => t.id === id);
    if (!found) return;
    const payload = { ...found, status: 'Confirmado' };
    if (found.virtual) delete payload.id;
    delete payload.virtual;
    await upsertDoc('transactions', payload);
    invalidateAndRefreshCurrent();
    showToast('Transação confirmada!', 'success');
}

function deleteTransaction(id) {
    if (id.startsWith('virt_')) {
        showToast('Transações virtuais recorrentes somem ao remover a transação original.', 'info');
        return;
    }
    showConfirm('Excluir esta transação permanentemente?', async () => {
        const all = await fetchCollection('transactions');
        const target = all.find(t => t.id === id);
        if (target?.pluggyTxId) rememberDeletedPluggyId(target.pluggyTxId);
        await removeDoc('transactions', id);
        if (document.getElementById('cashflowAnalysisModal')?.classList.contains('open')) {
            await renderCashflowAnalysisModal();
        }
        invalidateAndRefreshCurrent();
        showToast('Transação excluída.', 'info');
    });
}

/* ---------- MODALS: INVESTMENT, BUDGET, GOAL, DEBT, PROFILE ---------- */
async function openInvestmentModal(editId) {
    document.getElementById('investmentModal').classList.add('open');
    document.getElementById('investmentId').value = editId || '';
    if (editId) {
        const list = await loadInvestments();
        const item = list.find(x => x.id === editId);
        if (item) {
            document.getElementById('investmentModalTitle').textContent = 'Editar Ativo';
            document.getElementById('invNome').value = item.nome || '';
            document.getElementById('invClasse').value = item.classe || 'Renda Fixa';
            document.getElementById('invCorretora').value = item.corretora || '';
            document.getElementById('invValor').value = item.valor || '';
            document.getElementById('invRentabilidade').value = item.rentabilidade || '';
            document.getElementById('invDividendos').value = item.dividendos || '';
            return;
        }
    }
    document.getElementById('investmentModalTitle').textContent = 'Novo Investimento';
    document.getElementById('invNome').value = '';
    document.getElementById('invClasse').value = 'Renda Fixa';
    document.getElementById('invCorretora').value = 'XP Investimentos';
    document.getElementById('invValor').value = '';
    document.getElementById('invRentabilidade').value = marketRates.cdi.toFixed(2);
    document.getElementById('invDividendos').value = '';
}
function closeInvestmentModal() { document.getElementById('investmentModal').classList.remove('open'); }
async function saveInvestment() {
    if (_core.clearFormErrors) _core.clearFormErrors('investmentModal');
    const id = document.getElementById('investmentId').value;
    const nome = document.getElementById('invNome').value.trim();
    const classe = document.getElementById('invClasse').value;
    const corretora = document.getElementById('invCorretora').value.trim();
    const rawValor = parseFloat(String(document.getElementById('invValor').value || '').replace(',', '.'));
    const valor = roundCents(rawValor);
    const rentabilidade = roundCents(parseFloat(document.getElementById('invRentabilidade').value) || 0);
    const dividendos = roundCents(Math.max(0, parseFloat(document.getElementById('invDividendos').value) || 0));
    let hasErr = false;
    if (!nome) { if (_core.setFieldError) _core.setFieldError('invNome', 'Informe o nome do ativo.'); hasErr = true; }
    if (!Number.isFinite(rawValor) || valor <= 0) { if (_core.setFieldError) _core.setFieldError('invValor', 'Informe um valor investido maior que zero.'); hasErr = true; }
    if (hasErr) { if (_core.focusFirstInvalid) _core.focusFirstInvalid('investmentModal'); showToast('Revise os campos do investimento.', 'warning'); return; }
    const payload = { nome, classe, corretora, valor, rentabilidade, dividendos };
    if (id) payload.id = id;
    await upsertDoc('investments', payload);
    closeInvestmentModal();
    invalidateAndRefreshCurrent();
    showToast('Ativo salvo na carteira!', 'success');
}
function deleteInvestment(id) {
    showConfirm('Remover este ativo da carteira?', async () => {
        await removeDoc('investments', id);
        invalidateAndRefreshCurrent();
        showToast('Ativo removido.', 'info');
    });
}

async function openBudgetModal(editId) {
    document.getElementById('budgetModal').classList.add('open');
    document.getElementById('budgetId').value = editId || '';
    if (editId) {
        const list = await loadBudgets();
        const b = list.find(x => x.id === editId);
        if (b) {
            document.getElementById('budgetModalTitle').textContent = 'Editar Orçamento';
            document.getElementById('budgetCategoria').value = b.categoria;
            document.getElementById('budgetLimite').value = b.limite;
            return;
        }
    }
    document.getElementById('budgetModalTitle').textContent = 'Novo Orçamento';
    document.getElementById('budgetCategoria').value = 'Alimentação';
    document.getElementById('budgetLimite').value = '';
}
function closeBudgetModal() { document.getElementById('budgetModal').classList.remove('open'); }
async function saveBudget() {
    if (_core.clearFormErrors) _core.clearFormErrors('budgetModal');
    const id = document.getElementById('budgetId').value;
    const categoria = document.getElementById('budgetCategoria').value;
    const rawLim = parseFloat(String(document.getElementById('budgetLimite').value || '').replace(',', '.'));
    const limite = roundCents(rawLim);
    if (!Number.isFinite(rawLim) || limite <= 0) {
        if (_core.setFieldError) _core.setFieldError('budgetLimite', 'Defina um limite mensal maior que R$ 0,00.');
        if (_core.focusFirstInvalid) _core.focusFirstInvalid('budgetModal');
        showToast('Defina um limite válido.', 'warning');
        return;
    }
    const payload = { categoria, limite };
    if (id) payload.id = id;
    await upsertDoc('budgets', payload);
    closeBudgetModal();
    invalidateAndRefreshCurrent();
    showToast('Orçamento salvo!', 'success');
}
function deleteBudget(id) {
    showConfirm('Excluir este limite de orçamento?', async () => {
        await removeDoc('budgets', id);
        invalidateAndRefreshCurrent();
        showToast('Orçamento removido.', 'info');
    });
}

async function openGoalModal(editId) {
    document.getElementById('goalModal').classList.add('open');
    document.getElementById('goalId').value = editId || '';
    if (editId) {
        const list = await loadGoals();
        const g = list.find(x => x.id === editId);
        if (g) {
            document.getElementById('goalModalTitle').textContent = 'Editar Meta';
            document.getElementById('goalTitulo').value = g.titulo || '';
            document.getElementById('goalAlvo').value = g.valorAlvo || '';
            document.getElementById('goalAtual').value = g.valorAtual || 0;
            document.getElementById('goalPrazo').value = g.prazo || '';
            document.getElementById('goalIcone').value = g.icone || 'fa-shield-halved';
            return;
        }
    }
    document.getElementById('goalModalTitle').textContent = 'Nova Meta';
    document.getElementById('goalTitulo').value = '';
    document.getElementById('goalAlvo').value = '';
    document.getElementById('goalAtual').value = '0';
    document.getElementById('goalPrazo').value = '';
    document.getElementById('goalIcone').value = 'fa-shield-halved';
}
function closeGoalModal() { document.getElementById('goalModal').classList.remove('open'); }
async function saveGoal() {
    if (_core.clearFormErrors) _core.clearFormErrors('goalModal');
    const id = document.getElementById('goalId').value;
    const titulo = document.getElementById('goalTitulo').value.trim();
    const rawAlvo = parseFloat(String(document.getElementById('goalAlvo').value || '').replace(',', '.'));
    const valorAlvo = roundCents(rawAlvo);
    const rawAtual = parseFloat(String(document.getElementById('goalAtual').value || '0').replace(',', '.'));
    const valorAtual = roundCents(Math.max(0, Number.isFinite(rawAtual) ? rawAtual : 0));
    const prazo = document.getElementById('goalPrazo').value;
    const icone = document.getElementById('goalIcone').value;
    let hasErr = false;
    if (!titulo) { if (_core.setFieldError) _core.setFieldError('goalTitulo', 'Dê um nome para sua meta.'); hasErr = true; }
    if (!Number.isFinite(rawAlvo) || valorAlvo <= 0) { if (_core.setFieldError) _core.setFieldError('goalAlvo', 'Informe um valor alvo maior que R$ 0,00.'); hasErr = true; }
    if (prazo && _core.isValidIsoDate && !_core.isValidIsoDate(prazo)) { if (_core.setFieldError) _core.setFieldError('goalPrazo', 'Informe uma data de prazo válida.'); hasErr = true; }
    if (hasErr) { if (_core.focusFirstInvalid) _core.focusFirstInvalid('goalModal'); showToast('Revise os campos da meta.', 'warning'); return; }
    const payload = { titulo, valorAlvo, valorAtual, prazo, icone };
    if (id) payload.id = id;
    await upsertDoc('goals', payload);
    closeGoalModal();
    invalidateAndRefreshCurrent();
    showToast('Meta salva!', 'success');
}
function deleteGoal(id) {
    showConfirm('Excluir esta meta financeira?', async () => {
        await removeDoc('goals', id);
        invalidateAndRefreshCurrent();
        showToast('Meta excluída.', 'info');
    });
}
async function openGoalDepositModal(id) {
    const goals = await loadGoals();
    const g = goals.find(x => x.id === id);
    const title = g ? g.titulo : 'Meta';
    document.getElementById('goalDepositId').value = id;
    document.getElementById('goalDepositTitle').textContent = 'Aportar em: ' + title;
    document.getElementById('goalDepositAmount').value = '';
    document.getElementById('goalDepositModal').classList.add('open');
}
function closeGoalDepositModal() { document.getElementById('goalDepositModal').classList.remove('open'); }
async function confirmGoalDeposit() {
    if (_core.clearFormErrors) _core.clearFormErrors('goalDepositModal');
    const id = document.getElementById('goalDepositId').value;
    const rawAmount = parseFloat(String(document.getElementById('goalDepositAmount').value || '').replace(',', '.'));
    const amount = roundCents(rawAmount);
    if (!Number.isFinite(rawAmount) || amount <= 0) {
        if (_core.setFieldError) _core.setFieldError('goalDepositAmount', 'Informe um valor de aporte maior que R$ 0,00.');
        if (_core.focusFirstInvalid) _core.focusFirstInvalid('goalDepositModal');
        showToast('Informe um valor válido para aporte.', 'warning');
        return;
    }
    const goals = await loadGoals();
    const g = goals.find(x => x.id === id);
    if (!g) return;
    g.valorAtual = addMoney(g.valorAtual || 0, amount);
    await upsertDoc('goals', g);
    closeGoalDepositModal();
    invalidateAndRefreshCurrent();
    showToast(`Aporte de ${formatMoney(amount)} registrado na meta!`, 'success');
}

async function openDebtModal(editId) {
    document.getElementById('debtModal').classList.add('open');
    document.getElementById('debtId').value = editId || '';
    if (editId) {
        const list = await loadDebts();
        const d = list.find(x => x.id === editId);
        if (d) {
            document.getElementById('debtModalTitle').textContent = 'Editar Dívida';
            document.getElementById('debtNome').value = d.nome || '';
            document.getElementById('debtTotal').value = d.valorTotal || '';
            document.getElementById('debtOriginal').value = d.valorOriginal || d.valorTotal || '';
            document.getElementById('debtTaxa').value = d.taxaJuros || '';
            document.getElementById('debtMensal').value = d.pagamentoMensal || '';
            return;
        }
    }
    document.getElementById('debtModalTitle').textContent = 'Nova Dívida';
    document.getElementById('debtNome').value = '';
    document.getElementById('debtTotal').value = '';
    document.getElementById('debtOriginal').value = '';
    document.getElementById('debtTaxa').value = '';
    document.getElementById('debtMensal').value = '';
}
function closeDebtModal() { document.getElementById('debtModal').classList.remove('open'); }
async function saveDebt() {
    if (_core.clearFormErrors) _core.clearFormErrors('debtModal');
    const id = document.getElementById('debtId').value;
    const nome = document.getElementById('debtNome').value.trim();
    const rawTotal = parseFloat(String(document.getElementById('debtTotal').value || '').replace(',', '.'));
    const valorTotal = roundCents(rawTotal);
    const valorOriginal = roundCents(parseFloat(document.getElementById('debtOriginal').value) || valorTotal);
    const taxaJuros = roundCents(Math.max(0, parseFloat(document.getElementById('debtTaxa').value) || 0));
    const pagamentoMensal = roundCents(Math.max(0, parseFloat(document.getElementById('debtMensal').value) || 0));
    let hasErr = false;
    if (!nome) { if (_core.setFieldError) _core.setFieldError('debtNome', 'Informe o nome da dívida.'); hasErr = true; }
    if (!Number.isFinite(rawTotal) || valorTotal <= 0) { if (_core.setFieldError) _core.setFieldError('debtTotal', 'Informe um saldo devedor maior que zero.'); hasErr = true; }
    if (hasErr) { if (_core.focusFirstInvalid) _core.focusFirstInvalid('debtModal'); showToast('Revise os campos da dívida.', 'warning'); return; }
    const payload = { nome, valorTotal, valorOriginal, taxaJuros, pagamentoMensal };
    if (id) payload.id = id;
    await upsertDoc('debts', payload);
    closeDebtModal();
    invalidateAndRefreshCurrent();
    showToast('Dívida salva!', 'success');
}
async function payDebtInstallment(id) {
    const debts = await loadDebts();
    const d = debts.find(x => x.id === id);
    if (!d) return;
    const pmt = roundCents(d.pagamentoMensal || 0);
    if (pmt <= 0) { showToast('Parcela mensal não configurada.', 'warning'); return; }
    d.valorTotal = Math.max(0, subMoney(d.valorTotal || 0, pmt));
    await upsertDoc('debts', d);
    invalidateAndRefreshCurrent();
    showToast(`Parcela de ${formatMoney(pmt)} amortizada em "${d.nome}"!`, 'success');
}
function deleteDebt(id) {
    showConfirm('Remover este contrato de dívida?', async () => {
        await removeDoc('debts', id);
        invalidateAndRefreshCurrent();
        showToast('Dívida removida.', 'info');
    });
}

function openProfileModal(editId) {
    const dd = document.getElementById('profileDropdown');
    if (dd) dd.style.display = 'none';
    toggleSidebar(false);

    const modal = document.getElementById('profileModal');
    if (!modal) return;
    modal.classList.add('open');

    const existing = editId ? profiles.find(p => p.id === editId) : null;
    document.getElementById('profileId').value = existing ? existing.id : '';
    document.getElementById('profileNome').value = existing ? (existing.nome || '') : '';
    document.getElementById('profileTipo').value = existing ? (existing.tipo || 'Pessoal') : 'Pessoal';
    document.getElementById('profileModalTitle').textContent = existing ? 'Editar Perfil' : 'Novo Perfil';

    const delBtn = document.getElementById('btnDeleteProfileModal');
    if (delBtn) {
        delBtn.style.display = (existing && profiles.length > 1) ? 'inline-flex' : 'none';
    }
    setTimeout(() => document.getElementById('profileNome')?.focus(), 80);
}
function closeProfileModal() { document.getElementById('profileModal').classList.remove('open'); }
async function saveProfile() {
    const id = document.getElementById('profileId').value.trim();
    const nome = document.getElementById('profileNome').value.trim().slice(0, 78);
    const tipo = document.getElementById('profileTipo').value || 'Pessoal';
    if (!nome) { showToast('Informe o nome do perfil.', 'warning'); return; }

    try {
        if (shouldUseLocalOnly()) {
            const list = safeGetJSON('aureon_local_profiles', null) || safeGetJSON('nexus_local_profiles', []);
            const newId = id || ('prof_' + Date.now());
            if (id) {
                const idx = list.findIndex(x => x.id === id);
                if (idx >= 0) list[idx] = { ...list[idx], nome, tipo };
                else list.push({ id, nome, tipo });
            } else {
                list.push({ id: newId, nome, tipo });
            }
            safeSetJSON('aureon_local_profiles', list);
        } else {
            const ref = db.collection('users').doc(currentUser.uid).collection('profiles');
            if (id) await ref.doc(id).set({ nome, tipo }, { merge: true });
            else await ref.add({ nome, tipo, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
        }
        closeProfileModal();
        await loadProfiles();
        invalidateAndRefreshCurrent();
        showToast(id ? `Perfil "${nome}" atualizado!` : `Perfil "${nome}" criado!`, 'success');
    } catch (err) {
        showToast(translateFirebaseError(err), 'error');
    }
}

function deleteCustomProfile(id) {
    if (!id) return;
    if (profiles.length <= 1) {
        showToast('Você precisa manter pelo menos 1 perfil na conta.', 'warning');
        return;
    }
    const dd = document.getElementById('profileDropdown');
    if (dd) dd.style.display = 'none';
    closeProfileModal();
    toggleSidebar(false);

    const pName = profiles.find(p => p.id === id)?.nome || 'este perfil';
    showConfirm(`Excluir permanentemente o perfil "${pName}" e todos os lançamentos/bancos salvos nele?`, async () => {
        if (shouldUseLocalOnly()) {
            const list = (safeGetJSON('aureon_local_profiles', null) || safeGetJSON('nexus_local_profiles', [])).filter(x => x.id !== id);
            safeSetJSON('aureon_local_profiles', list);
            try { localStorage.removeItem(getLocalStoreKey(id)); } catch (e) {}
        } else {
            try {
                const profileRef = db.collection('users').doc(currentUser.uid).collection('profiles').doc(id);
                const subCols = ['transactions', 'banks', 'investments', 'budgets', 'goals', 'debts'];
                for (const col of subCols) {
                    const snap = await profileRef.collection(col).get();
                    if (!snap.empty) {
                        for (let i = 0; i < snap.docs.length; i += 400) {
                            const batch = db.batch();
                            snap.docs.slice(i, i + 400).forEach(doc => batch.delete(doc.ref));
                            await batch.commit();
                        }
                    }
                }
                try {
                    await profileRef.delete();
                } catch (delErr) {
                    // Fallback compatível caso o usuário ainda tenha firestore.rules antiga bloqueando delete em 'default'
                    if (delErr?.code === 'permission-denied') {
                        await profileRef.set({ nome: '__REMOVIDO__', tipo: 'archived', archived: true }, { merge: true });
                    } else {
                        throw delErr;
                    }
                }
            } catch (err) {
                showToast(translateFirebaseError(err), 'error');
                return;
            }
        }
        if (currentProfileId === id) {
            const fallback = profiles.find(p => p.id !== id);
            currentProfileId = fallback ? fallback.id : 'default';
            localStorage.setItem('aureonProfileId', currentProfileId);
        }
        await loadProfiles();
        invalidateAndRefreshCurrent();
        showToast(`Perfil "${pName}" e seus dados foram removidos.`, 'success');
    });
}

/* ---------- CONFIRM MODAL & OVERLAY CLICK CLOSE ---------- */
function showConfirm(msg, callback) {
    document.getElementById('confirmMsg').textContent = msg;
    document.getElementById('confirmModal').classList.add('open');
    confirmCallback = callback;
    document.getElementById('confirmBtn').onclick = function () {
        const cb = confirmCallback;
        closeConfirmModal();
        if (cb) cb();
    };
}
function closeConfirmModal() {
    document.getElementById('confirmModal').classList.remove('open');
    confirmCallback = null;
}

['bankModal', 'transactionModal', 'goalModal', 'goalDepositModal', 'budgetModal', 'investmentModal', 'debtModal', 'profileModal', 'cashflowAnalysisModal', 'cardBillModal', 'confirmModal'].forEach(mId => {
    const el = document.getElementById(mId);
    if (el) {
        el.addEventListener('click', function (e) {
            if (e.target === this) this.classList.remove('open');
        });
    }
});

/* ---------- SEARCH ---------- */
let searchBound = false;
function setupSearch() {
    if (searchBound) return;
    searchBound = true;
    const input = document.getElementById('globalSearchInput');
    if (!input) return;
    input.addEventListener('input', function () {
        const q = this.value.toLowerCase().trim();
        const active = document.querySelector('.page.active');
        if (!active) return;
        active.querySelectorAll('tbody tr').forEach(tr => {
            tr.style.display = (!q || tr.textContent.toLowerCase().includes(q)) ? '' : 'none';
        });
        active.querySelectorAll('#budgetsContainer .card, #goalsContainer .card, #connectedBanksGrid .bank-card').forEach(card => {
            card.style.display = (!q || card.textContent.toLowerCase().includes(q)) ? '' : 'none';
        });
    });
}

/* ---------- NOTIFICATIONS ---------- */
let notifBound = false;
function setupNotifications() {
    if (notifBound) return;
    notifBound = true;
    const btn = document.querySelector('.notification-btn');
    const popup = document.getElementById('notifPopup');
    if (!btn || !popup) return;

    btn.addEventListener('click', async function (e) {
        e.stopPropagation();
        if (popup.classList.contains('open')) {
            popup.classList.remove('open');
            return;
        }
        await updateNotifications();
        popup.classList.add('open');
    });

    document.addEventListener('click', function (e) {
        if (popup.classList.contains('open') && !popup.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
            popup.classList.remove('open');
        }
    });
}

async function updateNotifications() {
    const list = document.getElementById('notifList');
    const countEl = document.getElementById('notifCount');
    const badge = document.getElementById('notifBadge');
    if (!list) return;

    const [transactions, budgets] = await Promise.all([loadTransactions(), loadBudgets()]);
    const items = [];
    const now = new Date();

    transactions.forEach(t => {
        const d = parseTxDate(t.data);
        const diffDays = Math.ceil((d - now) / (1000 * 60 * 60 * 24));
        const st = t.status || 'Confirmado';
        if (st === 'Pendente' && diffDays < 0) {
            items.push({ icon: 'fa-triangle-exclamation', color: 'var(--error)', text: `${t.descricao} (${formatMoney(t.valor)})`, small: `Em atraso desde ${formatDate(t.data)}` });
        } else if (st === 'Pendente' && diffDays >= 0 && diffDays <= 7) {
            items.push({ icon: 'fa-clock', color: 'var(--warning)', text: `${t.descricao} (${formatMoney(t.valor)})`, small: `Vence em ${formatDate(t.data)} (${diffDays === 0 ? 'hoje' : diffDays + ' dias'})` });
        }
    });

    if (userPrefs.budgetAlerts !== false) {
        const monthExp = getMonthTransactions(transactions).filter(t => t.tipo === 'despesa');
        budgets.forEach(b => {
            const spent = monthExp.filter(t => t.categoria === b.categoria).reduce((s, t) => s + (parseFloat(t.valor) || 0), 0);
            const pct = (spent / (parseFloat(b.limite) || 1)) * 100;
            if (pct >= 80) {
                items.push({ icon: 'fa-gauge-high', color: pct >= 100 ? 'var(--error)' : 'var(--warning)', text: `Orçamento ${b.categoria}: ${pct.toFixed(0)}% utilizado`, small: `${formatMoney(spent)} de ${formatMoney(b.limite)}` });
            }
        });
    }

    if (countEl) countEl.textContent = items.length;
    if (badge) badge.classList.toggle('visible', items.length > 0);
    list.innerHTML = items.length
        ? items.map(i => `<div class="notif-item"><div class="notif-icon"><i class="fa-solid ${i.icon}" style="color:${i.color}"></i></div><div class="notif-text">${esc(i.text)}<small>${esc(i.small)}</small></div></div>`).join('')
        : '<div class="notif-empty">Nenhum alerta financeiro no momento.</div>';
}

/* ---------- MODERN INTERACTIVE EFFECTS & KEYBOARD SHORTCUTS ---------- */
function setupSpotlightEffects() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.addEventListener('pointermove', e => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const target = e.target.closest('.card, .bank-card, .exec-banner, .quick-action-btn');
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        target.style.setProperty('--mouse-x', x + 'px');
        target.style.setProperty('--mouse-y', y + 'px');

        if (target.classList.contains('kpi-card') || target.classList.contains('quick-action-btn')) {
            const rx = ((y / rect.height) - 0.5) * -4;
            const ry = ((x / rect.width) - 0.5) * 4;
            target.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
        }
    }, { passive: true });

    document.addEventListener('pointerout', e => {
        const target = e.target.closest('.kpi-card, .quick-action-btn');
        if (target && !target.contains(e.relatedTarget)) {
            target.style.transform = '';
        }
    }, { passive: true });
}

function setupKeyboardShortcuts() {
    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            const search = document.getElementById('globalSearchInput');
            if (search) { search.focus(); search.select(); }
        }
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay.open').forEach(m => m.classList.remove('open'));
            const popup = document.getElementById('notifPopup');
            if (popup) popup.classList.remove('open');
            const dd = document.getElementById('profileDropdown');
            if (dd) dd.style.display = 'none';
            toggleSidebar(false);
        }
    });

    const loginPwd = document.getElementById('loginPassword');
    if (loginPwd) loginPwd.addEventListener('keydown', e => { if (e.key === 'Enter') handleLogin(); });

    const regConfirm = document.getElementById('regPasswordConfirm');
    if (regConfirm) regConfirm.addEventListener('keydown', e => { if (e.key === 'Enter') handleRegister(); });

    const unlockPwd = document.getElementById('unlockPasswordInput');
    if (unlockPwd) unlockPwd.addEventListener('keydown', e => { if (e.key === 'Enter') unlockSession(); });
}

function setupMobileGestures() {
    const sb = document.getElementById('appSidebar');
    if (!sb) return;
    let startX = 0;
    let startY = 0;
    sb.addEventListener('touchstart', e => {
        if (!sb.classList.contains('open') || !e.touches.length) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
    }, { passive: true });
    sb.addEventListener('touchend', e => {
        if (!sb.classList.contains('open') || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = Math.abs(e.changedTouches[0].clientY - startY);
        if (dx < -55 && dy < 70) toggleSidebar(false);
    }, { passive: true });
}

/* ---------- INIT ---------- */
applyPreferencesUI();
updatePeriodLabel();
chartDefaults();
setupSpotlightEffects();
setupMobileGestures();
setupKeyboardShortcuts();
setupInactivityAutoLock();
fetchLiveMarketData();
checkAuth();
