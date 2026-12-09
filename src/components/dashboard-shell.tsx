"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon, { type IconName } from "./icon";
import { Avatar } from "./ui";
import { WorkspaceGuide } from "./workspace-experience";

type NavigationItem = { name: string; icon: IconName; count?: number };
export default function DashboardShell({ name, role, activeTab, navigation, onNavigate, action, children }: {
  name: string; role: "teacher" | "student"; activeTab: string; navigation: NavigationItem[];
  onNavigate: (tab: string) => void; action?: ReactNode; children: ReactNode;
}) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const content = contentRef.current;
    const menuButton = menuTrigger.current ?? menuRef.current;
    content?.setAttribute("inert", "");
    const sidebar = sidebarRef.current;
    const focusMenu = () => {
      if (sidebar && !sidebar.contains(document.activeElement)) sidebar.querySelector<HTMLButtonElement>(".sidebar-close")?.focus({ preventScroll: true });
    };
    const onMenuTransitionEnd = (event: TransitionEvent) => {
      if (event.target === sidebar && event.propertyName === "transform") focusMenu();
    };
    const frame = requestAnimationFrame(focusMenu);
    sidebar?.addEventListener("transitionend", onMenuTransitionEnd);
    const closeAtDesktop = () => { if (window.innerWidth >= 960) setMenuOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMenuOpen(false); }
      if (event.key !== "Tab") return;
      const nodes = Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex="0"]') ?? []).filter(node => node.getClientRects().length > 0);
      if (!nodes.length) return;
      // Safari's native Tab order can omit links. Cycle explicitly so keyboard
      // navigation stays inside the drawer consistently across browsers.
      const current = nodes.indexOf(document.activeElement as HTMLElement);
      const next = current < 0 ? (event.shiftKey ? nodes.length - 1 : 0) : (current + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length;
      event.preventDefault();
      nodes[next].focus();
    };
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", closeAtDesktop);
    return () => {
      cancelAnimationFrame(frame);
      sidebar?.removeEventListener("transitionend", onMenuTransitionEnd);
      document.body.style.overflow = previousOverflow;
      content?.removeAttribute("inert");
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", closeAtDesktop);
      menuButton?.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  async function signOut() {
    setSigningOut(true); setError("");
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error("Sign out failed");
      router.replace("/"); router.refresh();
    } catch {
      setError("Не удалось выйти. Проверьте соединение и повторите попытку.");
      setSigningOut(false);
    }
  }

  function navigate(tab: string) {
    onNavigate(tab); setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  const mobileTabs = role === "teacher" ? ["Обзор", "Ученики", "Расписание", "Сообщения"] : ["Главная", "Домашние задания", "Расписание", "Чат"];
  function openMenu(button: HTMLButtonElement) { menuTrigger.current = button; setMenuOpen(true); }

  return (
    <div className={`app-shell ${role === "student" ? "student-app" : "teacher-app"}`}>
      <a className="skip-link" href="#workspace">Перейти к содержимому</a>
      <button aria-label="Закрыть меню" className={`sidebar-backdrop ${menuOpen ? "visible" : ""}`} onClick={() => setMenuOpen(false)} tabIndex={-1} type="button" />
      <aside aria-label="Основная навигация" className={`sidebar ${menuOpen ? "sidebar-open" : ""}`} id="sidebar-navigation" ref={sidebarRef}>
        <div className="sidebar-brand"><Link className="brand" href="/" aria-label="Lingua — страница входа"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></Link><button aria-label="Закрыть меню" className="icon-button sidebar-close" onClick={() => setMenuOpen(false)} type="button"><Icon name="close" /></button></div>
        <div className="account-card"><Avatar name={name} /><div><strong title={name}>{name}</strong><span>{role === "teacher" ? "Кабинет преподавателя" : "Кабинет ученика"}</span></div></div>
        <p className="nav-caption">Рабочее пространство</p>
        <nav className="app-nav" aria-label={role === "teacher" ? "Разделы преподавателя" : "Разделы ученика"}>
          {navigation.map(item => <button aria-current={activeTab === item.name ? "page" : undefined} className={activeTab === item.name ? "nav-active" : ""} key={item.name} onClick={() => navigate(item.name)} type="button"><Icon name={item.icon} /><span className="nav-label">{item.name}</span>{Boolean(item.count) && <span className="nav-count">{item.count}</span>}</button>)}
        </nav>
        <div className="sidebar-note"><span className="sidebar-note-mark">✦</span><p>Маленькие шаги.<br /><strong>Большие перемены.</strong></p></div>
        <div className="sidebar-bottom"><button onClick={() => { setHelpOpen(true); setMenuOpen(false); }} type="button"><Icon name="help" />Помощь</button><button disabled={signingOut} onClick={signOut} type="button"><Icon name="logout" />{signingOut ? "Выходим…" : "Выйти из кабинета"}</button>{error && <p className="sidebar-error" role="alert">{error}</p>}</div>
      </aside>
      <div className="app-content" ref={contentRef}>
        <header className="topbar">
          <button aria-expanded={menuOpen} aria-controls="sidebar-navigation" aria-label="Открыть меню" className="icon-button mobile-menu" onClick={event => openMenu(event.currentTarget)} ref={menuRef} type="button"><Icon name="menu" /></button>
          <div className="topbar-title"><p className="page-eyebrow">{role === "teacher" ? "Ваше пространство" : "Учимся с удовольствием"}</p><h1>{activeTab}</h1></div>
          <div className="topbar-actions"><button aria-label="Открыть подсказки" className="icon-button header-help" onClick={() => setHelpOpen(true)} title="Как пользоваться кабинетом" type="button"><Icon name="help" width="19" height="19" /></button>{action}<span className="topbar-avatar"><Avatar name={name} /></span></div>
        </header>
        <main className="workspace" id="workspace" tabIndex={-1}>
          {offline && <div className="notice notice-error" role="status"><Icon name="alert" /><p>Нет подключения к интернету. Вы можете просматривать страницу; для отправки данных нужна сеть.</p></div>}
          {children}
        </main>
        <nav aria-label="Быстрые разделы" className="mobile-dock">{mobileTabs.map(tab => { const item = navigation.find(entry => entry.name === tab); return item && <button aria-current={activeTab === tab ? "page" : undefined} aria-label={`Перейти: ${tab}`} key={tab} onClick={() => navigate(tab)} type="button"><Icon name={item.icon} width="20" height="20" /><span>{tab === "Домашние задания" ? "Задания" : tab === "Сообщения" ? "Чат" : tab}</span></button>; })}<button aria-controls="sidebar-navigation" aria-expanded={menuOpen} aria-label="Все разделы" onClick={event => openMenu(event.currentTarget)} type="button"><Icon name="menu" width="20" height="20" /><span>Ещё</span></button></nav>
        {helpOpen && <WorkspaceGuide onDismiss={() => setHelpOpen(false)} onNavigate={navigate} role={role} />}
        <footer className="workspace-footer"><span>Lingua · пространство для роста</span><span><Icon name="lock" width="14" height="14" />Личный кабинет</span></footer>
      </div>
    </div>
  );
}
