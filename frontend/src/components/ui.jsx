import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Select from '@radix-ui/react-select';
import { AlertCircle, Check, ChevronDown, Eye, EyeOff, Loader2, Upload, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { avatarBg, cn } from '../lib/utils.js';

export function Button({ variant = 'primary', size = 'md', loading = false, className, children, disabled, ...props }) {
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
        'inline-flex items-center justify-center gap-2 rounded-full transition duration-150 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer',
        variants[variant] || variants.primary,
        sizes[size] || sizes.md,
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
      {children}
    </motion.button>
  );
}

export function Card({ className, children, ...props }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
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
          <b className="text-xl font-medium leading-tight tabular-nums">{value}</b>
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

export function Input({ label, className, ...props }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)] min-w-0">
      {label && <span>{label}</span>}
      <input
        className={cn(
          'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-base md:text-sm text-[var(--ink)] outline-none focus:border-[var(--ink)] focus:bg-[var(--surface)]',
          className,
        )}
        {...props}
      />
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

export function PasswordInput({ label, ...props }) {
  const [show, setShow] = useState(false);
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--mut)] min-w-0">
      {label && <span>{label}</span>}
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          className="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-base md:text-sm text-[var(--ink)] outline-none focus:border-[var(--ink)] focus:bg-[var(--surface)]"
          {...props}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg grid place-items-center text-[var(--mut)] hover:text-[var(--ink)] cursor-pointer"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </label>
  );
}

export function Dropzone({ accept, label = 'Drag & drop file here, or click to browse', onUploaded, onError }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [info, setInfo] = useState(null);

  const handleFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api('/uploads', { method: 'POST', body: fd });
      const kb = Math.max(1, Math.round(file.size / 1024));
      setInfo({ name: file.name, kb, url: res?.url });
      onUploaded?.(res, file);
    } catch (err) {
      onError?.(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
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
      <div className="text-xs font-medium">
        {uploading ? (
          'Uploading…'
        ) : info ? (
          <span>
            Attached:{' '}
            {info.url ? (
              <a
                href={info.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="underline font-semibold"
              >
                {info.name}
              </a>
            ) : (
              info.name
            )}{' '}
            ({info.kb} KB)
          </span>
        ) : (
          label
        )}
      </div>
    </div>
  );
}

export function ProgressRing({ percent = 0, size = 128 }) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <div
      className="rounded-full grid place-items-center shrink-0"
      style={{
        width: size,
        height: size,
        background: `conic-gradient(var(--lime-deep) ${p}%, var(--track) 0)`,
      }}
    >
      <div className="w-[calc(100%-18px)] h-[calc(100%-18px)] rounded-full bg-[var(--qb)] grid place-items-center text-center">
        <div>
          <b className="text-2xl font-semibold tabular-nums block leading-none">{p}%</b>
          <span className="text-[11px] text-[var(--mut)]">complete</span>
        </div>
      </div>
    </div>
  );
}

export function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div
      role={toast.isError ? 'alert' : 'status'}
      className={cn(
        'fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[150] max-w-[calc(100%-24px)] flex items-center gap-2.5 px-4 py-2.5 rounded-full shadow-xl border text-sm font-medium',
        toast.isError
          ? 'bg-[var(--surface)] border-rose-500/40 text-rose-700 dark:text-rose-300'
          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink)]',
      )}
    >
      {toast.isError ? (
        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
      ) : (
        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
      )}
      <span className="truncate">{toast.message}</span>
    </div>
  );
}
