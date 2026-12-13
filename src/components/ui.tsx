import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ICONS, Icon } from '../lib/icons';
import { PALETTE } from '../lib/labels';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ─── Layout ──────────────────────────────────────────────────

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('mx-auto w-full max-w-5xl px-4 md:px-8 pb-28 md:pb-12', className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, back, actions }: { title: ReactNode; subtitle?: ReactNode; back?: boolean | string; actions?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="pt-4 md:pt-8 pb-2">
      {back && (
        <button className="btn-plain -ml-3 h-8 mb-1" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
          <ChevronLeft size={20} /> Zpět
        </button>
      )}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] md:text-[34px] font-bold tracking-tight leading-tight break-words line-clamp-2">{title}</h1>
          {subtitle && <div className="text-ios-gray text-[15px] mt-0.5">{subtitle}</div>}
        </div>
        {actions && <div className="flex items-center gap-1 shrink-0 no-print">{actions}</div>}
      </div>
    </header>
  );
}

export function Section({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {(title || action) && (
        <div className="flex items-center justify-between mt-6 mb-1.5 px-1">
          {title ? <h2 className="text-[13px] uppercase tracking-wide text-ios-gray font-medium px-3">{title}</h2> : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('card overflow-hidden divide-ios', className)}>{children}</div>;
}

export function Row({ icon, iconColor, title, subtitle, right, onClick, chevron = !!onClick, className }: {
  icon?: ReactNode; iconColor?: string; title: ReactNode; subtitle?: ReactNode; right?: ReactNode;
  onClick?: () => void; chevron?: boolean; className?: string;
}) {
  return (
    <div className={cx(onClick ? 'row-link' : 'row', className)} onClick={onClick} role={onClick ? 'button' : undefined}>
      {icon && (
        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: iconColor ?? '#8e8e93' }}>
          {icon}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="text-[15px] truncate">{title}</div>
        {subtitle && <div className="text-[13px] text-ios-gray truncate">{subtitle}</div>}
      </div>
      {right && <div className="text-[15px] text-ios-gray shrink-0 text-right">{right}</div>}
      {chevron && <ChevronRight size={18} className="text-ios-gray3 shrink-0" />}
    </div>
  );
}

export function IconBadge({ icon, color, size = 32 }: { icon?: string; color?: string; size?: number }) {
  return (
    <div className="rounded-lg flex items-center justify-center shrink-0 text-white" style={{ background: color ?? '#8e8e93', width: size, height: size }}>
      <Icon name={icon} size={Math.round(size * 0.55)} />
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="card-pad text-center py-10 px-6">
      {icon && <div className="mx-auto mb-3 w-12 h-12 rounded-full bg-ios-gray6 flex items-center justify-center text-ios-gray">{icon}</div>}
      <div className="font-semibold">{title}</div>
      {text && <div className="text-ios-gray text-[14px] mt-1 max-w-sm mx-auto">{text}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, color, onClick }: { label: string; value: ReactNode; hint?: ReactNode; color?: string; onClick?: () => void }) {
  return (
    <div className={cx('card-pad', onClick && 'cursor-pointer hover:shadow-md transition')} onClick={onClick}>
      <div className="text-[13px] text-ios-gray">{label}</div>
      <div className="text-[22px] font-semibold tracking-tight mt-0.5" style={{ color }}>{value}</div>
      {hint && <div className="text-[12px] text-ios-gray mt-0.5">{hint}</div>}
    </div>
  );
}

export function Badge({ children, color = '#8e8e93', solid }: { children: ReactNode; color?: string; solid?: boolean }) {
  return (
    <span className="chip" style={solid ? { background: color, color: '#fff' } : { background: color + '1f', color }}>
      {children}
    </span>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cx('inline-flex bg-ios-gray5/70 rounded-[10px] p-0.5 overflow-x-auto no-scrollbar max-w-full', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cx('px-3 h-8 rounded-[8px] text-[13px] font-medium whitespace-nowrap transition', value === o.value ? 'bg-white shadow-card text-ios-label' : 'text-ios-label/70')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Hledat', autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <div className="relative">
      <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-ios-gray" />
      <input className="input pl-9 pr-9 bg-ios-gray5/60" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} type="search" />
      {value && (
        <button className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-ios-gray3 text-white flex items-center justify-center" onClick={() => onChange('')} aria-label="Vymazat">
          <X size={13} />
        </button>
      )}
    </div>
  );
}

// ─── Formuláře ───────────────────────────────────────────────

export function Field({ label, children, error, hint, className }: { label: string; children: ReactNode; error?: string; hint?: string; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {error ? <span className="block text-[12px] text-ios-red mt-1 ml-1">{error}</span> : hint ? <span className="block text-[12px] text-ios-gray mt-1 ml-1">{hint}</span> : null}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx('input', props.className)} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={cx('input', props.className)} />;
}

export function Select({ value, onChange, children, className, ...rest }: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & { onChange: (v: string) => void }) {
  return (
    <select {...rest} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={cx('input appearance-none pr-8 bg-[url("data:image/svg+xml;utf8,<svg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%238e8e93%27 stroke-width=%272.5%27><path d=%27m6 9 6 6 6-6%27/></svg>")] bg-no-repeat bg-[right_0.75rem_center]', className)}>
      {children}
    </select>
  );
}

/** Číselný vstup pro částky v Kč. Prázdná hodnota = null. */
export function MoneyInput({ value, onChange, placeholder = '0', ...rest }: { value?: number | null; onChange: (v: number | null) => void; placeholder?: string; id?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const parsed = text.trim() === '' ? null : Number(text.replace(/\s/g, '').replace(',', '.'));
    if (parsed !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const invalid = text.trim() !== '' && !Number.isFinite(Number(text.replace(/\s/g, '').replace(',', '.')));
  return (
    <div className="relative">
      <input {...rest} inputMode="decimal" className={cx('input pr-10', invalid && 'border-ios-red')} value={text} placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.replace(/\s/g, '').replace(',', '.');
          if (t === '') onChange(null);
          else if (Number.isFinite(Number(t)) && Number(t) >= 0) onChange(Number(t));
        }} />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ios-gray text-[14px]">Kč</span>
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PALETTE.map((c) => (
        <button type="button" key={c} onClick={() => onChange(c)} aria-label={c}
          className={cx('w-8 h-8 rounded-full transition', value === c && 'ring-2 ring-offset-2 ring-ios-blue')} style={{ background: c }} />
      ))}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="w-8 h-8 rounded-full overflow-hidden border-0 p-0 bg-transparent" />
    </div>
  );
}

export function IconPicker({ value, onChange, color }: { value: string; onChange: (v: string) => void; color: string }) {
  return (
    <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5 max-h-44 overflow-y-auto p-0.5">
      {Object.keys(ICONS).map((k) => (
        <button type="button" key={k} onClick={() => onChange(k)}
          className={cx('aspect-square rounded-lg flex items-center justify-center transition', value === k ? 'text-white' : 'bg-ios-gray6 text-ios-label/70 hover:bg-ios-gray5')}
          style={value === k ? { background: color } : undefined}>
          <Icon name={k} size={18} />
        </button>
      ))}
    </div>
  );
}

// ─── Modální okna ────────────────────────────────────────────

export function Sheet({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center no-print">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px] animate-[fadeIn_.15s]" onClick={onClose} />
      <div className={cx('relative bg-ios-bg w-full sm:rounded-2xl rounded-t-2xl shadow-sheet max-h-[92vh] flex flex-col', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between px-4 pt-3 pb-2 border-b border-ios-sep/70 bg-white/80 backdrop-blur rounded-t-2xl">
          <div className="font-semibold text-[17px] truncate">{title}</div>
          <button className="btn-icon text-ios-gray" onClick={onClose} aria-label="Zavřít"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto px-4 py-4 flex-1">{children}</div>
        {footer && <div className="px-4 py-3 border-t border-ios-sep/70 bg-white/80 flex gap-2 justify-end pb-safe">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

interface ConfirmOpts { title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean; requireText?: string }
interface UIContext {
  confirm: (o: ConfirmOpts) => Promise<boolean>;
  toast: (msg: string, kind?: 'ok' | 'error' | 'info') => void;
}
const Ctx = createContext<UIContext | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirmState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState('');
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const n = useRef(0);

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => { setTyped(''); setConfirmState({ ...o, resolve }); }), []);
  const toast = useCallback((msg: string, kind: 'ok' | 'error' | 'info' = 'ok') => {
    const id = ++n.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);

  const close = (v: boolean) => { confirmState?.resolve(v); setConfirmState(null); };
  const blocked = !!confirmState?.requireText && typed.trim() !== confirmState.requireText;

  return (
    <Ctx.Provider value={{ confirm, toast }}>
      {children}
      <Sheet open={!!confirmState} onClose={() => close(false)} title={confirmState?.title}
        footer={<>
          <button className="btn-secondary" onClick={() => close(false)}>Zrušit</button>
          <button className={confirmState?.danger ? 'btn bg-ios-red text-white' : 'btn-primary'} disabled={blocked} onClick={() => close(true)}>{confirmState?.confirmLabel ?? 'Potvrdit'}</button>
        </>}>
        <div className="text-[15px] text-ios-label/80 space-y-2">{confirmState?.message}</div>
        {confirmState?.requireText && (
          <Field label={`Pro potvrzení napište „${confirmState.requireText}“`} className="mt-4">
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          </Field>
        )}
      </Sheet>
      {createPortal(
        <div className="fixed top-3 inset-x-0 z-[60] flex flex-col items-center gap-2 pointer-events-none pt-safe no-print">
          {toasts.map((t) => (
            <div key={t.id} className={cx('pointer-events-auto px-4 py-2.5 rounded-full shadow-sheet text-[14px] font-medium max-w-[90vw]',
              t.kind === 'error' ? 'bg-ios-red text-white' : 'bg-ios-label/90 text-white backdrop-blur')}>{t.msg}</div>
          ))}
        </div>,
        document.body,
      )}
    </Ctx.Provider>
  );
}

export function useUI() {
  const c = useContext(Ctx);
  if (!c) throw new Error('UIProvider chybí');
  return c;
}

export function KeyVal({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 min-h-[44px]">
      <div className="text-ios-gray text-[15px] shrink-0">{label}</div>
      <div className="text-[15px] text-right break-words min-w-0">{value === undefined || value === null || value === '' ? <span className="text-ios-gray3">—</span> : value}</div>
    </div>
  );
}
