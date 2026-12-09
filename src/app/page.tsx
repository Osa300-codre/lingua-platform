"use client";

import { FormEvent, Suspense, useState } from "react";
import Icon from "@/components/icon";
import AuthHint from "@/components/auth-hint";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function Home() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [isResetMode, setIsResetMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(formData.get("email")).trim(),
          password: String(formData.get("password")),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const { error } = await response.json() as { error?: string };

      if (!response.ok) {
        setLoginError(error === "Invalid login credentials" ? "Неверная электронная почта или пароль." : "Не удалось выполнить вход. Попробуйте ещё раз.");
        setIsSubmitting(false);
        return;
      }

      router.push("/api/auth/redirect");
    } catch {
      setLoginError("Сервер не отвечает. Проверьте соединение и попробуйте ещё раз.");
      setIsSubmitting(false);
    }
  }

  async function handlePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResetMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: new FormData(event.currentTarget).get("email") }),
        signal: AbortSignal.timeout(15_000),
      });
      setResetMessage(response.ok ? "Если такой адрес зарегистрирован, письмо для восстановления уже отправлено." : "Не удалось отправить письмо. Попробуйте ещё раз.");
    } catch {
      setResetMessage("Сервер не отвечает. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <Link className="brand brand-light" href="/"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></Link>
        <div className="auth-intro-copy">
          <p className="eyebrow-light"><span /> Личный кабинет</p>
          <h1>Учиться<br /> в своём <em>ритме.</em></h1>
          <p>Все занятия, материалы, задания и общение с преподавателем — в одном спокойном пространстве.</p>
          <div className="auth-value-list"><span><Icon name="calendar" width="14" height="14" />Занятия по плану</span><span><Icon name="book" width="14" height="14" />Практика с поддержкой</span><span><Icon name="check" width="14" height="14" />Ваш личный прогресс</span></div>
        </div>
        <div className="intro-orbit orbit-one" />
        <div className="intro-orbit orbit-two" />
        <div className="intro-card"><span className="online-dot" /> Ваше обучение<br /><strong>всегда под рукой</strong></div>
        <p className="auth-footer">Lingua platform · 2026</p>
      </section>

      <section className="auth-panel">
        <div className="auth-panel-inner">
          <Suspense><AuthHint /></Suspense>
          {isResetMode ? (
            <>
              <p className="eyebrow">Восстановление доступа</p>
              <h2>Новый пароль</h2>
              <p className="auth-description">Укажите почту от кабинета. Мы отправим безопасную ссылку, чтобы задать новый пароль.</p>
              <form className="login-form" onSubmit={handlePasswordReset}>
                <label>Электронная почта<input autoComplete="email" name="email" placeholder="example@mail.ru" required type="email" /></label>
                <button className="primary-button login-button" disabled={isSubmitting} type="submit">{isSubmitting ? "Отправляем..." : <>Отправить ссылку <span>→</span></>}</button>
                {resetMessage && <p className="auth-status" role="status">{resetMessage}</p>}
              </form>
              <button className="plain-button auth-back" onClick={() => { setIsResetMode(false); setResetMessage(""); }} type="button">← Вернуться ко входу</button>
            </>
          ) : (
            <>
              <p className="eyebrow">Добро пожаловать</p>
              <h2>Войти в кабинет</h2>
              <p className="auth-description">Заходите в свой кабинет, чтобы продолжить занятия. Доступ выдаёт преподаватель.</p>
              <form onSubmit={handleSubmit} className="login-form">
                <label>Электронная почта<input autoComplete="email" name="email" placeholder="example@mail.ru" type="email" required /></label>
                <label>Пароль<span className="password-field"><input autoComplete="current-password" name="password" placeholder="Введите пароль" type={showPassword ? "text" : "password"} required /><button aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"} onClick={() => setShowPassword(!showPassword)} type="button">{showPassword ? "Скрыть" : "Показать"}</button></span></label>
                <div className="form-row"><span className="remember"><Icon name="lock" width="14" height="14" />Защищённый вход</span><button className="plain-button" onClick={() => setIsResetMode(true)} type="button">Не помню пароль</button></div>
                <button className="primary-button login-button" disabled={isSubmitting} type="submit">{isSubmitting ? "Входим..." : <>Войти в кабинет <span>→</span></>}</button>
                {loginError && <p className="auth-error" role="alert">{loginError}</p>}
              </form>
              <p className="auth-help">Нет доступа? Напишите своему преподавателю — он создаст учётную запись.</p>
              <details className="auth-first-visit"><summary><Icon name="help" width="16" height="16" />Впервые здесь? Как начать</summary><ol><li>Получите личную ссылку-приглашение от преподавателя.</li><li>Откройте ссылку и создайте пароль для своего кабинета.</li><li>Входите по почте и паролю. Расписание, задания и материалы уже будут внутри.</li></ol></details>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
