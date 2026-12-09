"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export default function SetPasswordPage() {
  const router = useRouter();
  // Do not accept input before React can preserve controlled field values.
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");

    if (password.length < 8) {
      setErrorMessage("Пароль должен содержать не менее 8 символов.");
      return;
    }

    if (password !== confirmation) {
      setErrorMessage("Пароли не совпадают.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        setErrorMessage("Не удалось сохранить пароль. Ссылка могла устареть — запросите новую у преподавателя.");
        return;
      }
      router.replace("/api/auth/redirect");
    } catch {
      setErrorMessage("Нет ответа от сервера. Проверьте подключение и попробуйте ещё раз.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <div className="brand brand-light"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></div>
        <div className="auth-intro-copy"><p className="eyebrow-light"><span /> Приглашение</p><h1>Добро<br /> пожаловать.</h1><p>Придумайте пароль, чтобы войти в свой личный кабинет.</p></div>
        <p className="auth-footer">Lingua platform · 2026</p>
      </section>
      <section className="auth-panel">
        <div className="auth-panel-inner">
          <p className="eyebrow">Завершение регистрации</p>
          <h2>Создайте пароль</h2>
          <p className="auth-description">Он нужен только вам. Не передавайте его преподавателю или другим ученикам.</p>
          <form className="login-form" onSubmit={handleSubmit}>
            <label>Новый пароль<input autoComplete="new-password" disabled={!ready || isSubmitting} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
            <label>Повторите пароль<input autoComplete="new-password" disabled={!ready || isSubmitting} onChange={(event) => setConfirmation(event.target.value)} required type="password" value={confirmation} /></label>
            <button className="primary-button login-button" disabled={!ready || isSubmitting} type="submit">{isSubmitting ? "Сохраняем..." : "Продолжить"}</button>
            {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
          </form>
        </div>
      </section>
    </main>
  );
}
