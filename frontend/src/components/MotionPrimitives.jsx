import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  Bookmark,
  Check,
  Copy,
  Download,
  Heart,
  Loader2,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cn } from '../lib/utils.js';

const SPRING_SNAPPY = { type: 'spring', duration: 0.32, bounce: 0 };
const SPRING_TAB = { type: 'spring', duration: 0.38, bounce: 0 };

/**
 * Rolling numeric counter matching Apple keynote odometer stat cards (0 -> target).
 */
export function OdometerNumber({ value, suffix = '', className }) {
  const reduced = useReducedMotion();
  const rawStr = String(value ?? '');
  const numeric = Number(rawStr.replace(/,/g, ''));
  const isPureNumber = Number.isFinite(numeric) && /^[0-9,.]+$/.test(rawStr.trim());
  const [display, setDisplay] = useState(isPureNumber ? 0 : value);

  useEffect(() => {
    if (!isPureNumber) {
      setDisplay(value);
      return;
    }
    if (reduced) {
      setDisplay(numeric);
      return;
    }
    const startVal = typeof display === 'number' ? display : 0;
    const endVal = numeric;
    if (startVal === endVal) return;
    let raf = 0;
    const startTime = performance.now();
    const dur = Math.min(720, Math.max(280, Math.abs(endVal - startVal) * 4));
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = Math.round(startVal + (endVal - startVal) * eased);
      setDisplay(cur);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numeric, isPureNumber, reduced, rawStr]);

  return (
    <span className={cn('tabular-nums', className)}>
      {isPureNumber ? Number(display).toLocaleString() : value}
      {suffix}
    </span>
  );
}

/**
 * Horizontal damped shake wrapper for form error feedback (#03 Error shake).
 */
