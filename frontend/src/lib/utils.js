import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const dtf = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function fmtDate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : dtf.format(d);
  }
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : dtf.format(d);
}

export function fmtHist(h) {
  if (typeof h === 'string') return { text: h, at: '', by: '' };
  if (h && typeof h === 'object') {
    return {
      text: h.text ?? h.summary ?? h.message ?? '',
      at: h.at ?? h.time ?? h.createdAt ?? '',
      by: h.by ?? h.actor ?? h.author ?? '',
    };
  }
  return { text: String(h ?? ''), at: '', by: '' };
}

export function ini(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .map((w) => w[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'U';
}

export function isAtRisk(t) {
  return !!t && (t.atRisk === true || (t.atRisk == null && t.status === 'At risk'));
}

export function atRiskReasons(t) {
  return Array.isArray(t?.atRiskReasons) ? t.atRiskReasons : [];
}

export function sortProblems(list = []) {
  return [...list].sort((a, b) => {
    const na = parseInt(String(a.id || '').replace(/\D/g, ''), 10) || 999999;
    const nb = parseInt(String(b.id || '').replace(/\D/g, ''), 10) || 999999;
    return na !== nb ? na - nb : String(a.id || '').localeCompare(String(b.id || ''));
  });
}

const AVATAR_PALETTE = ['#CDE4F6', '#E9E2CF', '#F7D3C6', '#E2EFBD', '#F9CDBE'];
export function avatarBg(key = 'U') {
  const k = String(key || 'U');
  return AVATAR_PALETTE[(k.charCodeAt(0) + (k.charCodeAt(1) || 0)) % AVATAR_PALETTE.length];
}
