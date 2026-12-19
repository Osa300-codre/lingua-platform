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
import { deleteAssignment, deleteStudyFile, updateAssignment, updateStudyFile } from "./content-actions";
import { AttentionPanel, FileBrowser, QuickActions, SectionIntro, TaskToolbar, WorkspaceHero, matchesTask, type AttentionItem, type TaskFilter } from "@/components/workspace-experience";
import { deleteTeacherLesson, markLessonNotConducted, setLessonCompletion } from "./learning-actions";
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
type TeacherTab = "Обзор" | "Ученики" | "Домашние задания" | "Расписание" | "Материалы" | "Прогресс" | "Оплата" | "Сообщения";

export default function TeacherDashboard({ data }: { data: TeacherDashboardData }) {
  const timeZone = useLocalTimeZone();
  const formatDate = (value: string | null) => dateInZone(value, timeZone);
  const formatTime = (value: string) => timeInZone(value, timeZone);
  const { pendingAction, feedback, setFeedback, runAction } = useDashboardActions();
  const [activeTab, setActiveTab] = useState<TeacherTab>("Обзор");
  const [preferredStudentId, setSelectedStudentId] = useState<string | null>(data.students[0]?.id ?? null);
  const [search, setSearch] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [isStudentFormOpen, setIsStudentFormOpen] = useState(false);
  const [isTaskFormOpen, setIsTaskFormOpen] = useState(false);
  const [isLessonFormOpen, setIsLessonFormOpen] = useState(false);
  const [isMaterialFormOpen, setIsMaterialFormOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingFile, setEditingFile] = useState<(FileLink & { studentId: string }) | null>(null);
  const [inviteLink, setInviteLink] = useState("");
  const [message, setMessage] = useState("");
  const busy = Boolean(pendingAction);
  const selectedStudent = data.students.find(student => student.id === preferredStudentId) ?? data.students[0] ?? null;
  const selectedConversation = data.conversations.find(item => item.studentId === selectedStudent?.id);
  const waitingTasks = data.assignments.filter(task => task.submissionState === "submitted").length;
  const upcomingLessons = data.lessons.filter(lesson => lesson.state === "scheduled" && isFuture(lesson.endsAt, data.now)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const refresh = useLiveRefresh(activeTab === "Сообщения" || activeTab === "Обзор" || activeTab === "Домашние задания", busy);

  function selectTab(tab: string) { setActiveTab(tab as TeacherTab); setFeedback(null); window.scrollTo({ top: 0, behavior: "instant" }); if (tab === "Сообщения" || tab === "Обзор") refresh(); }
  function selectStudent(id: string) {
    setSelectedStudentId(id); setMessage(""); setFeedback(null);
    setIsTaskFormOpen(false); setIsLessonFormOpen(false); setIsMaterialFormOpen(false);
    setEditingTaskId(null); setEditingFile(null); setTaskQuery(""); setTaskFilter("all");
  }
  function attachmentValid(form: FormData) {
    const issue = form.getAll("attachment").filter((value): value is File => value instanceof File && Boolean(value.name)).map(validateAttachment).find(Boolean);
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
  function localDateInput(value: string | null) {
    if (!value) return "";
    const date = new Date(value);
    const pad = (part: number) => String(part).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  async function handleTaskEdit(event: FormEvent<HTMLFormElement>, task: TeacherDashboardData["assignments"][number]) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set("id", task.id); form.set("studentId", task.studentId);
    if (!attachmentValid(form)) return;
    if (form.get("dueAt")) {
      const date = new Date(String(form.get("dueAt")));
      if (Number.isNaN(date.getTime())) { setFeedback({ kind: "error", text: "Укажите корректный срок сдачи." }); return; }
      form.set("dueAt", date.toISOString());
    }
    if (await runAction(`edit-task-${task.id}`, () => withUploadedAttachment(form, task.studentId, "study-materials", updateAssignment), "Задание изменено. Ответ ученика сохранён.")) setEditingTaskId(null);
  }
  async function removeTask(task: TeacherDashboardData["assignments"][number]) {
    if (busy || !confirm(`Удалить задание «${task.title}»? Ответ ученика и все файлы этого задания тоже будут удалены. Отменить это действие нельзя.`)) return;
    const form = new FormData(); form.set("id", task.id); form.set("studentId", task.studentId);
    if (await runAction(`delete-task-${task.id}`, () => deleteAssignment(form), "Задание удалено.")) { setEditingTaskId(null); setEditingFile(null); }
  }
  async function handleFileEdit(event: FormEvent<HTMLFormElement>, file: FileLink & { studentId: string }) {
    event.preventDefault();
    const form = new FormData(event.currentTarget); form.set("id", file.id); form.set("studentId", file.studentId);
    if (!attachmentValid(form)) return;
    if (await runAction(`edit-file-${file.id}`, () => withUploadedAttachment(form, file.studentId, "study-materials", updateStudyFile), "Материал изменён и доступен ученику.")) setEditingFile(null);
  }
  async function removeFile(file: FileLink, studentId: string) {
    if (busy || !confirm(`Удалить материал «${file.name}»? Файл больше не будет доступен ученику. Отменить это действие нельзя.`)) return;
    const form = new FormData(); form.set("id", file.id); form.set("studentId", studentId);
    if (await runAction(`delete-file-${file.id}`, () => deleteStudyFile(form), "Материал удалён.")) setEditingFile(null);
  }
  function fileControls(file: FileLink, studentId: string) {
    return <><button aria-label={`Редактировать материал ${file.name}`} className="text-button" disabled={busy} onClick={() => setEditingFile({ ...file, studentId })} type="button">Редактировать</button><button aria-label={`Удалить материал ${file.name}`} className="text-button content-delete" disabled={busy} onClick={() => removeFile(file, studentId)} type="button">{pendingAction === `delete-file-${file.id}` ? "Удаляем…" : "Удалить"}</button></>;
  }
  function fileEditForm(files: FileLink[]) {
    const file = editingFile;
    if (!file || file.studentId !== selectedStudent?.id || !files.some(item => item.id === file.id)) return null;
    return <form aria-label="Редактирование материала" className="inline-form" key={file.id} onSubmit={event => handleFileEdit(event, file)}><fieldset disabled={busy}><label className="form-full">Название материала<input defaultValue={file.name} maxLength={255} name="name" required /></label><div className="form-full"><UploadField accept={MATERIAL_ACCEPT} label="Заменить файл (необязательно)" /></div><p className="form-note">Без нового файла изменится только название. При замене сохранится указанное название, а прежний файл будет удалён.</p><div className="button-row"><button className="primary-button" type="submit">{pendingAction === `edit-file-${file.id}` ? "Сохраняем…" : "Сохранить материал"}</button><button className="text-button" onClick={() => setEditingFile(null)} type="button">Отмена</button></div></fieldset></form>;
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
    if (!confirm(completed ? "Подтвердить, что урок проведён? Из оплаченного пакета спишется 1 урок." : "Отменить отметку о проведении? Урок вернётся в остаток, только если его оплата не удалена. Удалённая оплата не восстановится.")) return;
    const form = new FormData(); form.set("lessonId", id); form.set("completed", String(completed));
    await runAction(id, () => setLessonCompletion(form), completed ? "Урок подтверждён. Остаток занятий уменьшен на 1." : "Отметка отменена. Остаток действующих пакетов пересчитан.");
  }
  async function markNotConducted(lesson: TeacherDashboardData["lessons"][number]) {
    if (busy || !confirm(`Отметить занятие «${lesson.title}» как «Не проведено»? Урок не будет списан. Если проведение уже подтверждено, урок вернётся в действующий оплаченный пакет. Удалённая оплата не восстановится.`)) return;
    const form = new FormData(); form.set("lessonId", lesson.id);
    await runAction(`not-conducted-${lesson.id}`, () => markLessonNotConducted(form), "Занятие отмечено как «Не проведено». Остаток действующих пакетов пересчитан.");
  }
  async function removeLesson(lesson: TeacherDashboardData["lessons"][number]) {
    if (busy || !confirm(`Удалить занятие «${lesson.title}» из расписания преподавателя и ученика? Остаток оплаченных уроков не изменится. Если занятие не состоялось, сначала нажмите «Не проведено», чтобы отменить списание. Вернуть запись через сайт нельзя.`)) return;
    const form = new FormData(); form.set("lessonId", lesson.id);
    await runAction(`delete-lesson-${lesson.id}`, () => deleteTeacherLesson(form), "Занятие удалено из расписания. Учёт оплаченных уроков сохранён.");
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
    const studentTasks = data.assignments.filter(task => task.studentId === selectedStudent?.id);
    const tasks = studentTasks.filter(task => matchesTask(task.submissionState, taskFilter) && `${task.title} ${task.instructions}`.toLocaleLowerCase("ru").includes(taskQuery.trim().toLocaleLowerCase("ru")));
    return <section className="panel"><PanelHeading eyebrow={selectedStudent?.name ?? "Практика"} title="Домашние задания" action={selectedStudent && <button aria-expanded={isTaskFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsTaskFormOpen(!isTaskFormOpen)} type="button"><Icon name={isTaskFormOpen ? "close" : "plus"} width="16" height="16" />Новое задание</button>} />
      {isTaskFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleTask}><fieldset disabled={busy}><label className="form-full">Название задания<input maxLength={180} minLength={2} name="title" placeholder="Например, Present Perfect — практика" required /></label><label className="form-full">Что нужно сделать<textarea maxLength={10_000} name="instructions" placeholder="Описание задания и рекомендации" rows={3} /></label><label>Срок сдачи <small>Необязательно</small><input name="dueAt" type="datetime-local" /></label><div><UploadField accept={MATERIAL_ACCEPT} label="Материалы к заданию" multiple /></div><p className="form-note">Время указывается в часовом поясе вашего устройства.</p><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "task" ? "Создаём…" : "Создать задание"}</button><button className="text-button" onClick={() => setIsTaskFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {studentTasks.length > 0 && <TaskToolbar filter={taskFilter} onFilter={setTaskFilter} onQuery={setTaskQuery} query={taskQuery} />}
      {!selectedStudent ? <EmptyState icon="users" title="Выберите ученика">Добавьте ученика, чтобы создавать для него задания.</EmptyState> : studentTasks.length === 0 ? <EmptyState icon="check" title="Пока без заданий">Подготовьте первое задание для этого ученика.</EmptyState> : tasks.length === 0 ? <EmptyState icon="search" title="Задания не найдены" action={<button className="subtle-button small" onClick={() => { setTaskFilter("all"); setTaskQuery(""); }} type="button">Показать все задания</button>}>Измените запрос или выберите другой статус.</EmptyState> : <div className="task-list">{tasks.map(task => <article className="task-card" key={task.id}><div className="task-summary"><span className={`task-state ${task.submissionState === "reviewed" ? "complete" : ""}`}><Icon name={task.submissionState === "reviewed" ? "check" : "book"} width="13" height="13" /></span><div><strong>{task.title}</strong><small>{task.dueAt ? `Сдать до ${formatDate(task.dueAt)}` : "Без срока"}</small></div><span className={`status-badge ${task.submissionState === "reviewed" ? "done" : task.submissionState === "submitted" ? "review" : ""}`}>{task.submissionState === "reviewed" ? "Проверено" : task.submissionState === "submitted" ? "На проверке" : "В работе"}</span></div><div className="task-details"><div className="button-row content-controls"><button aria-expanded={editingTaskId === task.id} aria-label={`Редактировать задание ${task.title}`} className="text-button" disabled={busy} onClick={() => setEditingTaskId(editingTaskId === task.id ? null : task.id)} type="button">Редактировать</button><button aria-label={`Удалить задание ${task.title}`} className="text-button content-delete" disabled={busy} onClick={() => removeTask(task)} type="button">{pendingAction === `delete-task-${task.id}` ? "Удаляем…" : "Удалить"}</button></div>{editingTaskId === task.id ? <form aria-label="Редактирование задания" className="inline-form" key={task.id} onSubmit={event => handleTaskEdit(event, task)}><fieldset disabled={busy}><label className="form-full">Название задания<input defaultValue={task.title} maxLength={180} minLength={2} name="title" required /></label><label className="form-full">Что нужно сделать<textarea defaultValue={task.instructions} maxLength={10_000} name="instructions" rows={3} /></label><label>Срок сдачи <small>Необязательно</small><input defaultValue={localDateInput(task.dueAt)} name="dueAt" type="datetime-local" /></label><div><UploadField accept={MATERIAL_ACCEPT} label="Добавить файлы к заданию" multiple /></div><p className="form-note">Время — по вашему устройству. Существующие вложения и ответ ученика сохранятся.</p><div className="button-row"><button className="primary-button" type="submit">{pendingAction === `edit-task-${task.id}` ? "Сохраняем…" : "Сохранить задание"}</button><button className="text-button" onClick={() => setEditingTaskId(null)} type="button">Отмена</button></div></fieldset></form> : task.instructions && <p className="task-description">{task.instructions}</p>}{task.attachments.length > 0 && <FileLinks actions={file => fileControls(file, task.studentId)} files={task.attachments} />}{fileEditForm(task.attachments)}{task.submissionId && <div className="submission-preview"><h4>Ответ ученика</h4><p>{task.submissionBody || "Ответ прикреплён файлом."}</p>{task.submissionFiles.length > 0 && <FileLinks files={task.submissionFiles} />}</div>}{task.submissionState === "submitted" && task.submissionId && <button className="subtle-button small" disabled={busy} onClick={() => review(task.submissionId!)} type="button"><Icon name="check" width="16" height="16" />{pendingAction === task.submissionId ? "Сохраняем…" : "Отметить проверенным"}</button>}</div></article>)}</div>}
    </section>;
  }

  function lessonControls(lesson: TeacherDashboardData["lessons"][number]) {
    const started = !isFuture(lesson.startsAt, data.now);
    const ended = !isFuture(lesson.endsAt, data.now);
    return <>
      {lesson.state === "cancelled" ? <span className="status-badge muted">Отменено</span>
        : lesson.state === "completed" ? <><span className="status-badge done">✓ Проведён</span>{data.learning.ready && <button className="text-button" disabled={busy} onClick={() => confirmLesson(lesson.id, false)} type="button">Отменить отметку</button>}</>
        : lesson.state === "not_conducted" ? <span className="status-badge muted">Не проведено</span>
        : <>{ended && <span className="status-badge">Ожидает подтверждения</span>}{lesson.zoomUrl && !ended && <a className="subtle-button small" href={lesson.zoomUrl} rel="noreferrer" target="_blank"><Icon name="external" width="14" height="14" />На занятие</a>}{!started && <button className="text-button" disabled={busy} onClick={() => cancelLesson(lesson.id)} type="button">{pendingAction === lesson.id ? "Отменяем…" : "Отменить"}</button>}</>}
      {started && data.learning.ready && (lesson.state === "scheduled" || lesson.state === "not_conducted") && <button className="primary-button small" disabled={busy} onClick={() => confirmLesson(lesson.id, true)} type="button">{pendingAction === lesson.id ? "Сохраняем…" : "Урок проведён"}</button>}
      {started && (lesson.state === "scheduled" || lesson.state === "completed") && <button className="text-button" disabled={busy} onClick={() => markNotConducted(lesson)} type="button">{pendingAction === `not-conducted-${lesson.id}` ? "Сохраняем…" : "Не проведено"}</button>}
      <button aria-label={`Удалить занятие ${lesson.title}`} className="text-button content-delete" disabled={busy} onClick={() => removeLesson(lesson)} type="button">{pendingAction === `delete-lesson-${lesson.id}` ? "Удаляем…" : "Удалить"}</button>
    </>;
  }

  function schedulePanel(showAll = false) {
    const awaiting = data.lessons.filter(lesson => lesson.state === "scheduled" && !isFuture(lesson.endsAt, data.now));
    const lessons = showAll ? data.lessons.filter(lesson => lesson.studentId === selectedStudent?.id) : [...awaiting, ...upcomingLessons].slice(0, 4);
    return <section className="panel"><PanelHeading eyebrow="Расписание" title={showAll ? "Занятия ученика" : awaiting.length ? "Занятия и подтверждения" : "Ближайшие занятия"} action={selectedStudent && <button aria-expanded={isLessonFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsLessonFormOpen(!isLessonFormOpen)} type="button"><Icon name={isLessonFormOpen ? "close" : "plus"} width="16" height="16" />Занятие</button>} />
      {isLessonFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleLesson}><fieldset disabled={busy}><p className="form-note">Занятие для {selectedStudent.name}. Время — по вашему устройству.</p><label className="form-full">Тема занятия<input maxLength={180} minLength={2} name="title" placeholder="Например, разговорная практика" required /></label><label>Начало<input name="startsAt" required type="datetime-local" /></label><label>Окончание<input name="endsAt" required type="datetime-local" /></label><label className="form-full">Ссылка Zoom или Meet <small>Необязательно, только https://</small><input maxLength={2000} name="zoomUrl" pattern="https://.*" placeholder="https://zoom.us/j/…" type="url" /></label><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "lesson" ? "Создаём…" : "Назначить занятие"}</button><button className="text-button" onClick={() => setIsLessonFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {lessons.length === 0 ? <EmptyState icon="calendar" title="Расписание свободно">Выберите ученика и назначьте встречу.</EmptyState> : <div className="lesson-list">{lessons.map(lesson => <article className={`lesson-row ${lesson.state === "cancelled" ? "cancelled" : ""}`} key={lesson.id}><time className="lesson-date" dateTime={lesson.startsAt}><strong>{formatDate(lesson.startsAt).split(" ")[0]}</strong><span>{formatDate(lesson.startsAt).split(" ")[1]}</span></time><div className="lesson-info"><strong>{data.students.find(student => student.id === lesson.studentId)?.name ?? "Ученик"}</strong><p>{lesson.title}</p><span className="lesson-time">{formatTime(lesson.startsAt)}–{formatTime(lesson.endsAt)} · {Math.round((new Date(lesson.endsAt).getTime() - new Date(lesson.startsAt).getTime()) / 60_000)} мин</span></div><div className="lesson-actions">{lessonControls(lesson)}</div></article>)}</div>}
      <p className="lesson-cancel-hint">Время занятий отображается в часовом поясе устройства.</p>
    </section>;
  }

  function materialsPanel() {
    const files = data.materials.filter(file => file.studentId === selectedStudent?.id);
    return <section className="panel"><PanelHeading eyebrow={selectedStudent?.name ?? "Библиотека"} title="Учебные материалы" action={selectedStudent && <button aria-expanded={isMaterialFormOpen} className="primary-button small" disabled={busy} onClick={() => setIsMaterialFormOpen(!isMaterialFormOpen)} type="button"><Icon name="upload" width="16" height="16" />Загрузить</button>} />
      {isMaterialFormOpen && selectedStudent && <form className="inline-form" key={selectedStudent.id} onSubmit={handleMaterial}><fieldset disabled={busy}><div className="form-full"><UploadField accept={MATERIAL_ACCEPT} label="Выбрать учебные материалы" multiple required /></div><p className="form-note">PDF, DOCX, изображения или видео. Файл увидит только этот ученик.</p><div className="button-row"><button className="primary-button" disabled={busy} type="submit">{pendingAction === "material" ? "Загружаем…" : "Загрузить материал"}</button><button className="text-button" onClick={() => setIsMaterialFormOpen(false)} type="button">Отмена</button></div></fieldset></form>}
      {fileEditForm(files)}
      {files.length > 0 ? <FileBrowser actions={file => fileControls(file, selectedStudent!.id)} files={files} key={selectedStudent?.id} /> : <EmptyState icon="file" title={selectedStudent ? "Всё нужное для занятий" : "Выберите ученика"}>Загруженные материалы будут доступны ученику в его кабинете.</EmptyState>}
    </section>;
  }

  function chatPanel(compact = false) {
    return <ChatPanel available={Boolean(selectedConversation)} compact={compact} disabled={busy} messages={data.messages.filter(item => item.conversationId === selectedConversation?.id)} onChange={setMessage} onSubmit={handleMessage} title={selectedStudent ? `Чат · ${compact ? selectedStudent.name.split(" ")[0] : selectedStudent.name}` : "Сообщения"} value={message} />;
  }

  function openStudentArea(studentId: string, tab: TeacherTab) { selectStudent(studentId); selectTab(tab); }
  const awaitingLessons = data.lessons.filter(lesson => lesson.state === "scheduled" && !isFuture(lesson.endsAt, data.now));
  const attention: AttentionItem[] = [
    ...data.assignments.filter(task => task.submissionState === "submitted").slice(0, 3).map(task => ({ id: `task-${task.id}`, title: task.title, detail: data.students.find(student => student.id === task.studentId)?.name ?? "Ученик", label: "Ответ ждёт вашей проверки", icon: "book" as const, onClick: () => { openStudentArea(task.studentId, "Домашние задания"); setTaskFilter("submitted"); } })),
    ...awaitingLessons.slice(0, 2).map(lesson => ({ id: `lesson-${lesson.id}`, title: lesson.title, detail: `${data.students.find(student => student.id === lesson.studentId)?.name ?? "Ученик"} · ${formatDate(lesson.startsAt)}`, label: "Подтвердите проведение урока", icon: "calendar" as const, onClick: () => openStudentArea(lesson.studentId, "Расписание") })),
    ...data.students.filter(student => { const packages = data.learning.packages.filter(item => item.student_id === student.id); return data.learning.ready && packages.length > 0 && packageBalance(packages).remaining <= 1; }).slice(0, 2).map(student => ({ id: `balance-${student.id}`, title: student.name, detail: `Осталось уроков: ${packageBalance(data.learning.packages.filter(item => item.student_id === student.id)).remaining}`, label: "Пора обсудить следующий пакет", icon: "file" as const, onClick: () => openStudentArea(student.id, "Оплата") })),
  ];
  const descriptions: Partial<Record<TeacherTab, [string, string]>> = {
    Ученики: ["У каждого — свой путь", "Выберите ученика: его задания, ответы и файлы собраны рядом."],
    "Домашние задания": ["Вся домашняя практика — здесь", "Выберите ученика, создавайте задания и проверяйте ответы. Поиск и фильтры помогут найти нужное."],
    Расписание: ["Планируйте без суеты", "Назначайте встречи, отмечайте проведение и удаляйте ненужные записи. Время — по вашему устройству."],
    Материалы: ["Всё для хорошего занятия", "Файлы, полезные ссылки и личный словарь выбранного ученика."],
    Прогресс: ["Замечайте каждый шаг", "Обновляйте уровень и навыки, сохраняйте оценки и давайте понятную обратную связь."],
    Оплата: ["Прозрачный учёт занятий", "Добавляйте оплаты и следите за остатком. Один подтверждённый урок — одно списание."],
    Сообщения: ["Всегда на одной волне", "Личный диалог с выбранным учеником. Новые сообщения появляются автоматически."],
  };
  const sectionDescription = descriptions[activeTab];
  const navigation: Array<{ name: TeacherTab; icon: IconName; count?: number }> = [
    { name: "Обзор", icon: "home" }, { name: "Ученики", icon: "users", count: data.students.length }, { name: "Домашние задания", icon: "check", count: waitingTasks },
    { name: "Расписание", icon: "calendar", count: upcomingLessons.length }, { name: "Материалы", icon: "book" }, { name: "Прогресс", icon: "check" }, { name: "Оплата", icon: "file" }, { name: "Сообщения", icon: "chat" },
  ];
  return <DashboardShell activeTab={activeTab} name={data.profileName} navigation={navigation} onNavigate={selectTab} role="teacher" action={<button aria-expanded={isStudentFormOpen} aria-label="Пригласить ученика" className="primary-button add-student" disabled={busy} onClick={() => { setIsStudentFormOpen(!isStudentFormOpen); setFeedback(null); }} type="button"><Icon name={isStudentFormOpen ? "close" : "plus"} /><span className="button-label">Пригласить ученика</span></button>}>
    <Notice feedback={feedback} onDismiss={() => setFeedback(null)} />
    {!data.learning.ready && <LearningSetupNotice />}
    {isStudentFormOpen && <section className="panel invite-panel"><PanelHeading eyebrow="Ваш класс" title="Пригласить ученика" action={<button aria-label="Закрыть приглашение" className="icon-button" onClick={() => setIsStudentFormOpen(false)} type="button"><Icon name="close" /></button>} /><form className="inline-form" onSubmit={handleStudent}><fieldset disabled={busy}><label className="form-full">Электронная почта ученика<input autoComplete="email" autoFocus maxLength={320} name="email" placeholder="student@example.com" required type="email" /></label><p className="form-note">Новому ученику создайте личную ссылку. Для зарегистрированного ученика она восстановит доступ. «Добавить существующий» добавляет в список без новой ссылки.</p><div className="button-row"><button className="primary-button" disabled={busy} name="mode" type="submit" value="link">{pendingAction === "student" ? "Подождите…" : "Создать ссылку"}</button><button className="subtle-button" disabled={busy} name="mode" type="submit" value="existing">Добавить существующий</button></div></fieldset></form>{inviteLink && <div className="invite-link"><p>Одноразовая ссылка готова. Отправьте её только этому ученику.</p><textarea aria-label="Ссылка для приглашения" onFocus={event => event.currentTarget.select()} readOnly value={inviteLink} /><button className="subtle-button small" onClick={copyLink} type="button"><Icon name="copy" width="16" height="16" />Скопировать ссылку</button></div>}</section>}
    {activeTab === "Обзор" && <div className="page-intro"><div><p className="section-label">Ваш день в Elinafaiko</p><h2>Рады видеть вас, {data.profileName.split(" ")[0]}</h2><p>Главное — перед глазами. Остальное — в пару нажатий.</p></div><time className="today-pill" dateTime={data.now}>{new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone }).format(new Date(data.now))}</time></div>}
    {sectionDescription && <SectionIntro title={sectionDescription[0]}>{sectionDescription[1]}</SectionIntro>}
    <div className="dashboard-grid">
      <div className="content-main">
        {activeTab === "Обзор" && <><WorkspaceHero action={<button className="primary-button" disabled={busy} onClick={() => { if (selectedStudent) { selectTab("Расписание"); setIsLessonFormOpen(true); } else setIsStudentFormOpen(true); }} type="button"><Icon name={selectedStudent ? "calendar" : "users"} width="17" height="17" />{selectedStudent ? "Запланировать урок" : "Пригласить первого ученика"}</button>} description="Меньше времени на организацию. Больше — на живое общение, интересные занятия и успехи ваших учеников." role="teacher" secondary={<button className="text-button" onClick={() => selectTab("Ученики")} type="button">К моим ученикам <Icon name="arrow" width="16" height="16" /></button>} title={<>Больше общения.<br /><em>Меньше рутины.</em></>} /><section aria-label="Краткая сводка" className="stat-grid">{[{ label: "Активных учеников", value: data.students.length, icon: "users", action: () => selectTab("Ученики") }, { label: "Ближайших занятий", value: upcomingLessons.length, icon: "calendar", action: () => { if (upcomingLessons[0]) openStudentArea(upcomingLessons[0].studentId, "Расписание"); else selectTab("Расписание"); } }, { label: "Работ на проверке", value: waitingTasks, icon: "check", action: () => { const task = data.assignments.find(item => item.submissionState === "submitted"); if (task) { openStudentArea(task.studentId, "Домашние задания"); setTaskFilter("submitted"); } else selectTab("Ученики"); } }].map(item => <button className="stat-card" key={item.label} onClick={item.action} type="button"><span className="stat-icon"><Icon name={item.icon as IconName} /></span><span className="stat-copy"><strong>{item.value}</strong><span>{item.label}</span></span><Icon name="arrow" width="15" height="15" /></button>)}</section><QuickActions context={selectedStudent ? <label className="quick-student"><span>Для кого готовим занятие?</span><select aria-label="Ученик для быстрых действий" disabled={busy} onChange={event => selectStudent(event.target.value)} value={selectedStudent.id}>{data.students.map(student => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label> : <p className="muted-text">Сначала пригласите ученика — затем можно планировать обучение.</p>} items={[{ title: "Домашняя практика", description: "Создать задание с вложением", icon: "check", disabled: busy || !selectedStudent, onClick: () => { selectTab("Домашние задания"); setTaskFilter("all"); setTaskQuery(""); setIsTaskFormOpen(true); } }, { title: "Пополнить библиотеку", description: "Загрузить материал ученику", icon: "upload", disabled: busy || !selectedStudent, onClick: () => { selectTab("Материалы"); setIsMaterialFormOpen(true); } }, { title: "Учесть оплату", description: "Сумма и пакет занятий", icon: "file", disabled: busy || !selectedStudent || !data.learning.ready, onClick: () => selectTab("Оплата") }, { title: "Личный диалог", description: "Написать выбранному ученику", icon: "chat", disabled: busy || !selectedStudent, onClick: () => selectTab("Сообщения") }]} /><AttentionPanel emptyDescription="Нет ответов на проверку и уроков без подтверждения. Можно спокойно готовиться к следующему занятию." emptyTitle="Всё важное под контролем" items={attention} />{schedulePanel()}</>}
        {activeTab !== "Обзор" && selectedStudent && <div className="selected-student"><div><Avatar name={selectedStudent.name} small /><span><small>Выбранный ученик</small><strong>{selectedStudent.name}</strong><small>{data.learning.profiles.find(item => item.student_id === selectedStudent.id)?.level || "Уровень пока не указан"}</small></span></div>{activeTab !== "Ученики" && <label className="student-switcher"><span className="sr-only">Выбрать ученика</span><select disabled={busy} onChange={event => selectStudent(event.target.value)} value={selectedStudent.id}>{data.students.map(student => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label>}</div>}
        {activeTab === "Ученики" && <>{studentPicker()}{assignmentPanel()}</>}
        {activeTab === "Домашние задания" && assignmentPanel()}
        {activeTab === "Расписание" && schedulePanel(true)}
        {activeTab === "Материалы" && <>{materialsPanel()}{selectedStudent && data.learning.ready && <><ResourceLinksPanel editable key={`links-${selectedStudent.id}`} learning={data.learning} studentId={selectedStudent.id} /><VocabularyPanel editable key={`words-${selectedStudent.id}`} learning={data.learning} studentId={selectedStudent.id} /></>}</>}
        {activeTab === "Оплата" && selectedStudent && data.learning.ready && <PaymentPanel editable key={selectedStudent.id} learning={data.learning} studentId={selectedStudent.id} />}
        {activeTab === "Прогресс" && selectedStudent && data.learning.ready && <ProgressPanel editable key={selectedStudent.id} learning={data.learning} studentId={selectedStudent.id} />}
        {(activeTab === "Оплата" || activeTab === "Прогресс") && !selectedStudent && <section className="panel"><EmptyState icon="users" title="Выберите ученика">Добавьте ученика, чтобы вести учёт оплаты и прогресса.</EmptyState></section>}
        {activeTab === "Сообщения" && chatPanel()}
      </div>
      <aside className="content-side">{activeTab !== "Ученики" && studentPicker()}{(activeTab === "Обзор" || activeTab === "Ученики" || activeTab === "Расписание") && selectedStudent && data.learning.ready && <PaymentPanel compact key={selectedStudent.id} learning={data.learning} onOpen={() => selectTab("Оплата")} studentId={selectedStudent.id} />}{activeTab === "Обзор" ? chatPanel(true) : activeTab === "Ученики" ? materialsPanel() : <section className="panel"><PanelHeading eyebrow="Ваш кабинет" title="Всё под рукой" /><p className="muted-text">Выберите ученика в списке. Задания, файлы и сообщения всегда относятся к выбранному ученику.</p></section>}{activeTab !== "Сообщения" && activeTab !== "Обзор" && <CityPhoto />}</aside>
    </div>
  </DashboardShell>;
}
