/* ============================================================
   AUREON CORE UTILS — Módulo independente de:
   - Matemática monetária segura em centavos (evita 0.1 + 0.2)
   - Formatação BRL/USD/EUR com Intl.NumberFormat em cache
   - Persistência blindada em localStorage (try/catch)
   - Validação inline de formulários (com foco e feedback claro)
   - Acessibilidade de modais (ESC + restauração de foco)
   ============================================================ */

(function (global) {
    'use strict';

    /* ---------- 1. MATEMÁTICA MONETÁRIA EM CENTAVOS ---------- */
    function toCents(val) {
        const n = typeof val === 'number' ? val : parseFloat(String(val ?? '').replace(',', '.'));
        if (!Number.isFinite(n)) return 0;
        return Math.round((n + Number.EPSILON) * 100);
    }

    function fromCents(cents) {
        if (!Number.isFinite(cents)) return 0;
        const v = Math.round(cents) / 100;
        return Object.is(v, -0) ? 0 : v;
    }

    function roundCents(val) {
        return fromCents(toCents(val));
    }

    function addMoney(a, b) {
        return fromCents(toCents(a) + toCents(b));
    }

    function subMoney(a, b) {
        return fromCents(toCents(a) - toCents(b));
    }

    function sumMoney(items, getter) {
        if (!Array.isArray(items) || !items.length) return 0;
        let totalCents = 0;
        for (let i = 0; i < items.length; i++) {
            const raw = getter ? getter(items[i]) : items[i];
            totalCents += toCents(raw);
        }
        return fromCents(totalCents);
    }

    /* ---------- 2. FORMATAÇÃO DE MOEDA (Intl.NumberFormat EM CACHE) ---------- */
    const currencyFormatters = {
        BRL: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }),
        USD: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }),
        EUR: new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
    };

    function formatCurrencyBRL(val, currency = 'BRL', rates = null) {
        let num = roundCents(val);
        const cur = currencyFormatters[currency] ? currency : 'BRL';
        if (cur === 'USD' && rates && rates.usd > 0) num = roundCents(num / rates.usd);
        else if (cur === 'EUR' && rates && rates.eur > 0) num = roundCents(num / rates.eur);
        if (Math.abs(num) < 0.005) num = 0; // Nunca exibe "-R$ 0,00"
        return currencyFormatters[cur].format(num);
    }

    /* ---------- 3. PERSISTÊNCIA SEGURA EM localStorage ---------- */
    function safeStorageGet(key, fallback = null) {
        try {
            const v = global.localStorage.getItem(key);
            return v === null ? fallback : v;
        } catch (e) {
            return fallback;
        }
    }

    function safeStorageSet(key, value) {
        try {
            global.localStorage.setItem(key, String(value));
            return true;
        } catch (e) {
            console.warn('localStorage indisponível/cheio:', e.message);
            return false;
        }
    }

    function safeStorageRemove(key) {
        try {
            global.localStorage.removeItem(key);
            return true;
        } catch (e) {
            return false;
        }
    }

    function safeStorageGetJSON(key, fallback = null) {
        try {
            const raw = global.localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return parsed === null || parsed === undefined ? fallback : parsed;
        } catch (e) {
            console.warn(`Dados corrompidos em localStorage[${key}], restaurando padrão:`, e.message);
            return fallback;
        }
    }

    function safeStorageSetJSON(key, obj) {
        try {
            global.localStorage.setItem(key, JSON.stringify(obj));
            return true;
        } catch (e) {
            console.warn(`Falha ao salvar localStorage[${key}]:`, e.message);
            return false;
        }
    }

    /* ---------- 4. VALIDAÇÃO INLINE DE FORMULÁRIOS ---------- */
    function isValidIsoDate(str) {
        if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
        const [y, m, d] = str.split('-').map(Number);
        if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    }

    function clearFormErrors(rootEl) {
        const scope = typeof rootEl === 'string' ? document.getElementById(rootEl) : (rootEl || document);
        if (!scope) return;
        scope.querySelectorAll('.field-invalid').forEach(el => {
            el.classList.remove('field-invalid');
            el.removeAttribute('aria-invalid');
        });
        scope.querySelectorAll('.field-error-msg').forEach(el => el.remove());
    }

    function setFieldError(inputOrId, message) {
        const el = typeof inputOrId === 'string' ? document.getElementById(inputOrId) : inputOrId;
        if (!el) return false;
        el.classList.add('field-invalid');
        el.setAttribute('aria-invalid', 'true');

        const parent = el.closest('.form-group') || el.parentElement;
        if (parent) {
            let msgEl = parent.querySelector('.field-error-msg');
            if (!msgEl) {
                msgEl = document.createElement('div');
                msgEl.className = 'field-error-msg';
                msgEl.setAttribute('role', 'alert');
                parent.appendChild(msgEl);
            }
            msgEl.textContent = message;
        }

        const clearOnEdit = () => {
            el.classList.remove('field-invalid');
            el.removeAttribute('aria-invalid');
            const p = el.closest('.form-group') || el.parentElement;
            const m = p && p.querySelector('.field-error-msg');
            if (m) m.remove();
        };
        el.addEventListener('input', clearOnEdit, { once: true });
        el.addEventListener('change', clearOnEdit, { once: true });
        return false;
    }

    function focusFirstInvalid(rootEl) {
        const scope = typeof rootEl === 'string' ? document.getElementById(rootEl) : (rootEl || document);
        if (!scope) return;
        const first = scope.querySelector('.field-invalid');
        if (first && typeof first.focus === 'function') {
            first.focus();
            first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    /* ---------- 5. GERENCIADOR DE FOCO & TECLA ESC EM MODAIS ---------- */
    let lastTriggerEl = null;

    function setupModalAccessibility() {
        // Rastreia abertura/fechamento de qualquer .modal-overlay para focar input e restaurar foco ao fechar
        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type !== 'attributes' || m.attributeName !== 'class') continue;
                const overlay = m.target;
                if (!overlay.classList || !overlay.classList.contains('modal-overlay')) continue;
                const isOpen = overlay.classList.contains('open');
                if (isOpen) {
                    const active = document.activeElement;
                    if (active && !overlay.contains(active)) lastTriggerEl = active;
                    const focusable = overlay.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button.close-modal');
                    if (focusable) {
                        requestAnimationFrame(() => {
                            try { focusable.focus({ preventScroll: true }); } catch (e) {}
                        });
                    }
                } else {
                    const anyStillOpen = document.querySelector('.modal-overlay.open');
                    if (!anyStillOpen && lastTriggerEl && document.contains(lastTriggerEl)) {
                        const targetToRestore = lastTriggerEl;
                        lastTriggerEl = null;
                        requestAnimationFrame(() => {
                            try { targetToRestore.focus({ preventScroll: true }); } catch (e) {}
                        });
                    }
                }
            }
        });

        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });
        });

        // Fecha o modal de maior z-index ao pressionar ESC (exceto auth/lockscreen obrigatórios)
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const openModals = [...document.querySelectorAll('.modal-overlay.open')]
                .filter(m => m.id !== 'authOverlay' && m.id !== 'lockScreenOverlay');
            if (!openModals.length) return;
            const topModal = openModals.sort((a, b) => {
                const za = parseInt(getComputedStyle(a).zIndex || '1000', 10) || 1000;
                const zb = parseInt(getComputedStyle(b).zIndex || '1000', 10) || 1000;
                return zb - za;
            })[0];
            if (topModal) {
                topModal.classList.remove('open');
                clearFormErrors(topModal);
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupModalAccessibility);
    } else {
        setupModalAccessibility();
    }

    global.AureonCore = {
        toCents,
        fromCents,
        roundCents,
        addMoney,
        subMoney,
        sumMoney,
        formatCurrencyBRL,
        safeStorageGet,
        safeStorageSet,
        safeStorageRemove,
        safeStorageGetJSON,
        safeStorageSetJSON,
        isValidIsoDate,
        clearFormErrors,
        setFieldError,
        focusFirstInvalid
    };
})(window);
