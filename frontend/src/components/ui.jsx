import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Select from '@radix-ui/react-select';
import { AlertCircle, Check, ChevronDown, Eye, EyeOff, FileText, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { uploadWithProgress } from '../lib/api.js';
import { avatarBg, cn } from '../lib/utils.js';
import { OdometerNumber } from './MotionPrimitives.jsx';

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  success = false,
  successLabel = 'Saved!',
  className,
  children,
  disabled,
  ...props
}) {
  const reduced = useReducedMotion();
  const variants = {
    primary: 'bg-[var(--lime)] text-[#13171A] hover:brightness-95 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_8px_20px_-10px_#78a014] font-semibold',
    secondary: 'bg-[var(--surface-muted)] text-[var(--ink)] border border-[var(--border)] hover:bg-[var(--track)] font-medium',
    ghost: 'bg-transparent text-[var(--ink)] hover:bg-[var(--track)] font-medium',
    dark: 'bg-[var(--ink)] text-[var(--on)] hover:opacity-90 font-semibold',
    danger: 'bg-[var(--danger)] text-white hover:opacity-90 font-semibold',
  };
  const sizes = {
    sm: 'min-h-[38px] md:min-h-[34px] px-3.5 py-1.5 text-xs',
    md: 'min-h-[44px] md:min-h-[42px] px-5 py-2 text-sm',
    lg: 'min-h-[48px] px-6 py-2.5 text-base',
  };
  return (
    <motion.button
      whileTap={disabled || loading ? undefined : { scale: 0.96 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      disabled={disabled || loading}
      className={cn(
        'relative inline-flex items-center justify-center gap-2 rounded-full transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer',
        success
          ? 'bg-emerald-600 text-white font-semibold shadow-[0_0_0_4px_rgba(22,163,74,0.18)]'
          : variants[variant] || variants.primary,
        sizes[size] || sizes.md,
        className,
      )}
      {...props}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {loading ? (
          <motion.span
            key="loading"
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            className="inline-flex items-center gap-2"
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            {children}
          </motion.span>
        ) : success ? (
          <motion.span
            key="success"
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
            className="inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{successLabel}</span>
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            initial={reduced ? { opacity: 0 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="inline-flex items-center gap-2"
          >
            {children}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

export function Card({ className, children, ...props }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'glass-card relative rounded-3xl p-4 md:p-5 min-w-0 transition-shadow',
        className,
      )}
      {...props}
    >
      {children}
    </motion.section>
  );
}

export function Avatar({ label, title, className }) {
  return (
    <span
      title={title || label}
      style={{ backgroundColor: avatarBg(label) }}
      className={cn(
        'inline-grid place-items-center w-9 h-9 rounded-full text-xs font-semibold text-[#13171A] border border-black/10 shrink-0 whitespace-nowrap',
        className,
      )}
    >
      {label}
    </span>
  );
}

export function StatusPill({ status }) {
  const s = String(status || '').toLowerCase();
  const tone = ['completed', 'approved', 'accepted', 'resolved', 'closed', 'active'].includes(s)
    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
    : ['in progress', 'pending review', 'submitted', 'reviewed', 'changes requested', 'at risk'].includes(s)
    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25'
    : ['overdue', 'escalated', 'rejected', 'missing', 'high', 'inactive'].includes(s)
    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
    : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25';

  const glyph = ['completed', 'approved', 'accepted', 'resolved', 'closed', 'active'].includes(s)
    ? '✓'
    : ['overdue', 'escalated', 'rejected', 'missing', 'high', 'inactive'].includes(s)
    ? '!'
    : '•';

  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap', tone)}>
      <span aria-hidden="true">{glyph}</span>
      {status}
    </span>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl bg-[var(--surface-muted)] border border-dashed border-[var(--border)]">
      {Icon && <Icon className="w-6 h-6 text-[var(--mut)] mb-2" />}
      <div className="font-semibold text-sm">{title}</div>
      {description && <p className="text-xs text-[var(--mut)] mt-1 max-w-md">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function StatCard({ icon: Icon, value, label, badge }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <span className="w-11 h-11 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] grid place-items-center shrink-0">
        {Icon && <Icon className="w-4 h-4 text-[var(--ink)]" />}
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <b className="text-xl font-medium leading-tight tabular-nums">
            <OdometerNumber value={value} />
          </b>
          {badge}
        </div>
        <span className="text-xs text-[var(--mut)] block truncate max-w-[170px] leading-tight">{label}</span>
      </div>
    </div>
  );
}

export function PageHeader({ title, stats, actions }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 my-4">
      <h1 className="text-[32px] md:text-[40px] leading-[1.05] font-medium tracking-[-0.02em] w-full md:w-auto">
        {title}
      </h1>
      {stats && <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-6 gap-y-3">{stats}</div>}
      <span className="hidden md:block flex-1" />
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Portaled SelectField using @radix-ui/react-select.
 * Eliminates native <select> wrapped arrow bugs and table z-index bleed-through.
 */
export function SelectField({ label, value, onValueChange, options, placeholder = 'Select…', className }) {
  const normalized = options.map((o) => (typeof o === 'object' ? { v: String(o.v), t: String(o.t) } : { v: String(o), t: String(o) }));
  return (
    <div className={cn('flex flex-col gap-1.5 min-w-0', className)}>
      {label && <span className="text-xs font-medium text-[var(--mut)]">{label}</span>}
      <Select.Root value={String(value ?? '')} onValueChange={onValueChange}>
        <Select.Trigger className="inline-flex items-center justify-between gap-2 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm font-medium text-left hover:border-[var(--ink)]/40 focus:outline-none cursor-pointer">
          <Select.Value placeholder={placeholder} />
          <Select.Icon>
            <ChevronDown className="w-4 h-4 opacity-70 shrink-0" />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            className="z-[120] min-w-[var(--radix-select-trigger-width)] max-w-[min(320px,92vw)] max-h-64 overflow-y-auto overscroll-contain rounded-2xl bg-[var(--pop)] border border-[var(--border)] p-1.5 shadow-xl"
          >
            <Select.Viewport>
              {normalized.map((opt) => (
                <Select.Item
                  key={opt.v}
                  value={opt.v}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer outline-none data-[highlighted]:bg-[var(--track)] data-[state=checked]:bg-[var(--lime)] data-[state=checked]:text-[var(--ink-on-lime)]"
                >
                  <Select.ItemText>{opt.t}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="w-4 h-4" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

/**
 * Compact filter pill dropdown using @radix-ui/react-dropdown-menu (portaled to body).
 */
export function FilterMenu({ label, value, options, onSelect }) {
  const normalized = options.map((o) => (typeof o === 'object' ? { v: String(o.v), t: String(o.t) } : { v: String(o), t: String(o) }));
  const current = normalized.find((o) => o.v === String(value) || o.t === String(value))?.t || value;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-between gap-2 min-h-[44px] md:min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-muted)] cursor-pointer max-w-full"
        >
          <span className="truncate">
            {label && <span className="text-[var(--mut)] mr-1">{label}:</span>}
            <b>{current}</b>
          </span>
          <ChevronDown className="w-4 h-4 opacity-70 shrink-0" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-[120] min-w-[200px] max-w-[min(300px,92vw)] max-h-64 overflow-y-auto overscroll-contain rounded-2xl bg-[var(--pop)] border border-[var(--border)] p-1.5 shadow-xl"
        >
          {normalized.map((opt) => {
            const active = opt.v === String(value) || opt.t === String(value);
            return (
              <DropdownMenu.Item
                key={opt.v}
                onSelect={() => onSelect(opt.v)}
                className={cn(
                  'flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer outline-none',
                  active
                    ? 'bg-[var(--lime)] text-[var(--ink-on-lime)] font-semibold'
                    : 'hover:bg-[var(--track)] focus:bg-[var(--track)]',
                )}
              >
                <span>{opt.t}</span>
                {active && <Check className="w-4 h-4" />}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Modal({ open, onOpenChange, title, description, children, wide = false }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-xs" />
        <Dialog.Content
          className={cn(
            'fixed z-[100] left-1/2 bottom-0 md:bottom-auto md:top-1/2 -translate-x-1/2 md:-translate-y-1/2 w-full rounded-t-3xl md:rounded-3xl bg-[var(--pop)] border border-[var(--border)] p-5 md:p-6 shadow-2xl max-h-[90dvh] overflow-y-auto overscroll-contain focus:outline-none',
            wide ? 'md:max-w-2xl' : 'md:max-w-lg',
          )}
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="min-w-0 pr-2">
              <Dialog.Title className="text-lg md:text-xl font-semibold leading-snug">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm text-[var(--mut)] mt-0.5">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="w-10 h-10 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] grid place-items-center shrink-0 hover:bg-[var(--track)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Drawer({ open, onOpenChange, title, description, children }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed z-[100] inset-y-2 right-2 left-2 md:left-auto md:w-[460px] rounded-3xl bg-[var(--pop)] border border-[var(--border)] p-5 md:p-6 shadow-2xl overflow-y-auto overscroll-contain focus:outline-none">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="text-sm text-[var(--mut)] mt-0.5">{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="w-10 h-10 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] grid place-items-center shrink-0 hover:bg-[var(--track)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Input({ label, error, className, ...props }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)] min-w-0">
      {label && <span>{label}</span>}
      <div className="relative">
        <input
          aria-invalid={error ? 'true' : undefined}
          className={cn(
            'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border text-base md:text-sm text-[var(--ink)] outline-none transition-colors',
            error
              ? 'pr-10 border-[var(--danger)] focus:border-[var(--danger)] bg-rose-500/5'
              : 'border-[var(--border)] focus:border-[var(--ink)] focus:bg-[var(--surface)]',
            className,
          )}
          {...props}
        />
        {error && (
          <AlertCircle className="w-4 h-4 text-[var(--danger)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        )}
      </div>
      {error && <span className="text-[11px] font-semibold text-[var(--danger)]">{error}</span>}
    </label>
  );
}

export function Textarea({ label, className, ...props }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)] min-w-0">
      {label && <span>{label}</span>}
      <textarea
        className={cn(
          'w-full min-h-[88px] px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-base md:text-sm text-[var(--ink)] outline-none focus:border-[var(--ink)] focus:bg-[var(--surface)] resize-y',
          className,
        )}
        {...props}
      />
    </label>
  );
}

export function PasswordInput({ label, error, ...props }) {
  const [show, setShow] = useState(false);
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)] min-w-0">
      {label && <span>{label}</span>}
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          aria-invalid={error ? 'true' : undefined}
          className={cn(
            'w-full min-h-[44px] pl-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border text-base md:text-sm text-[var(--ink)] outline-none transition-colors',
            error
              ? 'pr-16 border-[var(--danger)] focus:border-[var(--danger)] bg-rose-500/5'
              : 'pr-12 border-[var(--border)] focus:border-[var(--ink)] focus:bg-[var(--surface)]',
          )}
          {...props}
        />
        {error && (
          <AlertCircle className="w-4 h-4 text-[var(--danger)] absolute right-11 top-1/2 -translate-y-1/2 pointer-events-none" />
        )}
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg grid place-items-center text-[var(--mut)] hover:text-[var(--ink)] cursor-pointer"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {error && <span className="text-[11px] font-semibold text-[var(--danger)]">{error}</span>}
    </label>
  );
}

export function Dropzone({ accept, label = 'Drag & drop file here, or click to browse', onUploaded, onError }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pct, setPct] = useState(0);
  const [activeFile, setActiveFile] = useState(null);
  const [info, setInfo] = useState(null);

  const handleFile = async (file) => {
    if (!file) return;
    const kb = Math.max(1, Math.round(file.size / 1024));
    const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
    setUploading(true);
    setPct(8);
    setActiveFile({ name: file.name, kb, ext });
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await uploadWithProgress('/uploads', fd, (p) => setPct(p));
      setPct(100);
      setInfo({ name: file.name, kb, ext, url: res?.url });
      onUploaded?.(res, file);
    } catch (err) {
      onError?.(err.message || 'Upload failed');
      setActiveFile(null);
      setPct(0);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer?.files?.[0]) handleFile(e.dataTransfer.files[0]);
        }}
        className={cn(
          'rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition bg-[var(--surface-muted)]',
          over ? 'border-[var(--ink)] bg-[var(--qb)]' : 'border-[var(--border)] hover:border-[var(--ink)]/50',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          hidden
          accept={accept}
          onChange={(e) => {
            if (e.target.files?.[0]) handleFile(e.target.files[0]);
          }}
        />
        <Upload className="w-5 h-5 mx-auto text-[var(--mut)] mb-1.5" />
        <div className="text-xs font-medium">{label}</div>
      </div>

      <AnimatePresence>
        {(uploading || info) && (activeFile || info) && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 shadow-xs"
          >
            {/* Video #01 Liquid Upload Sweep Fill */}
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: `${uploading ? pct : 100}%` }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={cn(
                'absolute inset-y-0 left-0 pointer-events-none transition-colors duration-300',
                uploading ? 'bg-[var(--coral)]/20' : 'bg-emerald-500/15',
              )}
            />
            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'w-9 h-9 rounded-xl grid place-items-center text-[10px] font-bold shrink-0 border',
                    uploading
                      ? 'bg-[var(--coral)]/15 text-[var(--danger)] border-[var(--coral)]/30'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
                  )}
                >
                  {uploading ? (activeFile?.ext || <FileText className="w-4 h-4" />) : <Check className="w-4 h-4" />}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {info?.url ? (
                      <a
                        href={info.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="underline"
                      >
                        {(activeFile || info).name}
                      </a>
                    ) : (
                      (activeFile || info).name
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--mut)]">
                    {(activeFile || info).kb} KB · {uploading ? 'Uploading…' : 'Uploaded'}
                  </div>
                </div>
              </div>
              <span
                className={cn(
                  'text-xs font-bold tabular-nums shrink-0',
                  uploading ? 'text-[var(--ink)]' : 'text-emerald-700 dark:text-emerald-300',
                )}
              >
                {uploading ? `${pct}%` : '100% ✓'}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function ProgressRing({ percent = 0, size = 128 }) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  const stroke = 9;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const targetOffset = circ - (p / 100) * circ;

  return (
    <div className="relative rounded-full grid place-items-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--lime-deep)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-[11px] rounded-full bg-[var(--qb)] grid place-items-center text-center">
        <div>
          <b className="text-2xl font-semibold tabular-nums block leading-none">{p}%</b>
          <span className="text-[11px] text-[var(--mut)]">{p >= 100 ? 'Goal hit' : 'complete'}</span>
        </div>
      </div>
    </div>
  );
}

export function Toast({ toast, onDismiss }) {
  const [undoClicked, setUndoClicked] = useState(false);

  useEffect(() => {
    setUndoClicked(false);
  }, [toast?.id]);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: 18, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
          role={toast.isError ? 'alert' : 'status'}
          className={cn(
            'fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[150] max-w-[calc(100%-24px)] overflow-hidden rounded-full shadow-xl border text-sm font-medium',
            toast.onUndo
              ? 'bg-[#13171A] text-white border-white/15 pl-4 pr-2.5 py-2'
              : toast.isError
              ? 'bg-[var(--surface)] border-rose-500/40 text-rose-700 dark:text-rose-300 px-4 py-2.5'
              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink)] px-4 py-2.5',
          )}
        >
          <div className="flex items-center gap-2.5">
            {toast.isError ? (
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            ) : !toast.onUndo ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : null}
            <span className="truncate">{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                disabled={undoClicked}
                onClick={() => {
                  setUndoClicked(true);
                  toast.onUndo();
                  onDismiss?.();
                }}
                className="ml-1 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--coral)] text-[#13171A] text-xs font-bold hover:brightness-105 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" /> UNDO
              </button>
            )}
          </div>
          {toast.onUndo && (
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: (toast.durationMs || 4500) / 1000, ease: 'linear' }}
              style={{ transformOrigin: 'left' }}
              className="absolute bottom-0 inset-x-0 h-[2.5px] bg-[var(--coral)]"
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
