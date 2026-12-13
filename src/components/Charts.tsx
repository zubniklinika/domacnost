import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtMoney, fmtMoneyCompact } from '../lib/format';

export const AXIS = { tick: { fontSize: 11, fill: '#8e8e93' }, axisLine: false, tickLine: false } as const;

export function ChartTooltipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="bg-white/95 backdrop-blur rounded-xl shadow-sheet px-3 py-2 text-[12px] min-w-[160px]">
      <div className="font-semibold mb-1">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 justify-between">
          <span className="flex items-center gap-1.5 text-ios-label/70">{r.color && <span className="w-2 h-2 rounded-full" style={{ background: r.color }} />}{r.label}</span>
          <span className="font-medium text-ios-label">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Vodorovný sloupcový graf (pořadí podle hodnoty) – jedna barva = velikost. */
export function HBarChart({ data, color = '#007aff', onClick }: { data: { name: string; value: number; id?: string }[]; color?: string; onClick?: (id?: string) => void }) {
  const h = Math.max(120, data.length * 30 + 20);
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={4}>
          <CartesianGrid stroke="#eef0f3" horizontal={false} />
          <XAxis type="number" tickFormatter={(v) => fmtMoneyCompact(v)} {...AXIS} />
          <YAxis type="category" dataKey="name" width={130} {...AXIS} tick={{ fontSize: 12, fill: '#3a3a3c' }} />
          <Tooltip cursor={{ fill: '#f2f2f7' }} content={({ active, payload }) => active && payload?.length ? (
            <ChartTooltipBox title={String(payload[0].payload.name)} rows={[{ label: 'Hodnota', value: fmtMoney(Number(payload[0].value)), color }]} />
          ) : null} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={20} onClick={(d) => onClick?.((d as unknown as { id?: string }).id)} style={{ cursor: onClick ? 'pointer' : undefined }}>
            {data.map((d) => <Cell key={d.name} fill={color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
