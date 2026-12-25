"use client";

import { AlertCircle, Check, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type ToastTone = "info" | "success" | "error";

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

/**
 * Global toast viewport: enters from the bottom edge, auto-dismisses,
 * and shakes once (subtle 2px) when tone === "error".
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = "info", durationMs = 3200) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        dismiss(id);
      }, durationMs);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: "fixed",
          bottom: "20px",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 120,
          display: "grid",
          gap: "8px",
          width: "min(420px, calc(100vw - 32px))",
          pointerEvents: "none",
        }}
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const borderColor =
              t.tone === "error"
                ? "var(--madder)"
                : t.tone === "success"
                ? "var(--verdigris)"
                : "var(--line-strong)";
            const iconColor =
              t.tone === "error"
                ? "var(--madder)"
                : t.tone === "success"
                ? "var(--verdigris)"
                : "var(--dust)";

            return (
              <motion.div
                key={t.id}
                role={t.tone === "error" ? "alert" : "status"}
                initial={{ opacity: 0, y: 18, scale: 0.98 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  x: t.tone === "error" ? [0, -2, 2, -1, 0] : 0,
                }}
                exit={{ opacity: 0, y: 12, scale: 0.98 }}
                transition={{
                  duration: 0.22,
                  ease: [0.16, 1, 0.3, 1],
                  x: { duration: 0.28, ease: "easeOut" },
                }}
                style={{
                  pointerEvents: "auto",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  padding: "10px 14px",
                  background: "var(--soil-2)",
                  border: `1px solid ${borderColor}`,
                  borderRadius: "var(--radius-control)",
                  color: "var(--bone)",
                  fontSize: "0.875rem",
                  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.45)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                  <span style={{ color: iconColor, display: "inline-flex", flexShrink: 0 }}>
                    {t.tone === "error" ? (
                      <AlertCircle size={15} strokeWidth={1.75} />
                    ) : t.tone === "success" ? (
                      <Check size={15} strokeWidth={1.75} />
                    ) : (
                      <Info size={15} strokeWidth={1.75} />
                    )}
                  </span>
                  <span style={{ overflowWrap: "anywhere" }}>{t.message}</span>
                </span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: "4px",
                    color: "var(--silt)",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    borderRadius: "var(--radius-data)",
                  }}
                >
                  <X size={14} strokeWidth={1.5} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
