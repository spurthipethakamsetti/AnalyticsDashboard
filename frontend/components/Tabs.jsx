/** Section tabs (Overview, Content, ...). The active tab lives in the URL. */
export function Tabs({ tabs, active, onSelect }) {
  return (
    <div className="tabs" role="tablist" aria-label="Sections">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" className="tab" aria-selected={active === t.id} onClick={() => onSelect(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Compact metric chooser for tabs that do not use the big KPI tiles. */
export function MetricPicker({ metrics, metric, onSelect }) {
  return (
    <div className="seg" role="group" aria-label="Metric">
      {metrics.map((m) => (
        <button key={m.key} type="button" aria-pressed={metric === m.key} onClick={() => onSelect(m.key)}>{m.label}</button>
      ))}
    </div>
  );
}
