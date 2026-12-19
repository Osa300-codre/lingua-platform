"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "./icon";
import { CityPhoto } from "./learning-panels";
import { EmptyState, FileLinks, PanelHeading, type FileLink } from "./ui";

export function WorkspaceHero({ role, title, description, action, secondary }: {
  role: "teacher" | "student"; title: ReactNode; description: string; action: ReactNode; secondary?: ReactNode;
}) {
  return <section aria-label={role === "teacher" ? "Ваш учебный день" : "Ваше пространство английского"} className={`workspace-hero hero-${role}`}>
    <div className="hero-copy"><span className="hero-kicker"><span aria-hidden="true">✦</span> {role === "teacher" ? "Создавайте больше, успевайте легче" : "Большой мир начинается с маленького шага"}</span><h2>{title}</h2><p>{description}</p><div className="hero-buttons">{action}{secondary}</div><div className="hero-footnote"><Icon name="lock" width="13" height="13" />{role === "teacher" ? "У каждого ученика — своё личное пространство" : "Ваши занятия, ваш темп, поддержка рядом"}</div></div>
    <div className="hero-city"><CityPhoto city={role === "teacher" ? "london" : "new-york"} /></div>
  </section>;
}

export type QuickAction = { title: string; description: string; icon: IconName; onClick: () => void; disabled?: boolean };
export function QuickActions({ items, context }: { items: QuickAction[]; context?: ReactNode }) {
  return <section aria-label="Быстрые действия" className="quick-section"><div className="quick-heading"><div><p className="section-label">Без лишних переходов</p><h3>С чего начнём?</h3></div>{context}</div><div className="quick-actions">{items.map(item => <button className="quick-action" disabled={item.disabled} key={item.title} onClick={item.onClick} type="button"><span className="quick-icon"><Icon name={item.icon} /></span><span><strong>{item.title}</strong><small>{item.description}</small></span><Icon name="arrow" width="16" height="16" /></button>)}</div></section>;
}

export type AttentionItem = { id: string; title: string; detail: string; label: string; icon: IconName; onClick: () => void };
export function AttentionPanel({ items, emptyTitle, emptyDescription }: { items: AttentionItem[]; emptyTitle: string; emptyDescription: string }) {
  return <section className="panel attention-panel"><PanelHeading eyebrow="Ничего не упустить" title="В центре внимания" action={<span className="status-badge neutral">{items.length ? `${items.length} ${items.length === 1 ? "событие" : items.length < 5 ? "события" : "событий"}` : "Всё спокойно"}</span>} />{items.length ? <div className="attention-list">{items.map(item => <button className="attention-row" key={item.id} onClick={item.onClick} type="button"><span className="attention-icon"><Icon name={item.icon} width="18" height="18" /></span><span className="attention-copy"><small>{item.label}</small><strong>{item.title}</strong><span>{item.detail}</span></span><Icon name="arrow" width="17" height="17" /></button>)}</div> : <div className="calm-state"><span><Icon name="check" /></span><div><strong>{emptyTitle}</strong><p>{emptyDescription}</p></div></div>}</section>;
}

export type TaskFilter = "all" | "work" | "submitted" | "reviewed";
export function matchesTask(state: string | null, filter: TaskFilter) {
  return filter === "all" || (filter === "work" ? state !== "submitted" && state !== "reviewed" : state === filter);
}
export function TaskToolbar({ query, filter, onQuery, onFilter }: { query: string; filter: TaskFilter; onQuery: (query: string) => void; onFilter: (filter: TaskFilter) => void }) {
  return <div className="content-toolbar"><label className="search-field"><Icon name="search" width="18" height="18" /><input aria-label="Поиск по заданиям" onChange={event => onQuery(event.target.value)} placeholder="Найти задание…" type="search" value={query} /></label><div aria-label="Статус заданий" className="filter-chips" role="group">{([["all", "Все задания"], ["work", "Нужно выполнить"], ["submitted", "На проверке"], ["reviewed", "Проверено"]] as const).map(([value, label]) => <button aria-pressed={filter === value} key={value} onClick={() => onFilter(value)} type="button">{label}</button>)}</div></div>;
}

