import React, { useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';

export class FormError extends Error {}

export function toastText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

export function PageHead({ eyebrow, title, desc, action }: { eyebrow?: string; title: string; desc: string; action?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = '', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return <section className={'card ' + className} style={style}>{children}</section>;
}

export function Stat({ label, value, meta, icon, green = false }: { label: string; value: string; meta: string; icon: React.ReactNode; green?: boolean }) {
  return (
    <Card className="stat-card">
      <div className={'stat-icon ' + (green ? 'green' : '')}>{icon}</div>
      <span>{label}</span>
      <div className="stat-value">{value}</div>
      <small>{meta}</small>
    </Card>
  );
}

export function StatusPill({ value }: { value: string }) {
  const cls = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return <span className={'status ' + cls}>{value}</span>;
}

export function ProgressBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value || 0));
  return (
    <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: v + '%' }} />
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="state-box" role="status" aria-live="polite">
      <Loader2 size={26} className="spin" />
      <b>{label}</b>
      <span>Please wait a moment.</span>
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-box error" role="alert">
      <div className="empty-icon err"><AlertCircle size={21} /></div>
      <b>Something went wrong</b>
      <span>{message}</span>
      {onRetry && (
        <button className="btn secondary small" onClick={onRetry}>Try again</button>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, desc, action }: { icon: React.ReactNode; title: string; desc: string; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{desc}</p>
      {action}
    </div>
  );
}

export function Field({ label, error, children, hint }: { label: string; error?: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function validateRequired(value: string, label: string): string | undefined {
  return value.trim() ? undefined : `${label} is required.`;
}
export function validateMin(value: string, label: string, min: number): string | undefined {
  const t = value.trim();
  if (!t) return `${label} is required.`;
  return t.length >= min ? undefined : `${label} must be at least ${min} characters.`;
}
export function validateMax(value: string, label: string, max: number): string | undefined {
  return value.length <= max ? undefined : `${label} must be at most ${max} characters.`;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="modal-shade" onClick={onClose} role="presentation">
      <div className={'modal-box' + (wide ? ' wide' : '')} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close dialog"><X size={17} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SubmitButton({ busy, label, busyLabel = 'Saving…' }: { busy: boolean; label: string; busyLabel?: string }) {
  return (
    <button type="submit" className="btn primary" disabled={busy}>
      {busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
      {busy ? busyLabel : label}
    </button>
  );
}

export function FormNotice({ value }: { value: string }) {
  const [visible, setVisible] = useState(true);
  if (!value || !visible) return null;
  return (
    <div className="form-notice" role="alert">
      <AlertCircle size={15} />
      <span>{value}</span>
      <button type="button" className="icon-btn" onClick={() => setVisible(false)} aria-label="Dismiss"><X size={14} /></button>
    </div>
  );
}

export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  return { open, show: () => setOpen(true), hide: () => setOpen(false), toggle: () => setOpen((v) => !v) };
}
