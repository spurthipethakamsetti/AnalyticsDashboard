import { useEffect, useRef, useState } from 'react';

/** Button that opens a floating panel; closes on outside click or Escape. */
export function Popover({ label, count = 0, children, ariaLabel, panelClassName = '' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="popover-wrap" ref={ref}>
      <button type="button" className="btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
        {count > 0 && <span className="count" aria-label={`${count} selected`}>{count}</span>}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className={`popover ${panelClassName}`.trim()} role="dialog" aria-label={ariaLabel ?? String(label)}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
