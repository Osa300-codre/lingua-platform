"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

const subscribeToTimeZone = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverTimeZone = () => "Europe/Moscow";
export function useLocalTimeZone() {
  return useSyncExternalStore(subscribeToTimeZone, browserTimeZone, serverTimeZone);
}

export type Feedback = { kind: "success" | "error" | "info"; text: string } | null;

export function useDashboardActions() {
  const router = useRouter();
  const [pendingAction, setPendingAction] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const inFlight = useRef(false);
  const runAction = useCallback(async <T extends { error: string | null }>(name: string, action: () => Promise<T>, success?: string): Promise<T | null> => {
    if (inFlight.current) return null;
    if (!navigator.onLine) {
      setFeedback({ kind: "error", text: "Нет подключения к интернету. Проверьте сеть и повторите действие." });
      return null;
    }
    inFlight.current = true;
    setPendingAction(name);
    setFeedback(null);
    try {
      const result = await action();
      if (result.error) {
        setFeedback({ kind: "error", text: result.error });
        return null;
      }
      if (success) setFeedback({ kind: "success", text: success });
      router.refresh();
      return result;
    } catch {
      setFeedback({ kind: "error", text: "Не удалось выполнить действие. Проверьте соединение. Если ошибка повторится, обновите страницу и войдите заново." });
      return null;
    } finally {
      inFlight.current = false;
      setPendingAction("");
    }
  }, [router]);
  return { pendingAction, feedback, setFeedback, runAction };
}

// Refresh only visible tabs, and never interrupt an in-flight mutation.
// This also renews the short-lived private file links without a full page reload.
export function useLiveRefresh(enabled: boolean, busy: boolean) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (!busy && navigator.onLine && document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, enabled ? 20_000 : 240_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [enabled, busy, router]);
}
