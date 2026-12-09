"use client";

import { useState, type FormEvent } from "react";
import DashboardShell from "@/components/dashboard-shell";
import Icon, { type IconName } from "@/components/icon";
import { Avatar, ChatPanel, EmptyState, FileLinks, Notice, PanelHeading, UploadField, type FileLink } from "@/components/ui";
import { withUploadedAttachment } from "@/lib/upload-attachment";
import { useDashboardActions, useLiveRefresh, useLocalTimeZone } from "@/lib/use-dashboard";
import { formatDate as dateInZone, formatTime as timeInZone, isFuture, MATERIAL_ACCEPT, validateAttachment } from "@/lib/presentation";
import { CityPhoto, LearningSetupNotice, PaymentPanel, ProgressPanel, ResourceLinksPanel, VocabularyPanel } from "@/components/learning-panels";
import { type LearningData, packageBalance } from "@/lib/learning";
import { setLessonCompletion } from "./learning-actions";
import { addStudentToRoster, cancelTeacherLesson, createAssignment, createLesson, createStudentInviteLink, removeStudentFromRoster, reviewHomework, sendTeacherMessage, uploadStudyMaterial } from "./actions";

export type TeacherDashboardData = {
  learning: LearningData;
  now: string; profileName: string;
  students: Array<{ id: string; name: string }>;
  lessons: Array<{ id: string; studentId: string; title: string; startsAt: string; endsAt: string; state: string; zoomUrl: string | null }>;
  assignments: Array<{ id: string; studentId: string; title: string; instructions: string; dueAt: string | null; submissionId: string | null; submissionState: string | null; submissionBody: string | null; attachments: FileLink[]; submissionFiles: FileLink[] }>;
  materials: Array<FileLink & { studentId: string }>;
  conversations: Array<{ id: string; studentId: string }>;
  messages: Array<{ id: string; conversationId: string; body: string; createdAt: string; incoming: boolean }>;
};
type TeacherTab = "Обзор" | "Ученики" | "Расписание" | "Материалы" | "Прогресс" | "Оплата" | "Сообщения";

