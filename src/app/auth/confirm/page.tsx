import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Подтверждение приглашения — Lingua",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type Parameters = Record<string, string | string[] | undefined>;

export default async function ConfirmInvitation({ searchParams }: { searchParams: Promise<Parameters> }) {
  const params = await searchParams;
  const tokenHash = params.token_hash;
  const type = params.type;
  const studentId = params.student_id;
  if (typeof tokenHash !== "string" || !tokenHash || tokenHash.length > 512 || (type !== "invite" && type !== "recovery") || (studentId !== undefined && typeof studentId !== "string")) {
    redirect("/?error=link");
  }

  if (studentId) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    // Reopening the same invitation must not redeem its token for a second time
    // when this browser already has the invited person's authenticated session.
    if (user?.id === studentId) redirect("/auth/set-password");
  }

  return <main className="auth-page">
    <section className="auth-intro">
      <div className="brand brand-light"><span className="brand-mark">L</span><span>Lingua<span className="brand-dot">.</span></span></div>
      <div className="auth-intro-copy"><p className="eyebrow-light"><span /> Личный кабинет</p><h1>Всё готово<br /> к занятиям.</h1><p>Подтвердите переход, чтобы открыть свой кабинет и задать пароль.</p></div>
      <p className="auth-footer">Lingua platform · 2026</p>
    </section>
    <section className="auth-panel"><div className="auth-panel-inner">
      <p className="eyebrow">{type === "invite" ? "Приглашение ученика" : "Восстановление доступа"}</p>
      <h2>{type === "invite" ? "Добро пожаловать" : "Вернёмся к занятиям"}</h2>
      <p className="auth-description">Нажмите кнопку, затем придумайте пароль для своего кабинета. Предварительный просмотр ссылки не активирует приглашение.</p>
      <form action="/auth/callback" className="login-form" method="post">
        <input name="token_hash" type="hidden" value={tokenHash} />
        <input name="type" type="hidden" value={type} />
        {studentId && <input name="student_id" type="hidden" value={studentId} />}
        <button className="primary-button login-button" type="submit">Продолжить в кабинет <span aria-hidden="true">→</span></button>
      </form>
      <p className="auth-help">Ссылка предназначена только её получателю. Если здесь открыт другой аккаунт, после подтверждения он сменится на аккаунт получателя.</p>
    </div></section>
  </main>;
}
