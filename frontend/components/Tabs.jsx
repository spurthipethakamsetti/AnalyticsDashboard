/** Section tabs (Overview, Content, Audience, Revenue). The active tab lives in the URL. */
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

/** Rounded filter pills (Latest, Views, Viewers...). `items` are { id, label }. */
export function Pills({ items, active, onSelect, label }) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {items.map((p) => (
        <button key={p.id} type="button" className="pill" aria-pressed={active === p.id} onClick={() => onSelect(p.id)}>{p.label}</button>
      ))}
    </div>
  );
}