export default function TeacherDashboard({ data }: { data: TeacherDashboardData }) {
  const timeZone = useLocalTimeZone();
  const formatDate = (value: string | null) => dateInZone(value, timeZone);
  const formatTime = (value: string) => timeInZone(value, timeZone);
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const [activeTab, setActiveTab] = useState<TeacherTab>("Обзор");
  const [preferredStudentId, setSelectedStudentId] = useState<string | null>(data.students[0]?.id ?? null);
  const [search, setSearch] = useState("");
  const [isStudentFormOpen, setIsStudentFormOpen] = useState(false);
  const [isTaskFormOpen, setIsTaskFormOpen] = useState(false);
  const [isLessonFormOpen, setIsLessonFormOpen] = useState(false);
  const [isMaterialFormOpen, setIsMaterialFormOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [message, setMessage] = useState("");
  const busy = Boolean(pendingAction);
  const selectedStudent = data.students.find(student => student.id === preferredStudentId) ?? data.students[0] ?? null;
  const selectedConversation = data.conversations.find(item => item.studentId === selectedStudent?.id);
  const waitingTasks = data.assignments.filter(task => task.submissionState === "submitted").length;
  const upcomingLessons = data.lessons.filter(lesson => lesson.state === "scheduled" && isFuture(lesson.endsAt, data.now));
  const refresh = useLiveRefresh(activeTab === "Сообщения" || activeTab === "Обзор", busy);

  function selectTab(tab: string) { setActiveTab(tab as TeacherTab); setFeedback(null); if (tab === "Сообщения" || tab === "Обзор") refresh(); }
  function selectStudent(id: string) {
    setSelectedStudentId(id); setMessage(""); setFeedback(null);
    setIsTaskFormOpen(false); setIsLessonFormOpen(false); setIsMaterialFormOpen(false);
  }
  function attachmentValid(form: FormData) {
    const value = form.get("attachment");
    const issue = validateAttachment(value instanceof File && value.size ? value : null);
    if (issue) setFeedback({ kind: "error", text: issue });
    return !issue;
  }
  async function handleStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setInviteLink("");
    const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    if (form.get("mode") === "existing") {
      if (await runAction("student", () => addStudentToRoster(form), "Ученик добавлен в список.")) setIsStudentFormOpen(false);
    } else {
      const result = await runAction("student", () => createStudentInviteLink(form), "Ссылка готова. Отправьте её ученику лично.");
      if (result?.link) setInviteLink(result.link);
    }
  }
  async function handleTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedStudent) return;
    const form = new FormData(event.currentTarget); form.set("studentId", selectedStudent.id);
    if (!attachmentValid(form)) return;
    if (form.get("dueAt")) form.set("dueAt", new Date(String(form.get("dueAt"))).toISOString());
    if (await runAction("task", () => withUploadedAttachment(form, selectedStudent.id, "study-materials", createAssignment), "Задание создано и доступно ученику.")) setIsTaskFormOpen(false);
  }
  async function handleLesson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedStudent) return;
    const form = new FormData(event.currentTarget); form.set("studentId", selectedStudent.id);
    for (const field of ["startsAt", "endsAt"]) {
      const localDate = new Date(String(form.get(field)));
      if (Number.isNaN(localDate.getTime())) { setFeedback({ kind: "error", text: "Укажите дату и время занятия." }); return; }
      form.set(field, localDate.toISOString());
    }
    if (await runAction("lesson", () => createLesson(form), "Занятие добавлено в расписание.")) setIsLessonFormOpen(false);
  }
  async function handleMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedStudent) return;
    const form = new FormData(event.currentTarget); form.set("studentId", selectedStudent.id);
    if (!attachmentValid(form)) return;
    if (await runAction("material", () => withUploadedAttachment(form, selectedStudent.id, "study-materials", uploadStudyMaterial), "Материал загружен и доступен ученику.")) setIsMaterialFormOpen(false);
  }
  async function handleMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedConversation || !message.trim()) return;
    const form = new FormData(); form.set("conversationId", selectedConversation.id); form.set("body", message);
    if (await runAction("message", () => sendTeacherMessage(form))) setMessage("");
  }
  async function removeStudent(student: TeacherDashboardData["students"][number]) {
    if (busy || !confirm(`Удалить ученика «${student.name}» из списка? Аккаунт, задания и переписка сохранятся. Вернуть ученика можно через «Добавить существующий», указав его почту.`)) return;
    const form = new FormData(); form.set("studentId", student.id);
    if (await runAction(`remove-${student.id}`, () => removeStudentFromRoster(form), `Ученик «${student.name}» удалён из списка. Учебные данные сохранены.`)) {
      if (student.id === selectedStudent?.id) selectStudent(data.students.find(item => item.id !== student.id)?.id ?? "");
      setInviteLink("");
      setFeedback({ kind: "success", text: `Ученик «${student.name}» удалён из списка. Учебные данные сохранены.` });
    }
  }
  async function cancelLesson(id: string) {
    if (!confirm("Отменить занятие? Ученик увидит изменение в расписании.")) return;
    const form = new FormData(); form.set("lessonId", id);
    await runAction(id, () => cancelTeacherLesson(form), "Занятие отменено.");
  }
  async function confirmLesson(id: string, completed: boolean) {
    if (!confirm(completed ? "Подтвердить, что урок проведён? Из оплаченного пакета спишется 1 урок." : "Отменить отметку о проведении? Списанный урок вернётся в пакет.")) return;
    const form = new FormData(); form.set("lessonId", id); form.set("completed", String(completed));
    await runAction(id, () => setLessonCompletion(form), completed ? "Урок подтверждён. Остаток занятий уменьшен на 1." : "Отметка отменена. Урок возвращён в пакет.");
  }
  async function review(id: string) {
    const form = new FormData(); form.set("submissionId", id);
    await runAction(id, () => reviewHomework(form), "Работа отмечена как проверенная.");
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(inviteLink); setFeedback({ kind: "success", text: "Ссылка скопирована." }); }
    catch { setFeedback({ kind: "info", text: "Не удалось скопировать автоматически. Выделите ссылку и скопируйте её вручную." }); }
  }

  function studentPicker() {
    const visibleStudents = data.students.filter(student => student.name.toLocaleLowerCase("ru").includes(search.trim().toLocaleLowerCase("ru")));
    return <section className="panel student-selector"><PanelHeading eyebrow="Ученики" title="Мои ученики" action={<span className="status-badge neutral">{data.students.length}</span>} />
      {data.students.length > 0 && <div className="roster-tools"><label className="search-field"><Icon name="search" /><input aria-label="Найти ученика" onChange={event => setSearch(event.target.value)} placeholder="Поиск по имени" type="search" value={search} /></label></div>}
      <div className="student-list">{visibleStudents.map(student => <div className="student-list-item" key={student.id}><button aria-pressed={selectedStudent?.id === student.id} className={`student-row ${selectedStudent?.id === student.id ? "selected" : ""}`} disabled={busy} onClick={() => selectStudent(student.id)} type="button"><Avatar name={student.name} small /><span><strong>{student.name}</strong><small>{data.assignments.some(task => task.studentId === student.id && task.submissionState === "submitted") ? "Есть работа на проверку" : data.learning.ready ? `Осталось уроков: ${packageBalance(data.learning.packages.filter(item => item.student_id === student.id)).remaining}` : "Личный кабинет"}</small></span></button><button aria-label={`Удалить ученика ${student.name} из списка`} className="remove-student-button" disabled={busy} onClick={() => removeStudent(student)} title="Удалить из списка" type="button"><Icon name="trash" width="17" height="17" /></button></div>)}</div>
      {data.students.length === 0 ? <EmptyState icon="users" title="Ваш первый ученик" action={<button className="subtle-button small" onClick={() => setIsStudentFormOpen(true)} type="button">Пригласить ученика</button>}>Создайте приглашение или добавьте существующий аккаунт.</EmptyState> : visibleStudents.length === 0 && <p className="muted-text">Никого не нашли. Попробуйте другое имя.</p>}
    </section>;
  }

  function assignmentPanel() {
    const tasks = data.assignments.filter(task => task.studentId === selectedStudent?.id);
    return <section className="panel"><PanelHeading eyebrow={selectedStudent?.name ?? "Практика"} title="Домашние задания" action={selectedStudent && <button aria-expanded={isTaskFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsTaskFormOpen(!isTaskFormOpen)} type="button"><Icon name={isTaskFormOpen ? "close" : "plus"} width="16" height="16" />Новое задание</button>} />
      {isTaskFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleTask}><fieldset disabled={busy}><label className="form-full">Название задания<input maxLength={180} minLength={2} name="title" placeholder="Например, Present Perfect — практика" required /></label><label className="form-full">Что нужно сделать<textarea maxLength={10_000} name="instructions" placeholder="Описание задания и рекомендации" rows={3} /></label><label>Срок сдачи <small>Необязательно</small><input name="dueAt" type="datetime-local" /></label><div><UploadField accept={MATERIAL_ACCEPT} label="Материалы к заданию" /></div><p className="form-note">Время указывается в часовом поясе вашего устройства.</p><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "task" ? "Создаём…" : "Создать задание"}</button><button className="text-button" onClick={() => setIsTaskFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {!selectedStudent ? <EmptyState icon="users" title="Выберите ученика">Добавьте ученика, чтобы создавать для него задания.</EmptyState> : tasks.length === 0 ? <EmptyState icon="check" title="Пока без заданий">Подготовьте первое задание для этого ученика.</EmptyState> : <div className="task-list">{tasks.map(task => <article className="task-card" key={task.id}><div className="task-summary"><span className={`task-state ${task.submissionState === "reviewed" ? "complete" : ""}`}><Icon name={task.submissionState === "reviewed" ? "check" : "book"} width="13" height="13" /></span><div><strong>{task.title}</strong><small>{task.dueAt ? `Сдать до ${formatDate(task.dueAt)}` : "Без срока"}</small></div><span className={`status-badge ${task.submissionState === "reviewed" ? "done" : task.submissionState === "submitted" ? "review" : ""}`}>{task.submissionState === "reviewed" ? "Проверено" : task.submissionState === "submitted" ? "На проверке" : "В работе"}</span></div><div className="task-details">{task.instructions && <p className="task-description">{task.instructions}</p>}{task.attachments.length > 0 && <FileLinks files={task.attachments} />}{task.submissionId && <div className="submission-preview"><h4>Ответ ученика</h4><p>{task.submissionBody || "Ответ прикреплён файлом."}</p>{task.submissionFiles.length > 0 && <FileLinks files={task.submissionFiles} />}</div>}{task.submissionState === "submitted" && task.submissionId && <button className="subtle-button small" disabled={busy} onClick={() => review(task.submissionId!)} type="button"><Icon name="check" width="16" height="16" />{pendingAction === task.submissionId ? "Сохраняем…" : "Отметить проверенным"}</button>}</div></article>)}</div>}
    </section>;
  }

  function schedulePanel(showAll = false) {
    const awaiting = data.lessons.filter(lesson => lesson.state === "scheduled" && !isFuture(lesson.endsAt, data.now));
    const lessons = showAll ? data.lessons.filter(lesson => lesson.studentId === selectedStudent?.id) : [...awaiting, ...upcomingLessons].slice(0, 4);
    return <section className="panel"><PanelHeading eyebrow="Расписание" title={showAll ? "Занятия ученика" : awaiting.length ? "Занятия и подтверждения" : "Ближайшие занятия"} action={selectedStudent && <button aria-expanded={isLessonFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsLessonFormOpen(!isLessonFormOpen)} type="button"><Icon name={isLessonFormOpen ? "close" : "plus"} width="16" height="16" />Занятие</button>} />
      {isLessonFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleLesson}><fieldset disabled={busy}><p className="form-note">Занятие для {selectedStudent.name}. Время — по вашему устройству.</p><label className="form-full">Тема занятия<input maxLength={180} minLength={2} name="title" placeholder="Например, разговорная практика" required /></label><label>Начало<input name="startsAt" required type="datetime-local" /></label><label>Окончание<input name="endsAt" required type="datetime-local" /></label><label className="form-full">Ссылка Zoom или Meet <small>Необязательно, только https://</small><input maxLength={2000} name="zoomUrl" pattern="https://.*" placeholder="https://zoom.us/j/…" type="url" /></label><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "lesson" ? "Создаём…" : "Назначить занятие"}</button><button className="text-button" onClick={() => setIsLessonFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {lessons.length === 0 ? <EmptyState icon="calendar" title="Расписание свободно">Выберите ученика и назначьте встречу.</EmptyState> : <div className="lesson-list">{lessons.map(lesson => <article className={`lesson-row ${lesson.state === "cancelled" ? "cancelled" : ""}`} key={lesson.id}><time className="lesson-date" dateTime={lesson.startsAt}><strong>{formatDate(lesson.startsAt).split(" ")[0]}</strong><span>{formatDate(lesson.startsAt).split(" ")[1]}</span></time><div className="lesson-info"><strong>{data.students.find(student => student.id === lesson.studentId)?.name ?? "Ученик"}</strong><p>{lesson.title}</p><span className="lesson-time">{formatTime(lesson.startsAt)}–{formatTime(lesson.endsAt)} · {Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60_000)} мин</span></div><div className="lesson-actions">{lesson.state === "cancelled" ? <span className="status-badge muted">Отменено</span> : lesson.state === "completed" ? <><span className="status-badge done">✓ Проведён</span>{data.learning.ready && <button className="text-button" disabled={busy} onClick={() => confirmLesson(lesson.id, false)} type="button">Отменить отметку</button>}</> : <>{!isFuture(lesson.endsAt, data.now) && <span className="status-badge">Ожидает подтверждения</span>}{lesson.zoomUrl && isFuture(lesson.endsAt, data.now) && <a className="subtle-button small" href={lesson.zoomUrl} rel="noreferrer" target="_blank"><Icon name="external" width="14" height="14" />На занятие</a>}{!isFuture(lesson.startsAt, data.now) && data.learning.ready && <button className="primary-button small" disabled={busy} onClick={() => confirmLesson(lesson.id, true)} type="button">{pendingAction === lesson.id ? "Сохраняем…" : "Урок проведён"}</button>}{isFuture(lesson.startsAt, data.now) && <button className="text-button" disabled={busy} onClick={() => cancelLesson(lesson.id)} type="button">{pendingAction === lesson.id ? "Отменяем…" : "Отменить"}</button>}</>}</div></article>)}</div>}
      <p className="lesson-cancel-hint">Время занятий отображается в часовом поясе устройства.</p>
    </section>;
  }

  function materialsPanel() {
    const files = data.materials.filter(file => file.studentId === selectedStudent?.id);
    return <section className="panel"><PanelHeading eyebrow={selectedStudent?.name ?? "Библиотека"} title="Учебные материалы" action={selectedStudent && <button aria-expanded={isMaterialFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsMaterialFormOpen(!isMaterialFormOpen)} type="button"><Icon name="upload" width="16" height="16" />Загрузить</button>} />
      {isMaterialFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleMaterial}><fieldset disabled={busy}><div className="form-full"><UploadField accept={MATERIAL_ACCEPT} label="Выбрать учебный материал" required /></div><p className="form-note">PDF, DOCX, изображения или видео. Файл увидит только этот ученик.</p><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "material" ? "Загружаем…" : "Загрузить материал"}</button><button className="text-button" onClick={() => setIsMaterialFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {files.length > 0 ? <FileLinks files={files} /> : <EmptyState icon="file" title={selectedStudent ? "Всё нужное для занятий" : "Выберите ученика"}>Загруженные материалы будут доступны ученику в его кабинете.</EmptyState>}
    </section>;
  }

  function chatPanel(compact = false) {
    return <ChatPanel available={Boolean(selectedConversation)} compact={compact} disabled={busy} messages={data.messages.filter(item => item.conversationId === selectedConversation?.id)} onChange={setMessage} onSubmit={handleMessage} title={selectedStudent ? `Чат · ${compact ? selectedStudent.name.split(" ")[0] : selectedStudent.name}` : "Сообщения"} value={message} />;
  }

  const navigation: Array<{ name: TeacherTab; icon: IconName; count?: number }> = [
    { name: "Обзор", icon: "home" }, { name: "Ученики", icon: "users", count: data.students.length },
    { name: "Расписание", icon: "calendar", count: upcomingLessons.length }, { name: "Материалы", icon: "book" }, { name: "Прогресс", icon: "check" }, { name: "Оплата", icon: "file" }, { name: "Сообщения", icon: "chat" },
  ];
  return <DashboardShell activeTab={activeTab} name={data.profileName} navigation={navigation} onHelp={() => setFeedback({ kind: "info", text: "Выберите ученика, затем создайте задание, назначьте занятие или загрузите материалы. Для приглашения используйте кнопку вверху. Удаление из списка не стирает учебные данные." })} onNavigate={selectTab} role="teacher" action={<button aria-expanded={isStudentFormOpen} aria-label="Пригласить ученика" className="primary-button add-student" disabled={busy} onClick={() => { setIsStudentFormOpen(!isStudentFormOpen); setFeedback(null); }} type="button"><Icon name={isStudentFormOpen ? "close" : "plus"} /><span className="button-label">Пригласить ученика</span></button>}>
    <Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    {!data.learning.ready && <LearningSetupNotice />}
    {isStudentFormOpen && <section className="panel invite-panel"><PanelHeading eyebrow="Ваш класс" title="Пригласить ученика" action={<button aria-label="Закрыть приглашение" className="icon-button" onClick={() => setIsStudentFormOpen(false)} type="button"><Icon name="close" /></button>} /><form className="inline-form" onSubmit={handleStudent}><fieldset disabled={busy}><label className="form-full">Электронная почта ученика<input autoComplete="email" autoFocus maxLength={320} name="email" placeholder="student@example.com" required type="email" /></label><p className="form-note">Новому ученику создайте личную ссылку. Для зарегистрированного ученика она восстановит доступ. «Добавить существующий» добавляет в список без новой ссылки.</p><div className="button-row"><button className="primary-button" disabled={busy} name="mode" type="submit" value="link">{pendingAction === "student" ? "Подождите…" : "Создать ссылку"}</button><button className="subtle-button" disabled={busy} name="mode" type="submit" value="existing">Добавить существующий</button></div></fieldset></form>{inviteLink && <div className="invite-link"><p>Одноразовая ссылка готова. Отправьте её только этому ученику.</p><textarea aria-label="Ссылка для приглашения" onFocus={event => event.currentTarget.select()} readOnly value={inviteLink} /><button className="subtle-button small" onClick={copyLink} type="button"><Icon name="copy" width="16" height="16" />Скопировать ссылку</button></div>}</section>}
    {activeTab === "Обзор" && <div className="page-intro"><div><h2>Добрый день, {data.profileName.split(" ")[0]}</h2><p>Всё для ваших занятий — в одном месте.</p></div></div>}
    <div className="dashboard-grid">
      <div className="content-main">
        {activeTab === "Обзор" && <><section className="welcome-card"><div><p className="section-label">Маленькие шаги, большой результат</p><h2>Время учить.<br /><em>И вдохновлять.</em></h2><p>Планируйте занятия и помогайте каждому ученику двигаться вперёд.</p></div></section><section aria-label="Краткая сводка" className="stat-grid">{[{ label: "Активных учеников", value: data.students.length, icon: "users" }, { label: "Ближайших занятий", value: upcomingLessons.length, icon: "calendar" }, { label: "Работ на проверке", value: waitingTasks, icon: "check" }].map(item => <article className="stat-card" key={item.label}><span className="stat-icon"><Icon name={item.icon as IconName} /></span><div><strong>{item.value}</strong><p>{item.label}</p></div></article>)}</section>{schedulePanel()}{assignmentPanel()}</>}
        {activeTab !== "Обзор" && selectedStudent && <div className="selected-student"><div><Avatar name={selectedStudent.name} small /><span><small>Выбранный ученик</small><strong>{selectedStudent.name}</strong><small>{data.learning.profiles.find(item => item.student_id === selectedStudent.id)?.level || "Уровень пока не указан"}</small></span></div>{activeTab !== "Ученики" && <label className="student-switcher"><span className="sr-only">Выбрать ученика</span><select disabled={busy} onChange={event => selectStudent(event.target.value)} value={selectedStudent.id}>{data.students.map(student => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label>}</div>}
        {activeTab === "Ученики" && <>{studentPicker()}{assignmentPanel()}</>}
        {activeTab === "Расписание" && schedulePanel(true)}
        {activeTab === "Материалы" && <>{materialsPanel()}{selectedStudent && data.learning.ready && <><ResourceLinksPanel editable key={`links-${selectedStudent.id}`} learning={data.learning} studentId={selectedStudent.id} /><VocabularyPanel editable key={`words-${selectedStudent.id}`} learning={data.learning} studentId={selectedStudent.id} /></>}</>}
        {activeTab === "Оплата" && selectedStudent && data.learning.ready && <PaymentPanel editable key={selectedStudent.id} learning={data.learning} studentId={selectedStudent.id} />}
        {activeTab === "Прогресс" && selectedStudent && data.learning.ready && <ProgressPanel editable key={selectedStudent.id} learning={data.learning} studentId={selectedStudent.id} />}
        {(activeTab === "Оплата" || activeTab === "Прогресс") && !selectedStudent && <section className="panel"><EmptyState icon="users" title="Выберите ученика">Добавьте ученика, чтобы вести учёт оплаты и прогресса.</EmptyState></section>}
        {activeTab === "Сообщения" && chatPanel()}
      </div>
      <aside className="content-side">{activeTab !== "Ученики" && studentPicker()}{(activeTab === "Обзор" || activeTab === "Ученики" || activeTab === "Расписание") && selectedStudent && data.learning.ready && <PaymentPanel compact key={selectedStudent.id} learning={data.learning} onOpen={() => selectTab("Оплата")} studentId={selectedStudent.id} />}{activeTab === "Обзор" ? chatPanel(true) : activeTab === "Ученики" ? materialsPanel() : <section className="panel"><PanelHeading eyebrow="Ваш кабинет" title="Всё под рукой" /><p className="muted-text">Выберите ученика в списке. Задания, файлы и сообщения всегда относятся к выбранному ученику.</p></section>}{activeTab !== "Сообщения" && <CityPhoto />}</aside>
    </div>
  </DashboardShell>;
}
