"use client";

import Icon from "@/components/icon";
import Link from "next/link";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="error-page"><section className="panel error-panel"><Icon name="alert" width="36" height="36" /><h1>Не удалось загрузить страницу</h1><p>Проверьте подключение к интернету и попробуйте ещё раз. Ваши данные не потеряны.</p><div className="button-row"><button className="primary-button" onClick={reset} type="button"><Icon name="refresh" width="16" height="16" />Попробовать снова</button><Link className="subtle-button" href="/">На страницу входа</Link></div></section></main>;
}
