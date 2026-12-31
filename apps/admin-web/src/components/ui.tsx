import React, { useEffect, useId } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-soft',
  ghost: 'btn-ghost',
  danger: 'btn-error',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'btn-sm min-h-[38px]',
  md: 'min-h-[44px]',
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
    className={`btn ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    {...props}
  >
    {loading ? <span className="loading loading-spinner loading-sm" aria-hidden="true" /> : icon}
    <span>{children}</span>
  </button>
);

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'badge-soft',
  success: 'badge-success',
  warning: 'badge-warning',
  danger: 'badge-error',
  accent: 'badge-primary',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`badge badge-sm h-auto min-h-5 py-0.5 font-medium ${BADGE_TONES[tone]} ${className}`}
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
    className={`card card-border block border-base-300 bg-base-100 p-4 sm:p-5 ${className}`}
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
  <div className="stats w-full border border-base-300 bg-base-100">
    <div className="stat px-4">
      {icon ? <div className="stat-figure text-primary">{icon}</div> : null}
      <div className="stat-title whitespace-normal">{label}</div>
      <div className="stat-value text-2xl font-semibold tabular-nums">{value}</div>
      {sublabel ? <div className="stat-desc whitespace-normal">{sublabel}</div> : null}
    </div>
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-0.5 text-sm text-base-content/70">{subtitle}</p>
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
    info: 'alert-info',
    error: 'alert-error',
    success: 'alert-success',
    warning: 'alert-warning',
  }[tone];

  const Icon = {
    info: Info,
    error: AlertCircle,
    success: CheckCircle2,
    warning: AlertTriangle,
  }[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`alert alert-soft items-start ${styles}`}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {/* Body text stays base-content: tinted text is hard to read in light themes. */}
      <div className="min-w-0 text-base-content">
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
    <div className="fieldset p-0">
      <label htmlFor={inputId} className="fieldset-legend py-0.5">
        {label}
      </label>
      {children(inputId, describedBy)}
      {hint && !error ? (
        <span id={hintId} className="text-xs text-base-content/70">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="flex items-center gap-1.5 text-xs font-medium">
          <span className="status status-error" aria-hidden="true" />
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
        className={`input min-h-[42px] w-full ${error ? 'input-error' : ''} ${className}`}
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
        className={`select min-h-[42px] w-full ${error ? 'select-error' : ''} ${className}`}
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
  wide?: boolean;
  children: React.ReactNode;
}> = ({ open, onClose, title, description, wide, children }) => {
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
      className="modal modal-open modal-bottom sm:modal-middle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modal-box max-h-[90vh] p-5 ${wide ? 'sm:max-w-4xl' : ''}`}>
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-xs text-base-content/70">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="btn btn-circle btn-ghost btn-sm"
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
        className="skeleton h-12 w-full"
      />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-10 text-center">
    <h3 className="text-sm font-semibold">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-base-content/70">{description}</p>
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
      <div className="hidden overflow-x-auto rounded-box border border-base-300 bg-base-100 md:block">
        <table className="table">
          <thead>
            <tr className="bg-base-200">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={col.className}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={getKey(item)} className="hover:bg-base-200">
                {columns.map((col) => (
                  <td key={col.key} className={col.className}>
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
            className="card card-border border-base-300 bg-base-100 p-3.5"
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
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle ? <p className="text-xs text-base-content/70">{subtitle}</p> : null}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-base-content/70">
          No chart data recorded yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const pct = Math.round((item.value / maxVal) * 100);
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="truncate font-medium">{item.label}</span>
                  <span className="text-base-content/70 tabular-nums">
                    {item.value}
                    {item.secondary !== undefined ? ` (${item.secondary} active)` : ''}
                  </span>
                </div>
                <progress
                  className="progress progress-primary w-full"
                  value={Math.max(4, pct)}
                  max={100}
                  aria-label={item.label}
                />
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
