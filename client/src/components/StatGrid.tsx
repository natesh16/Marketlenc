interface Item {
  label: string;
  value: unknown;
  hint?: string;
  className?: string;
}

export default function StatGrid({ items }: { items: Item[] }) {
  return (
    <div className="stats">
      {items.map((item) => (
        <div className="stat" key={item.label}>
          <small>{item.label}</small>
          <strong className={item.className ?? ''}>{String(item.value ?? '—')}</strong>
          {item.hint && <span className="stat-hint">{item.hint}</span>}
        </div>
      ))}
    </div>
  );
}
