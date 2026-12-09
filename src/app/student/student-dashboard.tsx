"use client";

import { useState, type FormEvent } from "react";
import DashboardShell from "@/components/dashboard-shell";
import Icon, { type IconName } from "@/components/icon";
import { ChatPanel, EmptyState, FileLinks, Notice, PanelHeading, UploadField, type FileLink } from "@/components/ui";
import { withUploadedAttachment } from "@/lib/upload-attachment";
import { useDashboardActions, useLiveRefresh, useLocalTimeZone } from "@/lib/use-dashboard";
import { formatDate as dateInZone, formatTime as timeInZone, isFuture, HOMEWORK_ACCEPT, validateAttachment } from "@/lib/presentation";
import { CityPhoto, LearningContact, PaymentPanel, ProgressPanel, ResourceLinksPanel, VocabularyPanel } from "@/components/learning-panels";
import type { LearningData } from "@/lib/learning";
import { cancelStudentLesson, sendStudentMessage, submitHomework } from "./actions";

export type StudentDashboardData = {
  learning: LearningData;
  now: string; studentId: string; profileName: string; teacherName: string; conversationId: string | null;
  lessons: Array<{ id: string; title: string; notes: string; zoomUrl: string | null; startsAt: string; endsAt: string; state: string }>;
  tasks: Array<{ id: string; title: string; instructions: string; dueAt: string | null; state: string | null; body: string; attachments: FileLink[]; submittedFiles: FileLink[] }>;
  messages: Array<{ id: string; body: string; createdAt: string; incoming: boolean }>;
  materials: FileLink[];
};
type StudentTab = "Главная" | "Расписание" | "Домашние задания" | "Материалы" | "Прогресс" | "Оплата" | "Чат";

