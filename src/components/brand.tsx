import Link from "next/link";

export function BrandName() {
  return <span className="brand-wordmark"><span>Elinafaiko</span><svg aria-hidden="true" className="brand-heart" focusable="false" viewBox="0 0 24 24"><path d="M12 21s-8.5-5.2-8.5-11.5a4.8 4.8 0 0 1 8.5-3.1 4.8 4.8 0 0 1 8.5 3.1C20.5 15.8 12 21 12 21Z" fill="currentColor" /><path d="M6.2 9.5a2.2 2.2 0 0 1 2.1-2.2" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="1.4" opacity=".65" /></svg></span>;
}

export default function Brand({ light = false }: { light?: boolean }) {
  return <Link aria-label="Elinafaiko — страница входа" className={`brand${light ? " brand-light" : ""}`} href="/"><span aria-hidden="true" className="brand-mark">E</span><BrandName /></Link>;
}
