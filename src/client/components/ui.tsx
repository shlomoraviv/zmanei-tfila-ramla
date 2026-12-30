import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { cx } from '../lib/format';

/* ------------------------------- Brand mark ------------------------------- */

export function BrandMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={cx('brand-mark', className)} aria-hidden="true">
      <defs>
        <linearGradient id="brand-mark-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-600)" />
          <stop offset="1" stopColor="var(--brand-800)" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="17" fill="url(#brand-mark-gradient)" />
      <path
        d="M14 48V30c0-9.9 8.1-18 18-18s18 8.1 18 18v18h-7V30c0-6.1-4.9-11-11-11s-11 4.9-11 11v18z"
        fill="#f6eedd"
      />
      <circle cx="32" cy="33" r="5.5" fill="var(--gold-500)" />
      <rect x="26" y="42" width="12" height="3" rx="1.5" fill="#f6eedd" />
    </svg>
  );
}

/* --------------------------------- Spinner -------------------------------- */

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cx('spin', className)} aria-hidden="true" />;
}

/* --------------------------------- Button --------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold' | 'soft';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  fullWidth,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx('btn', `btn-${variant}`, `btn-${size}`, fullWidth && 'btn-block', loading && 'is-loading', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : icon ? <span className="btn-icon">{icon}</span> : null}
      {children ? <span className="btn-label">{children}</span> : null}
    </button>
  );
}

/* ---------------------------------- Badge --------------------------------- */

type BadgeTone = 'neutral' | 'brand' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

export function Badge({
  tone = 'neutral',
  children,
  icon,
  className,
  dot,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span className={cx('badge', `badge-${tone}`, className)}>
      {dot ? <span className="badge-dot" aria-hidden="true" /> : null}
      {icon ? <span className="badge-icon">{icon}</span> : null}
      {children}
    </span>
  );
}

/* ---------------------------------- Field --------------------------------- */

export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('field', error && 'has-error', className)}>
      {label ? (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required ? <span className="req" aria-hidden="true">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <div className="field-error" role="alert">{error}</div> : null}
      {hint && !error ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

/* ---------------------------------- Modal --------------------------------- */

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: ReactNode;
  footer?: ReactNode;
  closeOnBackdrop?: boolean;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  size = 'md',
  children,
  footer,
  closeOnBackdrop = true,
  className,
}: ModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => {
      if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
        const autofocus = panelRef.current.querySelector<HTMLElement>('[data-autofocus]');
        if (autofocus) autofocus.focus();
        else panelRef.current.focus();
      }
    }, 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cx('modal-panel', `modal-${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panelRef}
        tabIndex={-1}
      >
        <div className="modal-head">
          <div className="modal-head-main">
            {icon ? <div className="modal-icon">{icon}</div> : null}
            <div>
              <h2 id={titleId} className="modal-title">{title}</h2>
              {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
            </div>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="סגירה">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/* ----------------------------- Confirm dialog ----------------------------- */

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'אישור',
  cancelLabel = 'ביטול',
  tone = 'danger',
  loading,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      icon={<AlertTriangle size={20} />}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="confirm-message">{message}</div>
      {children}
    </Modal>
  );
}

/* ---------------------------------- Toast --------------------------------- */

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const remove = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, message: string) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((list) => [...list.slice(-3), { id, tone, message }]);
      window.setTimeout(() => remove(id), tone === 'error' ? 6500 : 4200);
    },
    [remove],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => push('success', message),
      error: (message) => push('error', message),
      info: (message) => push('info', message),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={cx('toast', `toast-${t.tone}`)} role={t.tone === 'error' ? 'alert' : 'status'}>
            <span className="toast-icon" aria-hidden="true">
              {t.tone === 'success' ? <CheckCircle2 size={19} /> : t.tone === 'error' ? <XCircle size={19} /> : <Info size={19} />}
            </span>
            <span className="toast-text">{t.message}</span>
            <button type="button" className="toast-close" onClick={() => remove(t.id)} aria-label="סגירת התראה">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

/* --------------------------------- Switch --------------------------------- */

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  id,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <label className={cx('switch-row', disabled && 'is-disabled')} htmlFor={inputId}>
      <input
        id={inputId}
        type="checkbox"
        className="switch-input"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
      {label || description ? (
        <span className="switch-text">
          {label ? <span className="switch-label">{label}</span> : null}
          {description ? <span className="switch-desc">{description}</span> : null}
        </span>
      ) : null}
    </label>
  );
}

/* ------------------------------ Segmented tabs ----------------------------- */

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  ariaLabel,
  className,
}: {
  options: Array<{ value: T; label: ReactNode; icon?: ReactNode }>;
  value: T;
  onChange: (next: T) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={cx('segmented', `segmented-${size}`, className)} role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          className={cx('segmented-item', value === opt.value && 'is-active')}
          onClick={() => onChange(opt.value)}
        >
          {opt.icon ? <span className="segmented-icon">{opt.icon}</span> : null}
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------- Empty state ------------------------------ */

export function EmptyState({
  icon,
  title,
  text,
  action,
  compact,
}: {
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('empty-state', compact && 'is-compact')}>
      {icon ? <div className="empty-icon" aria-hidden="true">{icon}</div> : null}
      <h3 className="empty-title">{title}</h3>
      {text ? <p className="empty-text">{text}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

/* ------------------------------- Error panel ------------------------------ */

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-panel" role="alert">
      <div className="error-panel-icon" aria-hidden="true"><AlertTriangle size={22} /></div>
      <div className="error-panel-body">
        <div className="error-panel-title">לא הצלחנו לטעון את הנתונים</div>
        <div className="error-panel-text">{message}</div>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>ניסיון נוסף</Button>
      ) : null}
    </div>
  );
}

/* ------------------------------ Inline notice ----------------------------- */

export function Notice({
  tone = 'info',
  children,
  icon,
  className,
}: {
  tone?: 'info' | 'warning' | 'success' | 'danger' | 'brand';
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('notice', `notice-${tone}`, className)}>
      {icon ? <span className="notice-icon" aria-hidden="true">{icon}</span> : null}
      <div className="notice-body">{children}</div>
    </div>
  );
}

/* ---------------------------------- Copy ---------------------------------- */

export function CopyButton({ value, label = 'העתקה' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success('הועתק ללוח');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('לא ניתן להעתיק אוטומטית. יש לסמן את הקישור ולהעתיק ידנית.');
    }
  };
  return (
    <Button variant="secondary" size="sm" icon={copied ? <CheckCircle2 size={15} /> : null} onClick={copy}>
      {copied ? 'הועתק' : label}
    </Button>
  );
}

/* ----------------------------- Page header ------------------------------- */

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {eyebrow ? <div className="page-head-eyebrow">{eyebrow}</div> : null}
        <h1 className="page-head-title">{title}</h1>
        {subtitle ? <p className="page-head-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </header>
  );
}

/* -------------------------------- Skeleton -------------------------------- */

export function SkeletonBlock({ height, className, style }: { height?: number; className?: string; style?: CSSProperties }) {
  return <div className={cx('skeleton', className)} style={{ height, ...style }} aria-hidden="true" />;
}
