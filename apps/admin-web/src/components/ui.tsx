import React, { useEffect, useId } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white hover:bg-accent-hover border border-transparent shadow-sm',
  secondary:
    'bg-surface text-ink border border-border hover:bg-surface-muted',
  ghost:
    'bg-transparent text-ink-muted hover:text-ink hover:bg-surface-muted border border-transparent',
  danger:
    'bg-danger text-white hover:opacity-90 border border-transparent',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] px-3 py-1.5 text-xs font-medium',
  md: 'min-h-[44px] px-4 py-2 text-sm font-medium',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    disabled={disabled || loading}
    className={`inline-flex items-center justify-center gap-2 rounded-control transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    {...props}
  >
    {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
    <span>{children}</span>
  </button>
);

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-muted text-ink-muted border-border',
  success: 'bg-emerald-50 text-success border-emerald-200',
  warning: 'bg-amber-50 text-warning border-amber-200',
  danger: 'bg-red-50 text-danger border-red-200',
  accent: 'bg-accent-soft text-accent border-orange-200',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-4 ${BADGE_TONES[tone]} ${className}`}
  >
    {children}
  </span>
);

export function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'ACTIVE':
    case 'COMPLETED':
    case 'READ_WRITE':
      return 'success';
    case 'MAINTENANCE':
    case 'INACTIVE':
    case 'QUEUED':
    case 'READ_ONLY':
      return 'warning';
    case 'SUSPENDED':
    case 'ARCHIVED':
    case 'LOCKED':
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <section
    className={`rounded-card border border-border bg-surface p-4 sm:p-5 ${className}`}
  >
    {children}
  </section>
);

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
}> = ({ label, value, sublabel, icon }) => (
  <div className="rounded-card border border-border bg-surface p-4">
    <div className="flex items-start justify-between gap-2">
      <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">
        {label}
      </span>
      {icon ? (
        <span className="rounded-control bg-surface-muted p-1.5 text-ink-muted">
          {icon}
        </span>
      ) : null}
    </div>
    <div className="mt-2 text-2xl font-semibold tracking-tight text-ink tabular-nums">
      {value}
    </div>
    {sublabel ? (
      <p className="mt-1 text-xs text-ink-muted">{sublabel}</p>
    ) : null}
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>
      ) : null}
    </div>
    {actions ? (
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    ) : null}
  </header>
);

export const AlertBanner: React.FC<{
  tone?: 'info' | 'error' | 'success' | 'warning';
  title?: string;
  children: React.ReactNode;
}> = ({ tone = 'info', title, children }) => {
  const styles = {
    info: 'border-border bg-surface-muted text-ink',
    error: 'border-red-200 bg-red-50 text-danger',
    success: 'border-emerald-200 bg-emerald-50 text-success',
    warning: 'border-amber-200 bg-amber-50 text-warning',
  }[tone];

  const Icon =
    tone === 'error'
      ? AlertCircle
      : tone === 'success'
      ? CheckCircle2
      : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-card border p-3.5 text-sm ${styles}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        {title ? <div className="font-semibold">{title}</div> : null}
        <div className="text-xs sm:text-sm">{children}</div>
      </div>
    </div>
  );
};

interface FieldWrapperProps {
  label: string;
  error?: string;
  hint?: string;
  id?: string;
  children: (inputId: string, describedBy?: string) => React.ReactNode;
}

const FieldWrapper: React.FC<FieldWrapperProps> = ({
  label,
  error,
  hint,
  id,
  children,
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-err`;
  const hintId = `${inputId}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-xs font-medium text-ink">
        {label}
      </label>
      {children(inputId, describedBy)}
      {hint && !error ? (
        <span id={hintId} className="text-xs text-ink-muted">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="text-xs font-medium text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
};

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  error,
  hint,
  id,
  className = '',
  ...props
}) => (
  <FieldWrapper label={label} error={error} hint={hint} id={id}>
    {(inputId, describedBy) => (
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`min-h-[42px] w-full rounded-control border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 ${
          error ? 'border-danger' : 'border-border'
        } ${className}`}
        {...props}
      />
    )}
  </FieldWrapper>
);

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  hint?: string;
}

export const SelectField: React.FC<SelectFieldProps> = ({
  label,
  error,
  hint,
  id,
  children,
  className = '',
  ...props
}) => (
  <FieldWrapper label={label} error={error} hint={hint} id={id}>
    {(inputId, describedBy) => (
      <select
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`min-h-[42px] w-full rounded-control border bg-surface px-3 py-2 text-sm text-ink ${
          error ? 'border-danger' : 'border-border'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
    )}
  </FieldWrapper>
);

export const Dialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, description, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-card border border-border bg-surface p-5 shadow-xl sm:max-w-lg sm:rounded-card">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-xs text-ink-muted">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const SkeletonBlock: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="h-12 w-full animate-pulse rounded-control bg-surface-muted"
      />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border bg-surface px-6 py-10 text-center">
    <h3 className="text-sm font-semibold text-ink">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-ink-muted">{description}</p>
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

export interface ColumnDef<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export function ResponsiveDataView<T>({
  items,
  columns,
  getKey,
  renderMobileCard,
}: {
  items: T[];
  columns: Array<ColumnDef<T>>;
  getKey: (item: T) => string;
  renderMobileCard: (item: T) => React.ReactNode;
}) {
  return (
    <>
      {/* Desktop / Tablet dense table */}
      <div className="hidden overflow-x-auto rounded-card border border-border bg-surface md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-muted/60">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-muted ${col.className ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((item) => (
              <tr key={getKey(item)} className="hover:bg-surface-muted/40">
                {columns.map((col) => (
                  <td key={col.key} className={`px-4 py-3 align-middle ${col.className ?? ''}`}>
                    {col.render(item)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Compact Mobile Card Stack (zero horizontal scroll) */}
      <div className="space-y-2.5 md:hidden">
        {items.map((item) => (
          <div
            key={getKey(item)}
            className="rounded-card border border-border bg-surface p-3.5"
          >
            {renderMobileCard(item)}
          </div>
        ))}
      </div>
    </>
  );
}

export const SimpleBarChart: React.FC<{
  title: string;
  subtitle?: string;
  items: Array<{ label: string; value: number; secondary?: number }>;
}> = ({ title, subtitle, items }) => {
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <Card>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {subtitle ? <p className="text-xs text-ink-muted">{subtitle}</p> : null}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-muted">
          No chart data recorded yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const pct = Math.round((item.value / maxVal) * 100);
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="truncate font-medium text-ink">{item.label}</span>
                  <span className="font-mono text-ink-muted tabular-nums">
                    {item.value}
                    {item.secondary !== undefined ? ` (${item.secondary} active)` : ''}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
