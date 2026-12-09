"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function Home() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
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
          email: String(formData.get("email")),
          password: String(formData.get("password")),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const { error } = await response.json() as { error?: string };

      if (!response.ok) {
        if (error === "Email not confirmed") {
          setLoginError("Электронная почта ещё не подтверждена. Создайте пользователя с включённым Auto Confirm User.");
        } else if (error === "Invalid login credentials") {
          setLoginError("Неверная электронная почта или пароль.");
        } else {
          setLoginError("Не удалось выполнить вход. Попробуйте ещё раз.");
        }
        setIsSubmitting(false);
        return;
      }

      router.replace("/auth/redirect");
    } catch {
      setLoginError("Сервер не отвечает. Проверьте соединение и попробуйте ещё раз.");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <Link className="brand brand-light" href="/">
          <span className="brand-mark">L</span>
          <span>Lingua<span className="brand-dot">.</span></span>
        </Link>
        <div className="auth-intro-copy">
          <p className="eyebrow-light"><span /> Личный кабинет</p>
          <h1>Учиться<br />в своём <em>ритме.</em></h1>
          <p>Все занятия, материалы, задания и общение с преподавателем — в одном спокойном пространстве.</p>
        </div>
        <div className="intro-orbit orbit-one" />
        <div className="intro-orbit orbit-two" />
        <div className="intro-card">
          <span className="online-dot" /> Следующее занятие<br /><strong>Сегодня · 18:00</strong>
        </div>
        <p className="auth-footer">Lingua platform · 2026</p>
      </section>

      <section className="auth-panel">
        <div className="auth-panel-inner">
          <div className="auth-language">RU <span>/</span> EN</div>
          <p className="eyebrow">Добро пожаловать</p>
          <h2>Войти в кабинет</h2>
          <p className="auth-description">Введите данные, которые прислал вам преподаватель. Роль учётной записи определяет система.</p>

          <form onSubmit={handleSubmit} className="login-form">
            <label>
              Электронная почта
              <input autoComplete="email" name="email" placeholder="example@mail.ru" type="email" required />
            </label>
            <label>
              Пароль
              <span className="password-field">
                <input autoComplete="current-password" name="password" placeholder="Введите пароль" type={showPassword ? "text" : "password"} required />
                <button aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"} onClick={() => setShowPassword(!showPassword)} type="button">{showPassword ? "Скрыть" : "Показать"}</button>
              </span>
            </label>
            <div className="form-row">
              <label className="remember"><input type="checkbox" /> <span>Запомнить меня</span></label>
              <button className="plain-button" type="button">Не помню пароль</button>
            </div>
            <button className="primary-button login-button" disabled={isSubmitting} type="submit">{isSubmitting ? "Входим..." : <>Войти в кабинет <span>→</span></>}</button>
            {loginError && <p className="auth-error" role="alert">{loginError}</p>}
          </form>
          <p className="auth-help">Нет доступа? Напишите своему преподавателю — он создаст учётную запись.</p>
          <p className="demo-notice">Роль аккаунта определяется на сервере. Ученик не может войти в кабинет преподавателя, даже если выберет эту роль в форме.</p>
        </div>
      </section>
    </main>
  );
}