export function FileBrowser({ files, actions }: { files: FileLink[]; actions?: (file: FileLink) => ReactNode }) {
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState("all");
  const visible = files.filter(file => file.name.toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru")) && (format === "all" || (format === "document" ? !/^(image|audio|video)\//.test(file.mimeType) : file.mimeType.startsWith(`${format}/`))));
  return <div className="file-browser"><div className="file-browser-tools"><label className="search-field"><Icon name="search" width="18" height="18" /><input aria-label="Поиск по материалам" onChange={event => setQuery(event.target.value)} placeholder="Найти материал…" type="search" value={query} /></label><label><span className="sr-only">Формат материалов</span><select onChange={event => setFormat(event.target.value)} value={format}><option value="all">Все форматы</option><option value="document">Документы</option><option value="image">Изображения</option><option value="video">Видео</option><option value="audio">Аудио</option></select></label></div><p className="results-caption">{query || format !== "all" ? `Найдено: ${visible.length} из ${files.length}` : "Откройте файл по названию · материалы видны участникам обучения"}</p>{visible.length ? <FileLinks actions={actions} files={visible} /> : <EmptyState icon="search" title="Материал не найден" action={<button className="subtle-button small" onClick={() => { setQuery(""); setFormat("all"); }} type="button">Сбросить поиск</button>}>Попробуйте другое название или выберите все форматы.</EmptyState>}</div>;
}

export function SectionIntro({ title, children }: { title: string; children: ReactNode }) {
  return <div className="section-intro"><h2>{title}</h2><p>{children}</p></div>;
}

const teacherGuide = [
  { title: "Пригласите ученика", text: "Нажмите «Пригласить ученика», введите почту и отправьте личную ссылку. Ученик создаст пароль и попадёт в свой кабинет.", tab: "Ученики", action: "Открыть учеников", icon: "users" },
  { title: "Подготовьте занятие", text: "Выберите ученика. В расписании назначьте время и добавьте ссылку Zoom или Meet. Все даты показываются по часовому поясу вашего устройства.", tab: "Расписание", action: "Открыть расписание", icon: "calendar" },
  { title: "Дайте практику и обратную связь", text: "В разделе «Домашние задания» выберите ученика, создайте задание и проверьте ответ. Файлы, ссылки и словарь находятся в «Материалах».", tab: "Домашние задания", action: "Открыть домашние задания", icon: "book" },
  { title: "Ведите оплату без подсчётов", text: "Внесите сумму и число оплаченных уроков. После занятия подтвердите «Урок проведён» — спишется ровно один урок. Ошибочную отметку можно отменить.", tab: "Оплата", action: "Открыть оплату", icon: "file" },
] as const;
const studentGuide = [
  { title: "Загляните в расписание", text: "Здесь дата, время и ссылка для входа на урок. Время уже показано по вашему устройству. Отменить встречу можно не позднее чем за 24 часа; позже — напишите преподавателю.", tab: "Расписание", action: "К расписанию", icon: "calendar" },
  { title: "Выполните домашнее задание", text: "Откройте карточку задания, прочитайте инструкции, напишите ответ или прикрепите файл до 50 МБ. Затем нажмите «Отправить преподавателю». До проверки ответ можно обновить.", tab: "Домашние задания", action: "К заданиям", icon: "check" },
  { title: "Повторяйте в удобном темпе", text: "Документы, ссылки, подкасты и ваш личный словарь собраны в «Материалах». В «Прогрессе» — уровень, навыки и оценки преподавателя.", tab: "Материалы", action: "К материалам", icon: "book" },
  { title: "Не оставайтесь с вопросами", text: "Напишите преподавателю в личном чате. Остаток оплаченных уроков доступен в «Оплате» и меняется только после подтверждения проведённого занятия.", tab: "Чат", action: "Написать в чат", icon: "chat" },
] as const;

export function WorkspaceGuide({ role, onDismiss, onNavigate }: { role: "teacher" | "student"; onDismiss: () => void; onNavigate: (tab: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    return () => { dialog?.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog aria-labelledby="guide-title" className="workspace-guide" onCancel={event => { event.preventDefault(); onDismiss(); }} onClick={event => { if (event.target === event.currentTarget) onDismiss(); }} ref={ref}><div className="guide-body"><div className="guide-heading"><div><p className="section-label">Пара минут — и вы освоились</p><h2 id="guide-title">Здесь всё просто</h2><p>{role === "teacher" ? "Ваш маршрут от первого приглашения до проведённого урока." : "Небольшая инструкция для спокойного старта."}</p></div><button aria-label="Закрыть подсказки" autoFocus className="icon-button" onClick={onDismiss} type="button"><Icon name="close" /></button></div><ol className="guide-steps">{(role === "teacher" ? teacherGuide : studentGuide).map((step, index) => <li key={step.title}><span className="guide-step-number">0{index + 1}</span><div><h3>{step.title}</h3><p>{step.text}</p><button className="text-button" onClick={() => { onDismiss(); onNavigate(step.tab); }} type="button">{step.action}<Icon name="arrow" width="15" height="15" /></button></div></li>)}</ol><div className="guide-footer"><Icon name="lock" width="16" height="16" /><p>Учебные данные видны только ученику, его преподавателю и администратору платформы.</p></div></div></dialog>;
}
