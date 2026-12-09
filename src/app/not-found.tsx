import Icon from "@/components/icon";
import Link from "next/link";

export default function NotFound() {
  return <main className="error-page"><section className="panel error-panel"><Icon name="search" width="36" height="36" /><p className="section-label">Страница не найдена</p><h1>Кажется, вы немного свернули с пути</h1><p>Проверьте адрес или вернитесь на страницу входа.</p><Link className="primary-button" href="/">На главную <Icon name="arrow" width="16" height="16" /></Link></section></main>;
}
