import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconBadge, cx } from './ui';

/** Rozbalovací skupina (místnost / kategorie): souhrn v záhlaví, položky po rozbalení. */
export function GroupCard({ title, icon, color, count, unit, value, sub, open, onToggle, check, aside, children }: {
  title: string; unit?: [string, string, string]; icon?: string; color?: string; count: number; value: ReactNode; sub?: ReactNode;
  open: boolean; onToggle: () => void;
  check?: { checked: boolean; onChange: () => void; label: string };
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="card overflow-hidden mt-3">
      <div className="flex items-center gap-3 pl-4 pr-3 min-h-[56px]">
        {check && (
          <input type="checkbox" className="w-5 h-5 shrink-0 accent-ios-blue" aria-label={check.label} checked={check.checked} onChange={check.onChange} />
        )}
        <button className="flex-1 min-w-0 flex items-center gap-3 py-2.5 text-left" onClick={onToggle} aria-expanded={open}>
          {icon ? <IconBadge icon={icon} color={color} size={34} /> : <span className="w-[34px] h-[34px] rounded-lg bg-ios-gray5 shrink-0" />}
          <span className="flex-1 min-w-0">
            <span className="block text-[16px] font-semibold truncate">{title}</span>
            <span className="block text-[12px] text-ios-gray truncate">{count} {(unit ?? ['položka', 'položky', 'položek'])[count === 1 ? 0 : count >= 2 && count <= 4 ? 1 : 2]}{sub ? <> · {sub}</> : null}</span>
          </span>
          <span className="text-[15px] font-medium shrink-0">{value}</span>
          <ChevronRight size={18} className={cx('text-ios-gray3 shrink-0 transition-transform', open && 'rotate-90')} />
        </button>
        {aside}
      </div>
      {open && <div className="border-t border-ios-sep divide-ios">{children}</div>}
    </div>
  );
}