export default function StudentDashboard({ data }: { data: StudentDashboardData }) {
  const timeZone = useLocalTimeZone();
  const formatDate = (value: string | null) => dateInZone(value, timeZone);
  const formatTime = (value: string) => timeInZone(value, timeZone);
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const [activeTab, setActiveTab] = useState<StudentTab>("Главная");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(data.tasks[0]?.id ?? null);
  const [message, setMessage] = useState("");
  const [uploadVersion, setUploadVersion] = useState(0);
  const busy = Boolean(pendingAction);
  const upcomingLessons = data.lessons.filter(lesson => lesson.state === "scheduled" && isFuture(lesson.endsAt, data.now));
  const nextLesson = upcomingLessons[0];
  const completedTasks = data.tasks.filter(task => task.state === "reviewed").length;
  const activeTasks = data.tasks.filter(task => task.state !== "reviewed").length;
  const refresh = useLiveRefresh(activeTab === "Чат" || activeTab === "Главная", busy);
  function selectTab(tab: string) { setActiveTab(tab as StudentTab); setFeedback(null); if (tab === "Чат" || tab === "Главная") refresh(); }

  async function handleHomework(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("attachment");
    const issue = validateAttachment(file instanceof File && file.size ? file : null);
    if (issue) { setFeedback({ kind: "error", text: issue }); return; }
    if (await runAction("homework", () => withUploadedAttachment(form, data.studentId, "homework-submissions", submitHomework), "Работа отправлена преподавателю.")) setUploadVersion(value => value + 1);
  }
  async function handleMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!data.conversationId || !message.trim()) return;
    const form = new FormData(); form.set("conversationId", data.conversationId); form.set("body", message);
    if (await runAction("message", () => sendStudentMessage(form))) setMessage("");
  }
  async function cancelLesson(id: string) {
    if (!confirm("Отменить занятие? Преподаватель увидит изменение в расписании.")) return;
    const form = new FormData(); form.set("lessonId", id);
    await runAction(id, () => cancelStudentLesson(form), "Занятие отменено.");
  }
  function chat(compact = false) {
    return <ChatPanel available={Boolean(data.conversationId)} compact={compact} disabled={busy} messages={data.messages} onChange={setMessage} onSubmit={handleMessage} title={`Чат · ${compact ? data.teacherName.split(" ")[0] : data.teacherName}`} value={message} />;
  }
  function materials() {
    return <section className="panel"><PanelHeading eyebrow="Ваша библиотека" title="Учебные материалы" action={<span className="status-badge neutral">{data.materials.length}</span>} />{data.materials.length ? <FileLinks files={data.materials} /> : <EmptyState icon="file" title="Всё нужное для занятий">Здесь появятся материалы, которые подготовит преподаватель.</EmptyState>}</section>;
  }

  function lessonCard(lesson: StudentDashboardData["lessons"][number]) {
    const canCancel = lesson.state === "scheduled" && new Date(lesson.startsAt).getTime() > new Date(data.now).getTime() + 86_400_000;
    const ended = lesson.state === "completed";
    const awaitingConfirmation = lesson.state === "scheduled" && !isFuture(lesson.endsAt, data.now);
    return <article className={`lesson-row ${lesson.state === "cancelled" ? "cancelled" : ""}`} key={lesson.id}>
      <time className="lesson-date" dateTime={lesson.startsAt}><strong>{formatDate(lesson.startsAt).split(" ")[0]}</strong><span>{formatDate(lesson.startsAt).split(" ")[1]}</span></time>
      <div className="lesson-info"><strong>{lesson.title}</strong><p>{lesson.notes || `С ${data.teacherName}`}</p><span className="lesson-time">{formatTime(lesson.startsAt)}–{formatTime(lesson.endsAt)} · {Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60_000)} мин</span></div>
      <div className="lesson-actions">{lesson.state === "cancelled" ? <span className="status-badge muted">Отменено</span> : ended ? <span className="status-badge done">✓ Проведён</span> : awaitingConfirmation ? <span className="status-badge">Ожидает подтверждения</span> : <>{lesson.zoomUrl && <a className="primary-button small" href={lesson.zoomUrl} rel="noreferrer" target="_blank"><Icon name="external" width="15" height="15" />На занятие</a>}{canCancel && <button className="text-button" disabled={busy} onClick={() => cancelLesson(lesson.id)} type="button">{pendingAction === lesson.id ? "Отменяем…" : "Отменить"}</button>}</>}</div>
    </article>;
  }
  function schedule() {
    return <section className="panel"><PanelHeading eyebrow="Ваш календарь" title="Расписание занятий" action={<span className="status-badge neutral">{upcomingLessons.length} впереди</span>} />{data.lessons.length ? <div className="lesson-list">{data.lessons.map(lessonCard)}</div> : <EmptyState icon="calendar" title="Занятий пока нет">Когда преподаватель назначит встречу, она появится здесь.</EmptyState>}<p className="lesson-cancel-hint">Время — по вашему устройству. Самостоятельная отмена возможна не позднее чем за 24 часа до занятия. Позже — напишите преподавателю.</p></section>;
  }
  function tasks() {
    return <section className="panel"><PanelHeading eyebrow="Практика" title="Домашние задания" action={<span className="status-badge neutral">{completedTasks} из {data.tasks.length} проверено</span>} />
      {data.tasks.length === 0 ? <EmptyState icon="check" title="Можно выдохнуть">Новых заданий пока нет. Возвращайтесь после занятия.</EmptyState> : <div className="task-list">{data.tasks.map(task => <article className="task-card" key={task.id}>
        <button aria-controls={`task-${task.id}`} aria-expanded={selectedTaskId === task.id} className="task-select" onClick={() => { setSelectedTaskId(selectedTaskId === task.id ? null : task.id); }} type="button"><span className={`task-state ${task.state === "reviewed" ? "complete" : ""}`}><Icon name={task.state === "reviewed" ? "check" : "book"} width="13" height="13" /></span><span><strong>{task.title}</strong><small>{task.state === "reviewed" ? "Проверено преподавателем" : task.state === "submitted" ? "Отправлено на проверку" : task.dueAt ? `Сдать до ${formatDate(task.dueAt)}` : "Без срока сдачи"}</small></span><Icon name="chevron" /></button>
        {selectedTaskId === task.id && <div className="task-details" id={`task-${task.id}`}><p className="task-description">{task.instructions || "Выполните задание и отправьте ответ преподавателю."}</p>{task.attachments.length > 0 && <FileLinks files={task.attachments} />}
          {(task.body || task.submittedFiles.length > 0) && <div className="submission-preview"><h4>Ваш отправленный ответ</h4>{task.body && <p>{task.body}</p>}<FileLinks files={task.submittedFiles} /></div>}
          {task.state === "reviewed" ? <span className="status-badge done"><Icon name="check" width="14" height="14" />Работа проверена</span> : <form className="homework-form" key={`${task.id}-${uploadVersion}`} onSubmit={handleHomework}><input name="assignmentId" type="hidden" value={task.id} /><UploadField accept={HOMEWORK_ACCEPT} disabled={busy} label="Прикрепить выполненное задание" /><label>Ваш ответ<textarea defaultValue={task.body} disabled={busy} maxLength={10_000} name="body" placeholder="Напишите ответ или приложите файл" rows={3} /></label><button className="primary-button" disabled={busy} type="submit"><Icon name="send" width="16" height="16" />{pendingAction === "homework" ? "Отправляем…" : task.state === "submitted" ? "Обновить ответ" : "Отправить преподавателю"}</button></form>}
        </div>}
      </article>)}</div>}
    </section>;
  }
  const navigation: Array<{ name: StudentTab; icon: IconName; count?: number }> = [
    { name: "Главная", icon: "home" }, { name: "Расписание", icon: "calendar", count: upcomingLessons.length }, { name: "Домашние задания", icon: "check", count: activeTasks }, { name: "Материалы", icon: "book", count: data.materials.length + data.learning.links.length }, { name: "Прогресс", icon: "check" }, { name: "Оплата", icon: "file" }, { name: "Чат", icon: "chat" },
  ];
  return <DashboardShell activeTab={activeTab} name={data.profileName} navigation={navigation} onHelp={() => setFeedback({ kind: "info", text: "Откройте задание, напишите ответ или прикрепите файл и нажмите «Отправить». Ссылки на занятия находятся в расписании. Если нужна помощь, напишите преподавателю в чате." })} onNavigate={selectTab} role="student">
    <Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    {activeTab === "Главная" && <div className="page-intro"><div><h2>Привет, {data.profileName.split(" ")[0]}</h2><p>{data.learning.profiles[0]?.level ? `Уровень: ${data.learning.profiles[0].level}` : "Ваш следующий шаг к уверенному английскому."}</p></div></div>}
    <div className={`dashboard-grid ${activeTab !== "Главная" ? "single-column" : ""}`}><div className="student-main">
      {activeTab === "Главная" && <><section className="welcome-card"><div><p className="section-label">Учимся в своём ритме</p><h2>Вперёд.<br /><em>Шаг за шагом.</em></h2><p>Занятия, материалы и поддержка преподавателя — всегда рядом.</p><button className="text-button" onClick={() => selectTab("Домашние задания")} type="button">К моим заданиям <Icon name="arrow" width="17" height="17" /></button></div><div className="welcome-count"><strong>{activeTasks}</strong><span>заданий в работе</span></div></section>
        <section className="panel"><PanelHeading eyebrow="Ближайшая встреча" title={nextLesson ? formatDate(nextLesson.startsAt) : "Время для самостоятельной работы"} action={<button className="text-button" onClick={() => selectTab("Расписание")} type="button">Расписание <Icon name="arrow" width="16" height="16" /></button>} />{nextLesson ? lessonCard(nextLesson) : <p className="muted-text">Новых занятий пока нет. Можно повторить материалы или выполнить задания.</p>}</section>{tasks()}</>}
      {activeTab === "Расписание" && schedule()}
      {activeTab === "Домашние задания" && tasks()}
      {activeTab === "Материалы" && <>{materials()}{data.learning.ready && <><ResourceLinksPanel learning={data.learning} studentId={data.studentId} /><VocabularyPanel learning={data.learning} studentId={data.studentId} /></>}</>}
      {activeTab === "Прогресс" && (data.learning.ready ? <ProgressPanel learning={data.learning} studentId={data.studentId} /> : <section className="panel"><p className="muted-text">Сведения о прогрессе скоро появятся.</p></section>)}
      {activeTab === "Оплата" && (data.learning.ready ? <PaymentPanel learning={data.learning} studentId={data.studentId} /> : <section className="panel"><p className="muted-text">Сведения об оплате скоро появятся.</p></section>)}
      {activeTab === "Чат" && chat()}
    </div>{activeTab === "Главная" && <aside className="content-side">{data.learning.ready && <PaymentPanel compact learning={data.learning} onOpen={() => selectTab("Оплата")} studentId={data.studentId} />}<LearningContact profile={data.learning.profiles[0]} teacherName={data.teacherName} />{materials()}<CityPhoto city="new-york" />{chat(true)}</aside>}</div>
  </DashboardShell>;
}
