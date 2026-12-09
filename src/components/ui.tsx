"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Icon, { type IconName } from "./icon";
import { formatBytes, formatDate, formatTime, initials, validateAttachment } from "@/lib/presentation";
import { useLocalTimeZone, type Feedback } from "@/lib/use-dashboard";

export type FileLink = { id: string; name: string; mimeType: string; url: string | null };
export type ChatMessage = { id: string; body: string; createdAt: string; incoming: boolean };

export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return <span aria-hidden="true" className={`avatar ${small ? "avatar-small" : ""}`}>{initials(name)}</span>;
}
export function EmptyState({ icon = "book", title, children, action }: { icon?: IconName; title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><Icon name={icon} width="26" height="26" /></span><h4>{title}</h4><p>{children}</p>{action}</div>;
}
export function PanelHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="panel-heading"><div>{eyebrow && <p className="section-label">{eyebrow}</p>}<h3>{title}</h3></div>{action}</div>;
}
export function Notice({ feedback, onDismiss }: { feedback: Feedback; onDismiss: () => void }) {
  if (!feedback) return null;
  return <div className={`notice notice-${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}><Icon name={feedback.kind === "error" ? "alert" : feedback.kind === "success" ? "check" : "help"} /><p>{feedback.text}</p><button aria-label="Закрыть уведомление" className="icon-button" onClick={onDismiss} type="button"><Icon name="close" width="17" height="17" /></button></div>;
}
export function FileLinks({ files, actions }: { files: FileLink[]; actions?: (file: FileLink) => ReactNode }) {
  return <div className="file-list">{files.map(file => <div className="file-item" key={file.id}><span className="file-icon"><Icon name="file" /></span><div>{file.url ? <a href={file.url} rel="noreferrer" target="_blank">{file.name}<Icon name="external" width="14" height="14" /></a> : <span>{file.name}</span>}<small>{file.url ? (file.mimeType.startsWith("video/") ? "Видео · открыть" : file.mimeType.startsWith("audio/") ? "Аудио · открыть" : file.mimeType.startsWith("image/") ? "Изображение · открыть" : "Документ · открыть") : "Ссылка недоступна. Обновите страницу."}</small>{actions && <div className="file-actions">{actions(file)}</div>}</div></div>)}</div>;
}
export function UploadField({ accept, required = false, disabled = false, label = "Прикрепить файл" }: { accept: string; required?: boolean; disabled?: boolean; label?: string }) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  return <div className="upload-field"><label className={`file-drop ${file ? "has-file" : ""}`} htmlFor={id}><input accept={accept} aria-describedby={`${id}-hint`} disabled={disabled} id={id} name="attachment" onChange={event => { const chosen = event.target.files?.[0] ?? null; const issue = validateAttachment(chosen); setError(issue ?? ""); if (issue) { event.target.value = ""; setFile(null); } else setFile(chosen); }} required={required} type="file" /><span className="file-drop-icon"><Icon name={file ? "file" : "upload"} /></span><span><strong>{file?.name ?? label}</strong><small id={`${id}-hint`}>{error || (file ? `${formatBytes(file.size)} · нажмите, чтобы заменить` : "Выберите файл до 50 МБ")}</small></span></label>{error && <p className="field-error" role="alert">{error}</p>}</div>;
}
export function ChatPanel({ title, messages, value, onChange, onSubmit, disabled, available = true, compact = false }: {
  title: string; messages: ChatMessage[]; value: string; onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; disabled: boolean; available?: boolean; compact?: boolean;
}) {
  const timeZone = useLocalTimeZone();
  const container = useRef<HTMLDivElement>(null);
  const previousCount = useRef(0);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 150;
    if (previousCount.current === 0 || nearBottom || !messages.at(-1)?.incoming) node.scrollTop = node.scrollHeight;
    previousCount.current = messages.length;
  }, [messages]);
  return <section className={`panel chat-panel ${compact ? "chat-compact" : ""}`}>
    <PanelHeading eyebrow="Личный диалог" title={title} action={<span className="status-badge neutral"><Icon name="lock" width="12" height="12" />Личный чат</span>} />
    <div aria-label="Переписка" className="chat-messages" ref={container} tabIndex={0}>
      {messages.length === 0 && <EmptyState icon="chat" title="Начните разговор">Вопросы по занятиям и домашним заданиям — здесь.</EmptyState>}
      {messages.map((item, index) => <div className="chat-entry" key={item.id}>{(index === 0 || new Date(messages[index - 1].createdAt).toDateString() !== new Date(item.createdAt).toDateString()) && <span className="chat-date">{formatDate(item.createdAt, timeZone)}</span>}<div className={`message ${item.incoming ? "message-in" : "message-out"}`}><p>{item.body}</p><time dateTime={item.createdAt}>{formatTime(item.createdAt, timeZone)}</time></div></div>)}
    </div>
    {available ? <form className="message-form" onSubmit={onSubmit}><textarea aria-label="Новое сообщение" disabled={disabled} maxLength={10_000} onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (value.trim() && !disabled) event.currentTarget.form?.requestSubmit(); } }} placeholder="Написать сообщение…" rows={2} value={value} /><button aria-label="Отправить сообщение" className="send-button" disabled={disabled || !value.trim()} type="submit"><Icon name="send" /></button></form> : <p className="muted-text">Выберите ученика или дождитесь подключения к преподавателю.</p>}
    <p className="chat-caption">Enter — отправить · Shift + Enter — новая строка</p>
  </section>;
}