export function ErrorShake({ shakeKey, children, className }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      key={shakeKey || 0}
      initial={false}
      animate={
        shakeKey && !reduced
          ? { x: [0, -8, 8, -6, 6, -3, 3, 0] }
          : { x: 0 }
      }
      transition={{ duration: 0.42, ease: 'easeOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Tactile iOS/Solvik Toggle Switch (#04 Toggle switch) with spring thumb & optional icon cross-fade.
 */
export function ToggleSwitch({
  checked,
  onCheckedChange,
  label,
  description,
  iconOn: IconOn,
  iconOff: IconOff,
  disabled = false,
  className,
}) {
  const reduced = useReducedMotion();
  const ActiveIcon = checked ? IconOn : IconOff;

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 border transition-colors duration-200',
        checked
          ? 'bg-[var(--ink)] text-[var(--on)] border-transparent'
          : 'bg-[var(--surface-muted)] text-[var(--ink)] border-[var(--border)]',
        className,
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {(IconOn || IconOff) && (
          <span
            className={cn(
              'w-8 h-8 rounded-full grid place-items-center shrink-0 transition-colors duration-200',
              checked ? 'bg-white/12 text-[var(--lime)]' : 'bg-[var(--surface)] text-[var(--ink)]',
            )}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {ActiveIcon && (
                <motion.span
                  key={checked ? 'on' : 'off'}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
                  transition={SPRING_SNAPPY}
                  className="grid place-items-center"
                >
                  <ActiveIcon className="w-4 h-4" />
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        )}
        <div className="min-w-0">
          {label && <div className="text-xs sm:text-sm font-semibold truncate">{label}</div>}
          {description && (
            <div className={cn('text-[11px] truncate', checked ? 'opacity-75' : 'text-[var(--mut)]')}>
              {description}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label || 'Toggle'}
        disabled={disabled}
        onClick={() => onCheckedChange?.(!checked)}
        className={cn(
          'relative w-12 h-7 rounded-full p-0.5 transition-colors duration-200 shrink-0 cursor-pointer disabled:opacity-50',
          checked ? 'bg-[var(--coral)]' : 'bg-[var(--track)]',
        )}
      >
        <motion.span
          layout
          transition={SPRING_SNAPPY}
          className={cn(
            'block w-6 h-6 rounded-full bg-white shadow-sm',
            checked ? 'ml-auto' : 'mr-auto',
          )}
        />
      </button>
    </div>
  );
}

/**
 * Like / Bookmark button with spring burst ring, micro-particles, and rolling count (#05 Like button).
 */
export function LikeButton({
  storageKey,
  initialCount = 0,
  variant = 'heart',
  label,
  className,
}) {
  const reduced = useReducedMotion();
  const [liked, setLiked] = useState(() => {
    if (!storageKey) return false;
    try {
      return localStorage.getItem(`mdcp-like:${storageKey}`) === '1';
    } catch {
      return false;
    }
  });
  const [burstTick, setBurstTick] = useState(0);

  const count = Number(initialCount) + (liked ? 1 : 0);
  const Icon = variant === 'bookmark' ? Bookmark : Heart;

  const toggle = (e) => {
    e?.stopPropagation?.();
    const next = !liked;
    setLiked(next);
    if (next) setBurstTick((t) => t + 1);
    if (storageKey) {
      try {
        localStorage.setItem(`mdcp-like:${storageKey}`, next ? '1' : '0');
      } catch {}
    }
  };

  return (
    <motion.button
      type="button"
      onClick={toggle}
      whileTap={{ scale: 0.96 }}
      aria-pressed={liked}
      aria-label={label || (liked ? 'Unlike' : 'Like')}
      className={cn(
        'relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer select-none',
        liked
          ? variant === 'bookmark'
            ? 'bg-[var(--lime)]/25 border-[var(--lime-deep)] text-[var(--ink)]'
            : 'bg-rose-500/12 border-rose-500/35 text-rose-600 dark:text-rose-400'
          : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--mut)] hover:text-[var(--ink)]',
        className,
      )}
    >
      <span className="relative grid place-items-center w-4 h-4">
        <AnimatePresence>
          {burstTick > 0 && liked && !reduced && (
            <motion.span
              key={burstTick}
              initial={{ scale: 0.35, opacity: 0.85 }}
              animate={{ scale: 2.1, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="absolute inset-0 rounded-full border-2 border-rose-400 pointer-events-none"
            />
          )}
        </AnimatePresence>
        <motion.span
          animate={liked && !reduced ? { scale: [1, 1.32, 0.94, 1] } : { scale: 1 }}
          transition={{ duration: 0.36, ease: 'easeOut' }}
          className="grid place-items-center"
        >
          <Icon className={cn('w-3.5 h-3.5', liked && 'fill-current')} />
        </motion.span>
      </span>
      <span className="relative overflow-hidden inline-flex items-center tabular-nums">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={count}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: liked ? 8 : -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: liked ? -8 : 8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {count}
          </motion.span>
        </AnimatePresence>
      </span>
      {label && <span className="hidden sm:inline">{label}</span>}
    </motion.button>
  );
}

/**
 * Shimmering skeleton blocks (#06 Skeleton loading).
 */
export function Skeleton({ className }) {
  return <div className={cn('rounded-xl skeleton-shimmer', className)} aria-hidden="true" />;
}

export function SkeletonCard({ lines = 3 }) {
  return (
    <div className="glass-card rounded-3xl p-4 md:p-5 space-y-3" aria-busy="true" aria-label="Loading content">
      <Skeleton className="h-28 w-full rounded-2xl" />
      <div className="flex items-center gap-3">
        <Skeleton className="w-9 h-9 rounded-full shrink-0" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-2/5 rounded-full" />
          <Skeleton className="h-3 w-1/4 rounded-full" />
        </div>
      </div>
      {Array.from({ length: Math.max(0, lines - 1) }).map((_, i) => (
        <Skeleton key={i} className={cn('h-3 rounded-full', i % 2 === 0 ? 'w-11/12' : 'w-3/4')} />
      ))}
    </div>
  );
}

export function SkeletonTableRows({ rows = 6, cols = 5 }) {
  return Array.from({ length: rows }).map((_, r) => (
    <tr key={r}>
      {Array.from({ length: cols }).map((__, c) => (
        <td key={c} className="py-3 pr-3">
          <Skeleton className={cn('h-3.5 rounded-full', c === 0 ? 'w-28' : c === cols - 1 ? 'w-16 ml-auto' : 'w-20')} />
        </td>
      ))}
    </tr>
  ));
}

/**
 * Copy Link / Code pill (#07 Copy link) with green check morph and spring "Copied!" tooltip.
 */
export function CopyLinkPill({ value, label, compact = false, className }) {
  const reduced = useReducedMotion();
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e) => {
    e?.stopPropagation?.();
    try {
      await navigator.clipboard?.writeText(String(value));
    } catch {}
    setCopied(true);
  };

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(id);
  }, [copied]);

  return (
    <div
      className={cn(
        'relative inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] pl-3 pr-1 py-1 max-w-full',
        className,
      )}
    >
      <span className="text-xs font-medium text-[var(--ink)] truncate max-w-[200px] sm:max-w-[260px]">
        {label || value}
      </span>
      <motion.button
        type="button"
        onClick={handleCopy}
        whileTap={{ scale: 0.94 }}
        aria-label={copied ? 'Copied to clipboard' : `Copy ${label || value}`}
        className={cn(
          'relative w-8 h-8 rounded-full grid place-items-center shrink-0 transition-colors duration-200 cursor-pointer',
          copied ? 'bg-emerald-600 text-white' : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--track)]',
        )}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {copied ? (
            <motion.span
              key="check"
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
              transition={SPRING_SNAPPY}
            >
              <Check className="w-3.5 h-3.5" />
            </motion.span>
          ) : (
            <motion.span
              key="copy"
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.25, filter: 'blur(4px)' }}
              transition={SPRING_SNAPPY}
            >
              <Copy className="w-3.5 h-3.5" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      <AnimatePresence>
        {copied && !compact && (
          <motion.span
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.9 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: -4, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.92 }}
            transition={SPRING_SNAPPY}
            className="absolute -top-8 right-0 px-2.5 py-1 rounded-full bg-[#13171A] text-white text-[11px] font-semibold shadow-lg pointer-events-none whitespace-nowrap"
          >
            Copied!
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Pin / Add-to-tray action button (#09 Add to cart micro-interaction) with flying dot + emerald morph.
 */
export function PinTrayButton({ pinned, onToggle, className }) {
  const reduced = useReducedMotion();
  const [flyTick, setFlyTick] = useState(0);

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.96 }}
      onClick={(e) => {
        e.stopPropagation();
        if (!pinned) setFlyTick((t) => t + 1);
        onToggle?.();
      }}
      className={cn(
        'relative inline-flex items-center gap-1.5 min-h-[38px] md:min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer',
        pinned
          ? 'bg-emerald-600 text-white shadow-xs'
          : 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:bg-[var(--track)]',
        className,
      )}
    >
      <AnimatePresence>
        {flyTick > 0 && pinned && !reduced && (
          <motion.span
            key={flyTick}
            initial={{ opacity: 1, y: 0, x: 0, scale: 1 }}
            animate={{ opacity: 0, y: -28, x: 18, scale: 0.45 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            className="absolute top-0 right-3 w-3 h-3 rounded-full bg-[var(--coral)] pointer-events-none shadow-sm"
          />
        )}
      </AnimatePresence>
      {pinned ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
      <span>{pinned ? 'Pinned ✓' : 'Pin guide'}</span>
    </motion.button>
  );
}

/**
 * Download button with circular SVG progress ring (0% -> 100%) and green checkmark completion (#10 Download progress).
 */
export function DownloadProgressButton({
  onDownload,
  children,
  variant = 'primary',
  size = 'md',
  className,
}) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'downloading' | 'done'
  const [pct, setPct] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const handleClick = async (e) => {
    e?.stopPropagation?.();
    if (phase === 'downloading') return;
    setPhase('downloading');
    setPct(10);
    try {
      await onDownload?.((next) => {
        setPct((prev) => (typeof next === 'function' ? next(prev) : next));
      });
      setPct(100);
      setPhase('done');
      timerRef.current = setTimeout(() => {
        setPhase('idle');
        setPct(0);
      }, 1800);
    } catch {
      setPhase('idle');
      setPct(0);
    }
  };

  const variants = {
    primary: 'bg-[var(--lime)] text-[#13171A] hover:brightness-95 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_8px_20px_-10px_#78a014] font-semibold',
    secondary: 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:bg-[var(--track)] font-medium',
    dark: 'bg-[var(--ink)] text-[var(--on)] hover:opacity-90 font-semibold',
  };
  const sizes = {
    sm: 'min-h-[38px] md:min-h-[34px] px-3.5 py-1.5 text-xs',
    md: 'min-h-[44px] md:min-h-[42px] px-5 py-2 text-sm',
  };

  const r = 7;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.min(100, Math.max(0, pct)) / 100) * circ;

  return (
    <motion.button
      type="button"
      whileTap={phase === 'downloading' ? undefined : { scale: 0.96 }}
      disabled={phase === 'downloading'}
      onClick={handleClick}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full transition-colors duration-200 whitespace-nowrap cursor-pointer',
        phase === 'done'
          ? 'bg-emerald-600 text-white font-semibold'
          : variants[variant] || variants.primary,
        sizes[size] || sizes.md,
        className,
      )}
    >
      {phase === 'downloading' ? (
        <>
          <svg className="w-4 h-4 -rotate-90 shrink-0" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.2" />
            <circle
              cx="9"
              cy="9"
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              style={{ transition: 'stroke-dashoffset 0.2s ease-out' }}
            />
          </svg>
          <span className="tabular-nums">{pct}%</span>
        </>
      ) : phase === 'done' ? (
        <>
          <Check className="w-4 h-4 shrink-0" />
          <span>Downloaded</span>
        </>
      ) : (
        children || (
          <>
            <Download className="w-4 h-4 shrink-0" />
            <span>Download</span>
          </>
        )
      )}
    </motion.button>
  );
}

