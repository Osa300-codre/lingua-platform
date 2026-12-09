"use client";

import { useSearchParams } from "next/navigation";
export default function AuthHint() {
  const error = useSearchParams().get("error");
  if (!error) return null;
  return <p className="auth-error" role="alert">{error === "profile" ? "Профиль ещё не настроен. Обратитесь к преподавателю." : error === "link" ? "Ссылка недействительна или уже использована. Попросите новое приглашение или восстановите пароль." : "Не удалось открыть кабинет. Попробуйте войти ещё раз."}</p>;
}
