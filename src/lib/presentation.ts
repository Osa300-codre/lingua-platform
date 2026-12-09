export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const MATERIAL_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png,.mp4";
export const HOMEWORK_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png,.mp3,.m4a";

const mimeByExtension: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", mp4: "video/mp4", mp3: "audio/mpeg", m4a: "audio/mp4",
};
export function attachmentMimeType(file: Pick<File, "name" | "type">) {
  const type = file.type.toLowerCase();
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  if (!type || type === "application/octet-stream") return mimeByExtension[extension] ?? type;
  if (extension === "m4a" && ["audio/x-m4a", "audio/m4a"].includes(type)) return "audio/mp4";
  if (extension === "mp3" && type === "audio/mp3") return "audio/mpeg";
  return type;
}

export function validateAttachment(file: File | null) {
  if (file && file.size > MAX_FILE_SIZE) return "Размер файла не должен превышать 50 МБ.";
  if (file && file.size === 0) return "Этот файл пустой. Выберите другой файл.";
  return null;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "Л";
}
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const timeFormats = new Map<string, Intl.DateTimeFormat>();
export function formatDate(value: string | null, timeZone = "Europe/Moscow") {
  if (!value) return "Без срока";
  if (!dateFormats.has(timeZone)) dateFormats.set(timeZone, new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone }));
  return dateFormats.get(timeZone)!.format(new Date(value));
}
export function formatTime(value: string, timeZone = "Europe/Moscow") {
  if (!timeFormats.has(timeZone)) timeFormats.set(timeZone, new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone }));
  return timeFormats.get(timeZone)!.format(new Date(value));
}
export function isFuture(value: string, now: string) { return new Date(value).getTime() > new Date(now).getTime(); }
export function formatBytes(value: number) { return value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.ceil(value / 1024))} КБ`; }
