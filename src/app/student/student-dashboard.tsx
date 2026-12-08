"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { cancelStudentLesson, sendStudentMessage, submitHomework } from "./actions";

export type StudentDashboardData = {
  profileName: string;
  teacherName: string;
  conversationId: string | null;
  lessons: Array<{ id: string; title: string; notes: string; zoomUrl: string | null; startsAt: string; endsAt: string; state: string }>;
  tasks: Array<{ id: string; title: string; instructions: string; dueAt: string | null; state: string | null }>;
  messages: Array<{ id: string; body: string; createdAt: string; incoming: boolean }>;
  materials: Array<{ id: string; name: string; mimeType: string; url: string | null }>;
};

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "Л";
}

function formatDate(value: string | null) {
  if (!value) return "Без срока";
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(new Date(value));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function StudentDashboard({ data }: { data: StudentDashboardData }) {
  const router = useRouter();
  const supabase = createClient();
  const [activeTab, setActiveTab] = useState("Главная");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(data.tasks[0]?.id ?? null);
  const [attachedFile, setAttachedFile] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState("");
  const nextLesson = data.lessons.find((lesson) => lesson.state === "scheduled" && new Date(lesson.startsAt) > new Date());

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/");
    router.refresh();
  }

  async function handleHomework(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback("");
    const result = await submitHomework(new FormData(event.currentTarget));
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setAttachedFile("");
    setFeedback("Работа отправлена преподавателю.");
    router.refresh();
  }

  async function handleMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.conversationId || !message.trim()) return;
    const formData = new FormData();
    formData.set("conversationId", data.conversationId);
    formData.set("body", message);
    const result = await sendStudentMessage(formData);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setMessage("");
    router.refresh();
  }

  async function handleCancel(lessonId: string) {
    if (!confirm("Вы уверены, что хотите отменить занятие?")) return;
    const formData = new FormData();
    formData.set("lessonId", lessonId);
    const result = await cancelStudentLesson(formData);
    setFeedback(result.error ?? "Занятие отменено.");
    router.refresh();
  }

  return (
    <main className="app-shell student-app">
      <aside className={menuOpen ? "sidebar sidebar-open" : "sidebar"}>
        <Link className="brand" href="/"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></Link>
        <div className="teacher-contact"><span className="avatar avatar-navy">{initials(data.teacherName)}</span><div><p>Ваш преподаватель</p><strong>{data.teacherName}</strong><span>Личный кабинет</span></div></div>
        <nav className="app-nav" aria-label="Разделы ученика">
          {["Главная", "Расписание", "Домашние задания", "Материалы", "Чат"].map((item) => <button className={activeTab === item ? "nav-active" : ""} key={item} onClick={() => { setActiveTab(item); setMenuOpen(false); }} type="button"><span>{item === "Главная" ? "⌂" : item === "Расписание" ? "□" : item === "Домашние задания" ? "✓" : item === "Материалы" ? "▤" : "◌"}</span>{item}{item === "Домашние задания" && data.tasks.length > 0 && <i className="nav-count">{data.tasks.length}</i>}</button>)}
        </nav>
        <div className="sidebar-bottom"><button type="button"><span>?</span> Помощь</button><button onClick={signOut} type="button"><span>⇥</span> Выйти</button></div>
      </aside>

      <section className="app-content">
        <header className="topbar"><button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} type="button" aria-label="Открыть меню">☰</button><div><p className="page-eyebrow">{activeTab}</p><h1>Привет, {data.profileName.split(" ")[0]} <span>✦</span></h1></div><button className="profile-trigger" type="button"><span className="avatar avatar-peach">{initials(data.profileName)}</span><span>{data.profileName}</span>⌄</button></header>

        <div className="student-content">
          <section className="student-main">
            <section className="welcome-card"><div><p className="section-label">Ваш кабинет</p><h2>Продолжаем<br /><em>двигаться вперёд.</em></h2><p>Здесь собраны занятия, задания, материалы и сообщения с преподавателем.</p></div><div className="progress-sun"><span>{data.tasks.length}<small></small></span><p>активных<br />заданий</p></div></section>

            <section className="panel upcoming-panel"><div className="panel-heading"><div><p className="section-label">Ближайшее занятие</p><h3>{nextLesson ? `${formatDate(nextLesson.startsAt)} в ${formatTime(nextLesson.startsAt)}` : "Занятий пока нет"}</h3></div>{nextLesson && <span className="lesson-countdown">запланировано</span>}</div>{nextLesson && <div className="upcoming-details"><span className="calendar-date"><strong>{new Date(nextLesson.startsAt).getDate()}</strong><small>{new Intl.DateTimeFormat("ru-RU", { month: "short", weekday: "short" }).format(new Date(nextLesson.startsAt))}</small></span><div><strong>{nextLesson.title}</strong><p>{nextLesson.notes || "Детали занятия появятся здесь."}</p><span className="teacher-chip"><span className="avatar avatar-navy">{initials(data.teacherName)}</span> {data.teacherName}</span></div><div className="upcoming-buttons">{nextLesson.zoomUrl && <a className="primary-button" href={nextLesson.zoomUrl} rel="noreferrer" target="_blank">Войти в Zoom <span>↗</span></a>}<button className="subtle-button" onClick={() => handleCancel(nextLesson.id)} type="button">Отменить занятие</button></div></div>}</section>

            <section className="student-task-section"><div className="panel-heading"><div><p className="section-label">Домашние задания</p><h3>Ваши задания</h3></div></div><div className="student-task-list">{data.tasks.length === 0 && <p className="empty-state">Новых заданий пока нет.</p>}{data.tasks.map((task) => <article className={selectedTaskId === task.id ? "student-task selected" : "student-task"} key={task.id}><button className="task-select" onClick={() => { setSelectedTaskId(task.id); setFeedback(""); }} type="button"><span className={task.state === "reviewed" ? "task-state complete" : "task-state"}>{task.state === "reviewed" ? "✓" : ""}</span><span><strong>{task.title}</strong><small>{task.state === "reviewed" ? "Проверено" : `Сдать до ${formatDate(task.dueAt)}`}</small></span><span>→</span></button>{selectedTaskId === task.id && <div className="task-expanded"><p>{task.instructions || "Преподаватель не добавил описание к заданию."}</p>{task.state === "reviewed" ? <p className="submission-success">Работа уже проверена преподавателем.</p> : <form onSubmit={handleHomework}><input name="assignmentId" type="hidden" value={task.id} /><label className="file-drop"><input accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.mp3,.m4a" name="attachment" onChange={(event) => setAttachedFile(event.target.files?.[0]?.name ?? "")} type="file" /><span className="file-drop-icon">↑</span><span>{attachedFile || "Прикрепите выполненное задание"}<small>{attachedFile ? "Файл готов к отправке" : "PDF, DOCX, изображение или аудио до 50 МБ"}</small></span></label><textarea aria-label="Текстовый ответ" name="body" placeholder="Или напишите ответ здесь" rows={3} /><button className="primary-button small" type="submit">Отправить преподавателю <span>→</span></button></form>}</div>}</article>)}</div>{feedback && <p className="submission-success" role="status">{feedback}</p>}</section>
          </section>

          <aside className="student-side">
            <section className="panel materials-card"><div className="panel-heading"><div><p className="section-label">Материалы</p><h3>Для занятия</h3></div></div>{data.materials.length === 0 && <p className="empty-state">Материалов пока нет.</p>}{data.materials.map((material) => material.url ? <a className="material-link" href={material.url} key={material.id} rel="noreferrer" target="_blank"><span className="file-type pdf">{material.mimeType.startsWith("video/") ? "▶" : "ФАЙЛ"}</span><span><strong>{material.name}</strong><small>Открыть материал</small></span><b>↗</b></a> : <div className="material-link" key={material.id}><span className="file-type pdf">ФАЙЛ</span><span><strong>{material.name}</strong><small>Файл временно недоступен</small></span></div>)}</section>
            <section className="chat-mini panel student-chat"><div className="panel-heading"><div><p className="section-label">Связь с преподавателем</p><h3>Чат с {data.teacherName.split(" ")[0]}</h3></div><span className="online-label"><i /> чат</span></div><div className="chat-messages">{data.messages.length === 0 && <p className="empty-state">Начните диалог с преподавателем.</p>}{data.messages.map((item) => <div className={item.incoming ? "message message-in" : "message message-out"} key={item.id}><p>{item.body}</p><small>{formatTime(item.createdAt)}</small></div>)}</div>{data.conversationId ? <form className="message-form" onSubmit={handleMessage}><button aria-label="Прикрепить файл" type="button">+</button><input aria-label="Новое сообщение" onChange={(event) => setMessage(event.target.value)} placeholder="Сообщение преподавателю..." value={message} /><button aria-label="Отправить сообщение" className="send-button" type="submit">↑</button></form> : <p className="chat-caption">Преподаватель добавит вас в список учеников, чтобы открыть чат.</p>}</section>
          </aside>
        </div>
      </section>
    </main>
  );
}
