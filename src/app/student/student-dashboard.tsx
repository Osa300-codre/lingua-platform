"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { cancelStudentLesson, sendStudentMessage, submitHomework } from "./actions";

export type StudentDashboardData = {
  profileName: string;
  teacherName: string;
  conversationId: string | null;
  lessons: Array<{ id: string; title: string; notes: string; zoomUrl: string | null; startsAt: string; endsAt: string; state: string }>;
  tasks: Array<{ id: string; title: string; instructions: string; dueAt: string | null; state: string | null; attachments: Array<{ id: string; name: string; mimeType: string; url: string | null }> }>;
  messages: Array<{ id: string; body: string; createdAt: string; incoming: boolean }>;
  materials: Array<{ id: string; name: string; mimeType: string; url: string | null }>;
};

type StudentTab = "Главная" | "Расписание" | "Домашние задания" | "Материалы" | "Чат";

function initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "Л"; }
function formatDate(value: string | null, withYear = false) { return value ? new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}) }).format(new Date(value)) : "Без срока"; }
function formatTime(value: string) { return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }
function isFuture(value: string) { return new Date(value).getTime() > Date.now(); }

export default function StudentDashboard({ data }: { data: StudentDashboardData }) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<StudentTab>("Главная");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(data.tasks[0]?.id ?? null);
  const [attachedFile, setAttachedFile] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState("");
  const [pendingAction, setPendingAction] = useState("");
  const nextLesson = useMemo(() => data.lessons.find((lesson) => lesson.state === "scheduled" && isFuture(lesson.startsAt)), [data.lessons]);
  const upcomingLessons = useMemo(() => data.lessons.filter((lesson) => lesson.state === "scheduled" && isFuture(lesson.startsAt)), [data.lessons]);
  const completedTasks = data.tasks.filter((task) => task.state === "reviewed").length;

  function selectTab(tab: StudentTab) { setActiveTab(tab); setMenuOpen(false); setFeedback(""); }
  async function signOut() { await fetch("/api/auth/sign-out", { method: "POST" }); router.replace("/"); }

  async function handleHomework(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(""); setPendingAction("homework");
    const result = await submitHomework(new FormData(event.currentTarget));
    setPendingAction("");
    if (result.error) { setFeedback(result.error); return; }
    setAttachedFile(""); setFeedback("Работа отправлена преподавателю."); router.refresh();
  }

  async function handleMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.conversationId || !message.trim()) return;
    setPendingAction("message");
    const formData = new FormData(); formData.set("conversationId", data.conversationId); formData.set("body", message);
    const result = await sendStudentMessage(formData);
    setPendingAction("");
    if (result.error) { setFeedback(result.error); return; }
    setMessage(""); router.refresh();
  }

  async function handleCancel(lessonId: string) {
    if (!confirm("Вы уверены, что хотите отменить занятие?")) return;
    setPendingAction(lessonId);
    const formData = new FormData(); formData.set("lessonId", lessonId);
    const result = await cancelStudentLesson(formData);
    setPendingAction(""); setFeedback(result.error ?? "Занятие отменено."); router.refresh();
  }

  const navigation: Array<{ name: StudentTab; icon: string; count?: number }> = [
    { name: "Главная", icon: "⌂" }, { name: "Расписание", icon: "□", count: upcomingLessons.length }, { name: "Домашние задания", icon: "✓", count: data.tasks.filter((task) => task.state !== "reviewed").length }, { name: "Материалы", icon: "▤", count: data.materials.length }, { name: "Чат", icon: "◌" },
  ];

  function messages() {
    return <section className="chat-mini panel student-chat full-panel"><div className="panel-heading"><div><p className="section-label">Связь с преподавателем</p><h3>Чат с {data.teacherName.split(" ")[0]}</h3></div><span className="online-label"><i /> на связи</span></div><div className="chat-messages chat-messages-large">{data.messages.length === 0 && <p className="empty-state">Начните диалог: задайте вопрос о занятии или домашней работе.</p>}{data.messages.map((item) => <div className={item.incoming ? "message message-in" : "message message-out"} key={item.id}><p>{item.body}</p><small>{formatTime(item.createdAt)}</small></div>)}</div>{data.conversationId ? <form className="message-form" onSubmit={handleMessage}><span aria-hidden="true" className="message-addon">✦</span><input aria-label="Новое сообщение" disabled={pendingAction === "message"} onChange={(event) => setMessage(event.target.value)} placeholder="Напишите преподавателю..." value={message} /><button aria-label="Отправить сообщение" className="send-button" disabled={pendingAction === "message" || !message.trim()} type="submit">↑</button></form> : <p className="chat-caption">Преподаватель добавит вас в список учеников, чтобы открыть чат.</p>}</section>;
  }

  function materials() {
    return <section className="panel materials-page"><div className="panel-heading"><div><p className="section-label">Библиотека</p><h3>Учебные материалы</h3></div><span className="status-badge large">{data.materials.length} файлов</span></div>{data.materials.length === 0 ? <div className="empty-illustration"><span>▤</span><h4>Здесь появятся материалы</h4><p>Преподаватель может прикрепить файлы для самостоятельной работы.</p></div> : <div className="material-grid">{data.materials.map((material) => material.url ? <a className="material-card" href={material.url} key={material.id} rel="noreferrer" target="_blank"><span className={material.mimeType.startsWith("video/") ? "file-type video" : "file-type pdf"}>{material.mimeType.startsWith("video/") ? "▶" : "ФАЙЛ"}</span><strong>{material.name}</strong><small>Открыть в новой вкладке ↗</small></a> : <div className="material-card muted-card" key={material.id}><span className="file-type pdf">ФАЙЛ</span><strong>{material.name}</strong><small>Файл временно недоступен</small></div>)}</div>}</section>;
  }

  function schedule() {
    return <section className="panel schedule-page"><div className="panel-heading"><div><p className="section-label">Календарь</p><h3>Расписание занятий</h3></div><span className="status-badge large">{upcomingLessons.length} впереди</span></div><div className="lesson-list schedule-list">{data.lessons.length === 0 && <div className="empty-illustration"><span>□</span><h4>Занятий пока нет</h4><p>Когда преподаватель назначит занятие, оно появится здесь.</p></div>}{data.lessons.map((lesson) => <article className={lesson.state === "cancelled" ? "lesson-row cancelled" : "lesson-row"} key={lesson.id}><time><strong>{new Date(lesson.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat("ru-RU", { month: "short", weekday: "short" }).format(new Date(lesson.startsAt))}</span></time><span className="lesson-time">{formatTime(lesson.startsAt)}<br /><small>{Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60_000)} мин</small></span><div className="lesson-student"><span className="avatar avatar-navy">{initials(data.teacherName)}</span><span><strong>{lesson.title}</strong><small>{lesson.notes || `Занятие с ${data.teacherName}`}</small></span></div><div className="lesson-actions">{lesson.state === "cancelled" ? <span className="status-badge muted">Отменено</span> : <>{lesson.zoomUrl && <a className="zoom-link" href={lesson.zoomUrl} rel="noreferrer" target="_blank">Войти в Zoom ↗</a>}{isFuture(lesson.startsAt) && <button className="subtle-button" disabled={pendingAction === lesson.id} onClick={() => handleCancel(lesson.id)} type="button">{pendingAction === lesson.id ? "Отменяем..." : "Отменить"}</button>}</>}</div></article>)}</div></section>;
  }

  function tasks() {
    return <section className="student-task-section tasks-page"><div className="panel-heading"><div><p className="section-label">Практика</p><h3>Домашние задания</h3></div><span className="status-badge large">{completedTasks} из {data.tasks.length} проверено</span></div><div className="student-task-list">{data.tasks.length === 0 && <div className="empty-illustration"><span>✓</span><h4>Можно выдохнуть</h4><p>Новых заданий пока нет.</p></div>}{data.tasks.map((task) => <article className={selectedTaskId === task.id ? "student-task selected" : "student-task"} key={task.id}><button aria-expanded={selectedTaskId === task.id} className="task-select" onClick={() => { setSelectedTaskId(task.id); setFeedback(""); }} type="button"><span className={task.state === "reviewed" ? "task-state complete" : "task-state"}>{task.state === "reviewed" ? "✓" : ""}</span><span><strong>{task.title}</strong><small>{task.state === "reviewed" ? "Проверено преподавателем" : task.state === "submitted" ? "Отправлено на проверку" : `Сдать до ${formatDate(task.dueAt)}`}</small></span><span>{selectedTaskId === task.id ? "−" : "+"}</span></button>{selectedTaskId === task.id && <div className="task-expanded"><p>{task.instructions || "Преподаватель не добавил описание к заданию."}</p>{task.attachments.length > 0 && <div className="task-attachments"><span>Материалы к заданию</span>{task.attachments.map((attachment) => attachment.url ? <a href={attachment.url} key={attachment.id} rel="noreferrer" target="_blank">{attachment.mimeType.startsWith("image/") ? "Фото" : "Файл"}: {attachment.name} ↗</a> : <span key={attachment.id}>{attachment.name} — временно недоступен</span>)}</div>}{task.state === "reviewed" ? <p className="submission-success">Работа уже проверена преподавателем.</p> : <form onSubmit={handleHomework}><input name="assignmentId" type="hidden" value={task.id} /><label className="file-drop"><input accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.mp3,.m4a" disabled={pendingAction === "homework"} name="attachment" onChange={(event) => setAttachedFile(event.target.files?.[0]?.name ?? "")} type="file" /><span className="file-drop-icon">↑</span><span>{attachedFile || "Прикрепите выполненное задание"}<small>{attachedFile ? "Файл готов к отправке" : "PDF, DOCX, изображение или аудио до 50 МБ"}</small></span></label><textarea aria-label="Текстовый ответ" disabled={pendingAction === "homework"} name="body" placeholder="Или напишите ответ здесь" rows={3} /><button className="primary-button small" disabled={pendingAction === "homework"} type="submit">{pendingAction === "homework" ? "Отправляем..." : <>Отправить преподавателю <span>→</span></>}</button></form>}</div>}</article>)}</div></section>;
  }

  return <main className="app-shell student-app"><aside className={menuOpen ? "sidebar sidebar-open" : "sidebar"}><Link className="brand" href="/"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></Link><div className="teacher-contact"><span className="avatar avatar-navy">{initials(data.teacherName)}</span><div><p>Ваш преподаватель</p><strong>{data.teacherName}</strong><span>Личный кабинет</span></div></div><nav className="app-nav" aria-label="Разделы ученика">{navigation.map((item) => <button aria-current={activeTab === item.name ? "page" : undefined} className={activeTab === item.name ? "nav-active" : ""} key={item.name} onClick={() => selectTab(item.name)} type="button"><span>{item.icon}</span>{item.name}{item.count ? <i className="nav-count">{item.count}</i> : null}</button>)}</nav><div className="sidebar-bottom"><button onClick={() => setFeedback("Если нужна помощь, напишите преподавателю в чате.")} type="button"><span>?</span> Помощь</button><button onClick={signOut} type="button"><span>⇥</span> Выйти</button></div></aside><section className="app-content"><header className="topbar"><button aria-expanded={menuOpen} className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} type="button" aria-label="Открыть меню">☰</button><div><p className="page-eyebrow">{activeTab}</p><h1>Привет, {data.profileName.split(" ")[0]} <span>✦</span></h1></div><button className="profile-trigger" onClick={() => selectTab("Главная")} type="button"><span className="avatar avatar-peach">{initials(data.profileName)}</span><span>{data.profileName}</span></button></header><div className="student-content"><section className="student-main">{activeTab === "Главная" && <><section className="welcome-card"><div><p className="section-label">Ваш кабинет</p><h2>Продолжаем<br /><em>двигаться вперёд.</em></h2><p>Все важные материалы и задачи собраны в одном месте.</p><button className="progress-button" onClick={() => selectTab("Домашние задания")} type="button">Посмотреть задания <span>→</span></button></div><div className="progress-sun"><span>{data.tasks.filter((task) => task.state !== "reviewed").length}</span><p>активных<br />заданий</p></div></section><section className="panel upcoming-panel"><div className="panel-heading"><div><p className="section-label">Ближайшее занятие</p><h3>{nextLesson ? `${formatDate(nextLesson.startsAt)} в ${formatTime(nextLesson.startsAt)}` : "Занятий пока нет"}</h3></div>{nextLesson && <span className="lesson-countdown">запланировано</span>}</div>{nextLesson ? <div className="upcoming-details"><span className="calendar-date"><strong>{new Date(nextLesson.startsAt).getDate()}</strong><small>{new Intl.DateTimeFormat("ru-RU", { month: "short", weekday: "short" }).format(new Date(nextLesson.startsAt))}</small></span><div><strong>{nextLesson.title}</strong><p>{nextLesson.notes || "Детали занятия появятся здесь."}</p><span className="teacher-chip"><span className="avatar avatar-navy">{initials(data.teacherName)}</span>{data.teacherName}</span></div><div className="upcoming-buttons">{nextLesson.zoomUrl && <a className="primary-button" href={nextLesson.zoomUrl} rel="noreferrer" target="_blank">Войти в Zoom <span>↗</span></a>}<button className="subtle-button" onClick={() => selectTab("Расписание")} type="button">Все занятия</button></div></div> : <div className="empty-compact"><p>А пока можно выполнить задания или повторить материалы.</p><button className="subtle-button" onClick={() => selectTab("Материалы")} type="button">Открыть материалы</button></div>}</section>{tasks()}</>}{activeTab === "Расписание" && schedule()}{activeTab === "Домашние задания" && tasks()}{activeTab === "Материалы" && materials()}{activeTab === "Чат" && messages()}{feedback && <p className="submission-success dashboard-feedback" role="status">{feedback}</p>}</section>{activeTab === "Главная" && <aside className="student-side">{materials()}{messages()}</aside>}</div></section></main>;
}
