"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { addStudentToRoster, cancelTeacherLesson, createAssignment, createLesson, createStudentInviteLink, reviewHomework, sendTeacherMessage, uploadStudyMaterial } from "./actions";

export type TeacherDashboardData = {
  profileName: string;
  students: Array<{ id: string; name: string }>;
  lessons: Array<{ id: string; studentId: string; title: string; startsAt: string; endsAt: string; state: string; zoomUrl: string | null }>;
  assignments: Array<{ id: string; studentId: string; title: string; dueAt: string | null; submissionId: string | null; submissionState: string | null }>;
  conversations: Array<{ id: string; studentId: string }>;
  messages: Array<{ id: string; conversationId: string; body: string; createdAt: string; incoming: boolean }>;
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

export default function TeacherDashboard({ data }: { data: TeacherDashboardData }) {
  const router = useRouter();
  const supabase = createClient();
  const [selectedStudentId, setSelectedStudentId] = useState(data.students[0]?.id ?? null);
  const [activeTab, setActiveTab] = useState("Обзор");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isTaskFormOpen, setIsTaskFormOpen] = useState(false);
  const [isLessonFormOpen, setIsLessonFormOpen] = useState(false);
  const [isMaterialFormOpen, setIsMaterialFormOpen] = useState(false);
  const [isStudentFormOpen, setIsStudentFormOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [feedback, setFeedback] = useState("");
  const selectedStudent = data.students.find((student) => student.id === selectedStudentId) ?? null;
  const selectedTasks = data.assignments.filter((task) => task.studentId === selectedStudentId);
  const selectedConversation = data.conversations.find((conversation) => conversation.studentId === selectedStudentId) ?? null;
  const selectedMessages = data.messages.filter((item) => item.conversationId === selectedConversation?.id);
  const completedTasks = useMemo(() => data.assignments.filter((task) => task.submissionState === "reviewed").length, [data.assignments]);
  const upcomingLessons = data.lessons.filter((lesson) => new Date(lesson.startsAt) >= new Date()).slice(0, 5);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/");
    router.refresh();
  }

  async function handleStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback("");
    setInviteLink("");
    const formData = new FormData(event.currentTarget);
    const isExistingAccount = formData.get("mode") === "existing";

    if (isExistingAccount) {
      const result = await addStudentToRoster(formData);
      if (result.error) {
        setFeedback(result.error);
        return;
      }
      setIsStudentFormOpen(false);
      setFeedback("Ученик добавлен в список.");
      router.refresh();
      return;
    }

    const result = await createStudentInviteLink(formData);
    if (result.error || !result.link) {
      setFeedback(result.error ?? "Не удалось создать ссылку.");
      return;
    }
    setInviteLink(result.link);
    setFeedback("Ссылка создана. Скопируйте её и отправьте ученику лично.");
    router.refresh();
  }

  async function handleAddTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent) return;
    const formData = new FormData(event.currentTarget);
    formData.set("studentId", selectedStudent.id);
    const result = await createAssignment(formData);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setIsTaskFormOpen(false);
    setFeedback("Задание создано.");
    router.refresh();
  }

  async function handleAddLesson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent) return;
    const formData = new FormData(event.currentTarget);
    formData.set("studentId", selectedStudent.id);
    const result = await createLesson(formData);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setIsLessonFormOpen(false);
    setFeedback("Занятие создано.");
    router.refresh();
  }

  async function handleUploadMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent) return;
    const formData = new FormData(event.currentTarget);
    formData.set("studentId", selectedStudent.id);
    const result = await uploadStudyMaterial(formData);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setIsMaterialFormOpen(false);
    setFeedback("Материал загружен.");
    router.refresh();
  }

  async function handleReview(submissionId: string) {
    const formData = new FormData();
    formData.set("submissionId", submissionId);
    const result = await reviewHomework(formData);
    setFeedback(result.error ?? "Работа отмечена как проверенная.");
    router.refresh();
  }

  async function handleMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedConversation || !message.trim()) return;
    const formData = new FormData();
    formData.set("conversationId", selectedConversation.id);
    formData.set("body", message);
    const result = await sendTeacherMessage(formData);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setMessage("");
    router.refresh();
  }

  async function handleCancel(lessonId: string) {
    if (!confirm("Отменить занятие?")) return;
    const formData = new FormData();
    formData.set("lessonId", lessonId);
    const result = await cancelTeacherLesson(formData);
    setFeedback(result.error ?? "Занятие отменено.");
    router.refresh();
  }

  return (
    <main className="app-shell">
      <aside className={isMenuOpen ? "sidebar sidebar-open" : "sidebar"}>
        <Link className="brand" href="/"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></Link>
        <div className="teacher-profile"><span className="avatar avatar-navy">{initials(data.profileName)}</span><div><strong>{data.profileName}</strong><span>Преподаватель</span></div><button aria-label="Открыть меню профиля" type="button">⌄</button></div>
        <nav className="app-nav" aria-label="Разделы преподавателя">
          {["Обзор", "Ученики", "Расписание", "Материалы", "Сообщения"].map((item) => <button className={activeTab === item ? "nav-active" : ""} key={item} onClick={() => { setActiveTab(item); setIsMenuOpen(false); }} type="button"><span>{item === "Обзор" ? "⌂" : item === "Ученики" ? "◉" : item === "Расписание" ? "□" : item === "Материалы" ? "▤" : "◌"}</span>{item}</button>)}
        </nav>
        <div className="sidebar-bottom"><button type="button"><span>?</span> Помощь</button><button onClick={signOut} type="button"><span>⇥</span> Выйти</button></div>
      </aside>

      <section className="app-content">
        <header className="topbar"><button className="mobile-menu" onClick={() => setIsMenuOpen(!isMenuOpen)} type="button" aria-label="Открыть меню">☰</button><div><p className="page-eyebrow">{activeTab}</p><h1>Добрый день, {data.profileName.split(" ")[0]} <span>✦</span></h1></div><div className="topbar-actions"><button aria-label="Уведомления" className="icon-button notification" type="button">♢</button><button className="add-student" onClick={() => setIsStudentFormOpen(!isStudentFormOpen)} type="button">+ Пригласить ученика</button></div></header>

        <div className="teacher-grid">
          <section className="content-main">
            <div className="overview-intro"><div><h2>Ваш день <em>сегодня</em></h2><p>Управляйте учениками, занятиями и заданиями в одном месте.</p></div><p className="today-date">Учеников<br /><strong>{data.students.length}</strong></p></div>
            {isStudentFormOpen && <form className="inline-form" onSubmit={handleStudent}><input aria-label="Почта ученика" name="email" placeholder="Почта ученика" required type="email" /><button className="primary-button small" name="mode" type="submit" value="link">Создать ссылку</button><button className="subtle-button" name="mode" type="submit" value="existing">Добавить существующий</button></form>}{inviteLink && <div className="invite-link"><p>Одноразовая ссылка для ученика:</p><textarea aria-label="Ссылка для приглашения" readOnly value={inviteLink} /><button className="subtle-button" onClick={() => navigator.clipboard.writeText(inviteLink)} type="button">Скопировать ссылку</button></div>}
            <section className="stat-grid"><article><span className="stat-icon mint">◉</span><div><strong>{data.students.length}</strong><p>Активных учеников</p></div></article><article><span className="stat-icon orange">□</span><div><strong>{upcomingLessons.length}</strong><p>Ближайших занятий</p></div></article><article><span className="stat-icon lilac">✓</span><div><strong>{completedTasks}</strong><p>Работ проверено</p></div></article></section>

            <section className="panel schedule-panel"><div className="panel-heading"><div><p className="section-label">Расписание</p><h3>Ближайшие занятия</h3></div>{selectedStudent && <button className="primary-button small" onClick={() => setIsLessonFormOpen(!isLessonFormOpen)} type="button">+ Занятие</button>}</div>{isLessonFormOpen && selectedStudent && <form className="inline-form" onSubmit={handleAddLesson}><input aria-label="Название занятия" name="title" placeholder="Название занятия" required /><input aria-label="Начало занятия" name="startsAt" required type="datetime-local" /><input aria-label="Конец занятия" name="endsAt" required type="datetime-local" /><input aria-label="Ссылка Zoom" name="zoomUrl" placeholder="https://zoom.us/..." type="url" /><button className="primary-button small" type="submit">Создать</button></form>}<div className="lesson-list">{upcomingLessons.length === 0 && <p className="empty-state">Ближайших занятий пока нет.</p>}{upcomingLessons.map((lesson) => { const student = data.students.find((item) => item.id === lesson.studentId); return <article className={lesson.state === "cancelled" ? "lesson-row cancelled" : "lesson-row"} key={lesson.id}><time><strong>{new Date(lesson.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat("ru-RU", { month: "short", weekday: "short" }).format(new Date(lesson.startsAt))}</span></time><span className="lesson-time">{formatTime(lesson.startsAt)}<br /><small>{Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60_000)} мин</small></span><div className="lesson-student"><span className="avatar avatar-peach">{initials(student?.name ?? "Ученик")}</span><span><strong>{student?.name ?? "Ученик"}</strong><small>{lesson.title}</small></span></div><div className="lesson-actions">{lesson.zoomUrl && <a className="zoom-link" href={lesson.zoomUrl} rel="noreferrer" target="_blank">Открыть Zoom ↗</a>}{lesson.state === "scheduled" && <button className="subtle-button" onClick={() => handleCancel(lesson.id)} type="button">Отменить</button>}</div></article>; })}</div></section>

            <section className="panel work-panel"><div className="panel-heading"><div><p className="section-label">{selectedStudent?.name ?? "Ученики"}</p><h3>Домашние задания</h3></div>{selectedStudent && <button className="primary-button small" onClick={() => setIsTaskFormOpen(!isTaskFormOpen)} type="button">+ Новое задание</button>}</div>{isTaskFormOpen && selectedStudent && <form className="inline-form" onSubmit={handleAddTask}><input aria-label="Название задания" name="title" placeholder="Название задания" required /><input aria-label="Описание задания" name="instructions" placeholder="Описание" /><input aria-label="Срок сдачи" name="dueAt" type="datetime-local" /><button className="primary-button small" type="submit">Добавить</button></form>}<div className="task-list">{!selectedStudent && <p className="empty-state">Добавьте ученика, чтобы создавать задания.</p>}{selectedStudent && selectedTasks.length === 0 && <p className="empty-state">Для этого ученика заданий пока нет.</p>}{selectedTasks.map((task) => <article className="task-row" key={task.id}><span className={task.submissionState === "reviewed" ? "task-state complete" : "task-state"}>{task.submissionState === "reviewed" ? "✓" : ""}</span><div><strong>{task.title}</strong><small>{task.dueAt ? `Сдать до ${formatDate(task.dueAt)}` : "Без срока"}</small></div><span className={task.submissionState === "reviewed" ? "status-badge done" : "status-badge"}>{task.submissionState === "reviewed" ? "Проверено" : task.submissionState === "submitted" ? "На проверке" : "В работе"}</span>{task.submissionState === "submitted" && task.submissionId && <button className="subtle-button" onClick={() => handleReview(task.submissionId!)} type="button">Проверить</button>}</article>)}</div></section><section className="panel work-panel"><div className="panel-heading"><div><p className="section-label">{selectedStudent?.name ?? "Ученики"}</p><h3>Учебные материалы</h3></div>{selectedStudent && <button className="primary-button small" onClick={() => setIsMaterialFormOpen(!isMaterialFormOpen)} type="button">+ Загрузить</button>}</div>{isMaterialFormOpen && selectedStudent && <form className="inline-form" onSubmit={handleUploadMaterial}><input accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.mp4" aria-label="Учебный материал" name="attachment" required type="file" /><button className="primary-button small" type="submit">Загрузить</button></form>}<p className="empty-state">Загруженные материалы появятся в кабинете выбранного ученика.</p></section>{feedback && <p className="submission-success" role="status">{feedback}</p>}
          </section>

          <aside className="student-sidebar"><section className="student-selector panel"><div className="panel-heading"><div><p className="section-label">Ученики</p><h3>Мои ученики</h3></div></div><div className="student-list">{data.students.length === 0 && <p className="empty-state">Добавьте первого ученика.</p>}{data.students.map((student) => <button className={selectedStudentId === student.id ? "student-row selected" : "student-row"} key={student.id} onClick={() => setSelectedStudentId(student.id)} type="button"><span className="avatar avatar-peach">{initials(student.name)}</span><span><strong>{student.name}</strong><small>Ученик</small></span></button>)}</div></section><section className="chat-mini panel"><div className="panel-heading"><div><p className="section-label">Личные сообщения</p><h3>{selectedStudent ? `Чат с ${selectedStudent.name.split(" ")[0]}` : "Выберите ученика"}</h3></div><span className="online-label"><i /> чат</span></div><div className="chat-messages">{selectedStudent && selectedMessages.length === 0 && <p className="empty-state">Начните диалог.</p>}{selectedMessages.map((item) => <div className={item.incoming ? "message message-in" : "message message-out"} key={item.id}><p>{item.body}</p><small>{formatTime(item.createdAt)}</small></div>)}</div>{selectedConversation && <form className="message-form" onSubmit={handleMessage}><button aria-label="Прикрепить файл" type="button">+</button><input aria-label="Новое сообщение" onChange={(event) => setMessage(event.target.value)} placeholder="Написать сообщение..." value={message} /><button aria-label="Отправить сообщение" className="send-button" type="submit">↑</button></form>}</section></aside>
        </div>
      </section>
    </main>
  );
}