/**
 * Animated trash button with tilting lid for #11 Delete + Undo.
 */
export function TrashDeleteButton({ onClick, title = 'Delete', size = 'sm', className }) {
  const [hovered, setHovered] = useState(false);
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      whileTap={{ scale: 0.94 }}
      className={cn(
        'inline-flex items-center justify-center rounded-full bg-[var(--danger)] text-white hover:opacity-90 cursor-pointer transition-opacity',
        size === 'sm' ? 'min-h-[38px] md:min-h-[34px] px-3' : 'min-h-[42px] px-4',
        className,
      )}
    >
      <motion.span
        animate={hovered && !reduced ? { rotate: -14, y: -1 } : { rotate: 0, y: 0 }}
        transition={SPRING_SNAPPY}
        className="grid place-items-center"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </motion.span>
    </motion.button>
  );
}

/**
 * Segmented Pill Tabs with sliding spring pill indicator (Monthly -> yearly / 6T 8T 12T / status filters).
 */
export function SegmentedTabs({ options, value, onChange, layoutGroupId, className }) {
  const autoId = useId();
  const group = layoutGroupId || `seg-${autoId}`;
  const normalized = options.map((o) =>
    typeof o === 'object' ? { v: String(o.v), t: o.t } : { v: String(o), t: String(o) },
  );

  return (
    <div className={cn('inline-flex flex-wrap gap-1 p-1 rounded-full bg-[var(--surface)] border border-[var(--border)]', className)}>
      {normalized.map((opt) => {
        const active = String(value) === opt.v;
        return (
          <button
            key={opt.v}
            type="button"
            onClick={() => onChange?.(opt.v)}
            className={cn(
              'relative z-0 px-3.5 py-1.5 rounded-full text-xs font-medium min-h-[34px] cursor-pointer transition-colors whitespace-nowrap',
              active ? 'text-[var(--on)] font-semibold' : 'text-[var(--mut)] hover:text-[var(--ink)]',
            )}
          >
            {active && (
              <motion.span
                layoutId={group}
                transition={SPRING_TAB}
                className="absolute inset-0 rounded-full bg-[var(--ink)] -z-10 shadow-xs"
              />
            )}
            {opt.t}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Send Message pill compose bar (#12 Send message) with spring sent receipt & animated bubble feedback.
 */
export function MessageComposer({
  placeholder = 'Write a reply…',
  onSend,
  className,
}) {
  const reduced = useReducedMotion();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [lastSent, setLastSent] = useState('');
  const [shakeTick, setShakeTick] = useState(0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const val = text.trim();
    if (!val || sending) {
      if (!val) setShakeTick((t) => t + 1);
      return;
    }
    setSending(true);
    try {
      await onSend?.(val);
      setLastSent(val);
      setText('');
      setTimeout(() => setLastSent(''), 2600);
    } catch {
      setShakeTick((t) => t + 1);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={cn('space-y-2.5', className)}>
      <AnimatePresence>
        {lastSent && (
          <motion.div
            key={lastSent}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.94 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
            transition={SPRING_SNAPPY}
            className="flex flex-col items-end"
          >
            <div className="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-br-sm bg-[var(--coral)] text-[#13171A] text-xs font-semibold shadow-sm">
              {lastSent}
            </div>
            <span className="text-[11px] text-[var(--mut)] mt-0.5 flex items-center gap-1">
              Sent <Check className="w-3 h-3 text-emerald-600" />
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <ErrorShake shakeKey={shakeTick}>
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] shadow-sm focus-within:border-[var(--ink)]/50 transition-colors"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            className="flex-1 min-w-0 bg-transparent outline-none text-base md:text-sm text-[var(--ink)] placeholder:text-[var(--mut)]"
          />
          <motion.button
            type="submit"
            disabled={sending}
            whileTap={{ scale: 0.92 }}
            aria-label="Send message"
            className={cn(
              'w-9 h-9 rounded-full grid place-items-center shrink-0 transition-colors cursor-pointer disabled:opacity-50',
              text.trim()
                ? 'bg-[var(--coral)] text-[#13171A] shadow-sm'
                : 'bg-[var(--surface-muted)] text-[var(--mut)]',
            )}
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </motion.button>
        </form>
      </ErrorShake>
    </div>
  );
}

/**
 * Stacked frosted notification preview (#08 Notification badge / Alerts -> stack).
 */
export function AlertsStackPreview({ notifications = [], onViewAll }) {
  const unread = notifications.filter((n) => n.unread);
  const top = (unread.length ? unread : notifications).slice(0, 3);
  if (!top.length) return null;

  return (
    <div className="relative pt-1">
      <div className="space-y-1.5">
        {top.map((n, idx) => (
          <motion.div
            key={n.id || idx}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 - idx * 0.015 }}
            transition={{ duration: 0.25, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
            onClick={onViewAll}
            className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs cursor-pointer hover:border-[var(--ink)]/30 transition"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[var(--lime)] text-[#13171A] grid place-items-center shrink-0">
                <Bell className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-medium truncate">{n.text}</span>
            </div>
            {n.unread && (
              <span className="w-2 h-2 rounded-full bg-[var(--coral)] shrink-0" />
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/**
 * Landing Hero Interactive Micro-Showcase (Zip #10 Sketch -> app / 4-stage milestone preview).
 */
export function LandingAppShowcase() {
  const [liveView, setLiveView] = useState(true);
  const reduced = useReducedMotion();

  return (
    <div className="glass-card rounded-3xl p-5 space-y-4 overflow-hidden">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--lime)] text-[#13171A] mb-1">
            <Sparkles className="w-3 h-3" /> Interactive workflow
          </div>
          <h2 className="text-lg font-semibold">Four-stage milestone workflow</h2>
        </div>
        <SegmentedTabs
          layoutGroupId="landingMode"
          value={liveView ? 'live' : 'sketch'}
          onChange={(v) => setLiveView(v === 'live')}
          options={[
            { v: 'sketch', t: 'Wireframe' },
            { v: 'live', t: 'Live portal' },
          ]}
        />
      </div>

      <motion.div
        initial={false}
        animate={{ opacity: 1 }}
        transition={SPRING_SNAPPY}
        className={cn(
          'rounded-2xl p-4 border transition-colors duration-300 overflow-hidden',
          liveView
            ? 'bg-[var(--qb)] border-[var(--lime-deep)]/50'
            : 'bg-transparent border-dashed border-[var(--ink)]/35',
        )}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            ['1. Problem & Wireframes', '15% weight', 100],
            ['2. Core UI & Navigation', '25% weight', 100],
            ['3. Backend & APIs', '30% weight', 75],
            ['4. Testing, APK & Demo', '30% weight', 25],
          ].map(([title, sub, pct], idx) => (
            <motion.div
              key={title}
              initial={false}
              animate={{ opacity: 1 }}
              transition={{ delay: idx * 0.04 }}
              className={cn(
                'p-3.5 rounded-xl border transition-colors',
                liveView
                  ? 'bg-white/85 dark:bg-black/25 border-[var(--border)] shadow-xs'
                  : 'bg-transparent border-dashed border-[var(--ink)]/30',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-sm text-[var(--ink)]">{title}</div>
                {liveView && (
                  <span className="text-xs font-bold tabular-nums text-[#14532d] dark:text-emerald-300">
                    {pct}%
                  </span>
                )}
              </div>
              <div className="text-xs text-[var(--ink)]/75 mt-0.5">{sub}</div>
              {liveView && (
                <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden mt-2">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={reduced ? { duration: 0.01 } : { duration: 0.55, delay: idx * 0.07, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full bg-[var(--lime-deep)] rounded-full"
                  />
                </div>
              )}
            </motion.div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
