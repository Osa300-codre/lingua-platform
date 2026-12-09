export default function Loading() {
  return <div aria-busy="true" aria-label="Загружаем кабинет" className="loading-shell" role="status"><span className="sr-only">Загружаем кабинет…</span><div aria-hidden="true" className="skeleton skeleton-header" /><div aria-hidden="true" className="skeleton skeleton-banner" /><div aria-hidden="true" className="skeleton skeleton-panel" /></div>;
}
