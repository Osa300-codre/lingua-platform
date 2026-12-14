"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { EmptyState, Notice, PanelHeading } from "@/components/ui";
import { useDashboardActions } from "@/lib/use-dashboard";
import { SKILLS, LEVELS, packageBalance, rubles, type LearningData, type LearningProfile, type LessonPackage, type VocabularyEntry, type LearningGrade, type ResourceLink } from "@/lib/learning";
import { saveLessonPackage, deleteLessonPackage, saveLearningProfile, saveLearningItem, deleteLearningItem } from "@/app/teacher/learning-actions";

type Props = { learning: LearningData; studentId: string; editable?: boolean };
const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T12:00:00Z`));

export function LearningSetupNotice() {
  return <section className="panel"><PanelHeading title="Новые разделы готовятся к запуску" /><p className="muted-text">Для учёта оплаты, словаря и прогресса нужно применить обновление базы данных 202612090004. Существующие занятия и задания работают как прежде.</p></section>;
}
export function CityPhoto({ city = "london" }: { city?: "london" | "new-york" }) {
  return <figure className="city-photo"><Image alt={city === "london" ? "Тауэрский мост через Темзу в Лондоне" : "Таймс-сквер в Нью-Йорке"} height={640} src={`/images/${city}/photo.jpg`} unoptimized width={960} /><figcaption><span>{city === "london" ? "London, United Kingdom" : "New York, United States"}</span><strong>Английский открывает мир.</strong><small><a href={city === "london" ? "https://commons.wikimedia.org/wiki/File:London_Skyline_(125508655).jpeg" : "https://commons.wikimedia.org/wiki/File:New_york_times_square-terabass.jpg"} rel="noreferrer" target="_blank">Фото: {city === "london" ? "Ilya Grigorik" : "Terabass"}</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" rel="noreferrer" target="_blank">CC BY-SA 3.0</a> · кадрировано</small></figcaption></figure>;
}
export function LearningContact({ profile, teacherName }: { profile?: LearningProfile; teacherName: string }) {
  if (!profile?.telegram_url) return null;
  return <section className="panel"><PanelHeading eyebrow="Всегда на связи" title="Связь с преподавателем" /><a className="subtle-button" href={profile.telegram_url} rel="noreferrer" target="_blank">{teacherName.split(" ")[0]} · Telegram ↗</a></section>;
}

export function PaymentPanel({ learning, studentId, editable = false, compact = false, onOpen }: Props & { compact?: boolean; onOpen?: () => void }) {
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const packages = learning.packages.filter(item => item.student_id === studentId);
  const balance = packageBalance(packages);
  const [editing, setEditing] = useState<LessonPackage | "new" | null>(null);
  const [formId, setFormId] = useState("");
  const busy = Boolean(pendingAction);
  function open(item: LessonPackage | "new") { setEditing(item); setFormId(typeof item === "string" ? crypto.randomUUID() : item.id); setFeedback(null); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); form.set("studentId", studentId); form.set("id", formId); form.set("editing", String(editing !== "new"));
    if (await runAction("package", () => saveLessonPackage(form), editing === "new" ? "Оплата и уроки добавлены. Остаток обновлён." : "Пакет исправлен.")) setEditing(null);
  }
  async function remove(entry: LessonPackage) {
    const remaining = Math.max(0, entry.total_lessons - entry.used);
    if (busy || !confirm(`Удалить оплату ${rubles(entry.paid_amount)} от ${dateLabel(entry.paid_on)}? Запись исчезнет у вас и ученика.${remaining ? ` Из остатка уберётся ${remaining} уроков.` : ""} Проведённые занятия сохранятся. Отменить удаление в кабинете нельзя.`)) return;
    const form = new FormData(); form.set("id", entry.id); form.set("studentId", studentId);
    if (await runAction(`delete-${entry.id}`, () => deleteLessonPackage(form), "Оплата удалена. Проведённые занятия сохранены.")) setEditing(null);
  }
  const item = editing && editing !== "new" ? editing : null;
  return <section className="panel payment-panel"><PanelHeading eyebrow="Учёт занятий" title={compact ? "Оплата и уроки" : "Оплата и пакеты уроков"} action={compact ? onOpen && <button className="text-button" onClick={onOpen} type="button">Подробнее →</button> : editable && <button aria-expanded={Boolean(editing)} className="primary-button small" disabled={busy} onClick={() => open("new")} type="button">Добавить оплату</button>} />
    <Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    <dl className="payment-summary"><div><dt>Оплаченная сумма{packages.length > 1 ? " · всего" : ""}</dt><dd>{rubles(balance.paid)}</dd></div><div><dt>Осталось уроков</dt><dd>{balance.remaining}<span> из {balance.total}</span></dd></div></dl>
    {packages.length > 0 && balance.remaining === 0 && <p className="balance-hint">Все оплаченные уроки проведены.{editable ? " Добавьте новый пакет после оплаты." : " Обсудите следующий пакет с преподавателем."}</p>}
    <p className="muted-text">Урок списывается только после подтверждения преподавателем. Отмена занятия не уменьшает остаток.</p>
    {!compact && editing && <form className="inline-form payment-form" key={formId} onSubmit={submit}><fieldset disabled={busy}><p className="form-note">{item ? "Исправление записи об оплате. Уже проведённые уроки сохранятся." : "Новая оплата добавит уроки к текущему остатку — не заменит его."}</p><label>Оплаченная сумма, ₽<input autoFocus defaultValue={item?.paid_amount ?? ""} max="999999999" min="0" name="paidAmount" required step="0.01" type="number" /></label><label>Количество уроков<input defaultValue={item?.total_lessons ?? ""} max="10000" min={Math.max(1, item?.used ?? 0)} name="totalLessons" required step="1" type="number" /></label><label>Дата оплаты<input defaultValue={item?.paid_on ?? today()} name="paidOn" required type="date" /></label><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{busy ? "Сохраняем…" : item ? "Сохранить исправление" : "Сохранить оплату"}</button><button className="text-button" onClick={() => setEditing(null)} type="button">Отмена</button></div></fieldset></form>}
    {!compact && <div className="payment-history"><h4>История оплат</h4>{packages.length ? packages.map(entry => <article className="learning-row" key={entry.id}><div><strong>Пакет · {entry.total_lessons} уроков</strong><small>{dateLabel(entry.paid_on)} · {rubles(entry.paid_amount / entry.total_lessons)} за урок</small><small>Проведено {entry.used} · осталось {Math.max(0, entry.total_lessons - entry.used)}</small></div><div className="record-actions"><strong>{rubles(entry.paid_amount)}</strong><span className="status-badge done">✓ Оплачено</span>{editable && <div className="button-row"><button className="text-button" disabled={busy} onClick={() => open(entry)} type="button">Исправить</button><button aria-label={`Удалить оплату от ${dateLabel(entry.paid_on)}`} className="text-button content-delete" disabled={busy} onClick={() => remove(entry)} type="button">{pendingAction === `delete-${entry.id}` ? "Удаляем…" : "Удалить"}</button></div>}</div></article>) : <p className="muted-text">{editable ? "Внесите первую оплату и количество занятий для ученика." : "Преподаватель пока не добавил сведения об оплате."}</p>}</div>}
  </section>;
}

export function ProgressPanel({ learning, studentId, editable = false }: Props) {
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const [open, setOpen] = useState(false);
  const profile = learning.profiles.find(item => item.student_id === studentId);
  const busy = Boolean(pendingAction);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); form.set("studentId", studentId);
    if (await runAction("profile", () => saveLearningProfile(form), "Уровень, навыки и контакт сохранены для ученика.")) setOpen(false);
  }
  return <><section className="panel"><PanelHeading eyebrow={profile?.level ? `Уровень: ${profile.level}` : "Индивидуальный прогресс"} title="Навыки" action={editable && <button aria-expanded={open} className="subtle-button small" disabled={busy} onClick={() => setOpen(!open)} type="button">Редактировать</button>} /><Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    {open && <form className="inline-form" onSubmit={submit}><fieldset disabled={busy}><label className="form-full">Уровень английского<select defaultValue={profile?.level ?? ""} name="level"><option value="">Пока не указан</option>{LEVELS.map(level => <option key={level}>{level}</option>)}{profile?.level && !LEVELS.includes(profile.level) && <option>{profile.level}</option>}</select></label><label className="form-full">Telegram преподавателя <small>Необязательно · https://t.me/username</small><input defaultValue={profile?.telegram_url ?? ""} maxLength={100} name="telegramUrl" placeholder="https://t.me/username" type="url" /></label>{SKILLS.map(skill => <label key={skill.key}>{skill.label}, %<input defaultValue={profile?.[skill.key] ?? ""} max="100" min="0" name={skill.key} placeholder="Пока не оценено" step="1" type="number" /></label>)}<p className="form-note">Проценты оценивает преподаватель. Пустое поле означает «пока не оценено», а не нулевой результат.</p><div className="button-row"><button className="primary-button" disabled={busy} type="submit">Сохранить прогресс</button><button className="text-button" onClick={() => setOpen(false)} type="button">Отмена</button></div></fieldset></form>}
    <dl className="skills-list">{SKILLS.map(skill => { const value = profile?.[skill.key]; return <div key={skill.key}><div className="skill-label"><dt>{skill.label}</dt><dd>{value == null ? "Пока не оценено" : `${value}%`}</dd></div>{value != null && <meter aria-label={skill.label} max={100} min={0} title={`${skill.label}: ${value}% · оценка преподавателя`} value={value}>{value}%</meter>}</div>; })}</dl><p className="muted-text">Оценка навыков преподавателем, не автоматический результат тестирования.</p>
  </section><RecordPanel category="grade" editable={editable} items={learning.grades.filter(item => item.student_id === studentId)} studentId={studentId} /></>;
}

type RecordItem = VocabularyEntry | LearningGrade | ResourceLink;
type Category = "word" | "grade" | "link";
export function VocabularyPanel({ learning, studentId, editable = false }: Props) { return <RecordPanel category="word" editable={editable} items={learning.words.filter(item => item.student_id === studentId)} studentId={studentId} />; }
export function ResourceLinksPanel({ learning, studentId, editable = false }: Props) { return <RecordPanel category="link" editable={editable} items={learning.links.filter(item => item.student_id === studentId)} studentId={studentId} />; }
function RecordPanel({ category, studentId, editable, items }: { category: Category; studentId: string; editable: boolean; items: RecordItem[] }) {
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const [editing, setEditing] = useState<RecordItem | "new" | null>(null);
  const [formId, setFormId] = useState("");
  const [search, setSearch] = useState("");
  const busy = Boolean(pendingAction);
  const labels = { word: ["Словарь", "Добавить слово"], grade: ["Оценки", "Добавить оценку"], link: ["Ссылки и подкасты", "Добавить ссылку"] }[category];
  function open(item: RecordItem | "new") { setEditing(item); setFormId(typeof item === "string" ? crypto.randomUUID() : item.id); setFeedback(null); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); form.set("studentId", studentId); form.set("category", category); form.set("id", formId); form.set("editing", String(editing !== "new"));
    if (await runAction("save", () => saveLearningItem(form), "Сохранено. Изменения доступны ученику.")) setEditing(null);
  }
  async function remove(item: RecordItem) {
    if (!confirm("Удалить эту запись? Она больше не будет видна ученику.")) return;
    const form = new FormData(); form.set("studentId", studentId); form.set("category", category); form.set("id", item.id);
    await runAction(item.id, () => deleteLearningItem(form), "Запись удалена.");
  }
  const item = editing && editing !== "new" ? editing : null;
  const word = item as VocabularyEntry | null; const grade = item as LearningGrade | null; const link = item as ResourceLink | null;
  const visible = category === "word" ? items.filter(entry => `${(entry as VocabularyEntry).word} ${(entry as VocabularyEntry).translation}`.toLocaleLowerCase("ru").includes(search.trim().toLocaleLowerCase("ru"))) : items;
  return <section className="panel"><PanelHeading title={labels[0]} action={editable && <button aria-expanded={Boolean(editing)} className="subtle-button small" disabled={busy} onClick={() => open("new")} type="button">{labels[1]}</button>} /><Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    {editing && <form className="inline-form" key={formId} onSubmit={submit}><fieldset disabled={busy}>
      {category === "word" ? <><label>Слово или фраза<input autoFocus defaultValue={word?.word ?? ""} maxLength={120} name="word" required /></label><label>Перевод<input defaultValue={word?.translation ?? ""} maxLength={300} name="translation" required /></label></> : <label className="form-full">Название {category === "grade" ? "работы" : "материала"}<input autoFocus defaultValue={grade?.title ?? ""} maxLength={180} minLength={2} name="title" required /></label>}
      {category === "grade" && <><label>Балл<input defaultValue={grade?.score ?? ""} max={1000} min={0} name="score" required step="0.01" type="number" /></label><label>Максимум баллов<input defaultValue={grade?.maximum ?? 10} max={1000} min={0.01} name="maximum" required step="0.01" type="number" /></label><label>Дата работы<input defaultValue={grade?.graded_on ?? today()} name="graded_on" required type="date" /></label></>}
      {category === "link" && <><label className="form-full">Ссылка на материал<input defaultValue={link?.url ?? ""} maxLength={2000} name="url" pattern="https://.*" placeholder="https://…" required type="url" /></label><label>Тип материала<select defaultValue={link?.kind ?? "link"} name="kind"><option value="link">Ссылка</option><option value="audio">Аудио / подкаст</option><option value="video">Видео</option><option value="pdf">PDF</option></select></label></>}
      <div className="button-row"><button className="primary-button" disabled={busy} type="submit">{busy ? "Сохраняем…" : "Сохранить"}</button><button className="text-button" onClick={() => setEditing(null)} type="button">Отмена</button></div></fieldset></form>}
    {category === "word" && items.length > 0 && <label className="vocabulary-search"><span className="sr-only">Поиск по словарю</span><input onChange={event => setSearch(event.target.value)} placeholder="Найти слово или перевод…" type="search" value={search} /></label>}
    {visible.length === 0 ? <EmptyState icon={category === "grade" ? "check" : "book"} title={search ? "Слово не найдено" : category === "word" ? "Ваш личный словарь" : category === "grade" ? "Всё впереди" : "Полезное для занятий"}>{search ? "Попробуйте другое слово или перевод." : editable ? "Добавьте запись — ученик увидит её в своём кабинете." : "Преподаватель добавит сюда материалы по мере занятий."}</EmptyState> : <div className="learning-records">{visible.map(entry => <article className="learning-row" key={entry.id}><div>{category === "word" ? <><strong lang="en">{(entry as VocabularyEntry).word}</strong><p>{(entry as VocabularyEntry).translation}</p></> : category === "grade" ? <><strong>{(entry as LearningGrade).title}</strong><small>{dateLabel((entry as LearningGrade).graded_on)}</small></> : <><a className="resource-link" href={(entry as ResourceLink).url} rel="noreferrer" target="_blank">{(entry as ResourceLink).title} ↗</a><small>{{ audio: "Аудио / подкаст", video: "Видео", pdf: "PDF", link: "Ссылка" }[(entry as ResourceLink).kind]}</small></>}</div><div className="record-actions">{category === "grade" && <strong>{(entry as LearningGrade).score}/{(entry as LearningGrade).maximum}</strong>}{editable && <div className="button-row"><button aria-label={`Редактировать ${"word" in entry ? entry.word : entry.title}`} className="text-button" disabled={busy} onClick={() => open(entry)} type="button">Изменить</button><button aria-label={`Удалить ${"word" in entry ? entry.word : entry.title}`} className="text-button" disabled={busy} onClick={() => remove(entry)} type="button">Удалить</button></div>}</div></article>)}</div>}
  </section>;
}
