import { useState } from 'react';

/** A title's poster image. If it cannot load, a plain tile with the title's first letter is shown instead. */
export function Poster({ src, title = '', className = '' }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <span className={`poster poster-fallback ${className}`.trim()} aria-hidden="true">{title.slice(0, 1)}</span>;
  }
  return <img className={`poster ${className}`.trim()} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />;
}
