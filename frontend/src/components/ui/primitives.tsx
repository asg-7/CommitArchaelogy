"use client";

import { AlertCircle, Inbox, Loader2, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  useEffect,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import {
  drawerRightVariants,
  fadeSettleVariants,
  INSTANT_TRANSITION,
} from "@/lib/motion";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const BUTTON_VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "ca-btn-primary",
  secondary: "ca-btn-secondary",
  ghost: "ca-btn-ghost",
  danger: "ca-btn-destructive",
};

const BUTTON_SIZE_STYLE: Record<ButtonSize, CSSProperties> = {
  sm: { minHeight: "34px", padding: "6px 12px", fontSize: "0.8125rem" },
  md: { minHeight: "40px", padding: "8px 16px", fontSize: "0.875rem" },
  lg: { minHeight: "44px", padding: "10px 18px", fontSize: "0.9375rem" },
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  style,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`ca-btn ${BUTTON_VARIANT_CLASS[variant]} ${className}`.trim()}
      style={{ ...BUTTON_SIZE_STYLE[size], ...style }}
      {...rest}
    >
      {loading && (
        <Loader2
          size={15}
          aria-hidden="true"
          style={{ animation: "spin 1s linear infinite", flexShrink: 0 }}
        />
      )}
      {children}
      {loading && variant === "primary" && (
        <span className="ca-btn-shimmer-bar" aria-hidden="true" />
      )}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const ICON_BUTTON_SIZE_STYLE: Record<ButtonSize, CSSProperties> = {
  sm: { minHeight: "32px", width: "32px", padding: 0 },
  md: { minHeight: "38px", width: "38px", padding: 0 },
  lg: { minHeight: "44px", width: "44px", padding: 0 },
};

export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className = "",
  style,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={rest.title ?? label}
      className={`ca-btn ${BUTTON_VARIANT_CLASS[variant]} ${className}`.trim()}
      style={{ ...ICON_BUTTON_SIZE_STYLE[size], ...style }}
      {...rest}
    >
      {children}
    </button>
  );
}

export type PanelVariant = "flat" | "elevated";

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: PanelVariant;
}

export function Panel({
  variant = "flat",
  className = "",
  style,
  children,
  ...rest
}: PanelProps) {
  return (
    <div
      className={`ca-panel ${
        variant === "elevated" ? "ca-panel-elevated" : ""
      } ${className}`.trim()}
      style={style}
      {...rest}
    >
      {children}
    </div>
  );
}

export type BadgeTone = "neutral" | "success" | "history" | "graph" | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const BADGE_TONE_STYLE: Record<BadgeTone, CSSProperties> = {
  neutral: {
    background: "var(--surface-elevated)",
    borderColor: "var(--border-hairline)",
    color: "var(--text-secondary)",
  },
  success: {
    background: "var(--verdigris-soft)",
    borderColor: "var(--verdigris-border)",
    color: "var(--verdigris)",
  },
  history: {
    background: "var(--ochre-soft)",
    borderColor: "var(--ochre-border)",
    color: "var(--ochre)",
  },
  graph: {
    background: "var(--accent-graph-soft)",
    borderColor: "var(--accent-graph-border)",
    color: "var(--accent-graph)",
  },
  danger: {
    background: "var(--madder-soft)",
    borderColor: "var(--madder-border)",
    color: "var(--madder)",
  },
};

export function Badge({
  tone = "neutral",
  className = "",
  style,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`ca-badge ${className}`.trim()}
      style={{ ...BADGE_TONE_STYLE[tone], ...style }}
      {...rest}
    >
      {children}
    </span>
  );
}

export type StateNoticeVariant = "loading" | "empty" | "error";

export interface StateNoticeProps {
  variant: StateNoticeVariant;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function StateNotice({
  variant,
  title,
  description,
  action,
  className = "",
  style,
}: StateNoticeProps) {
  const isError = variant === "error";
  const isLoading = variant === "loading";

  const icon = isLoading ? (
    <Loader2
      size={18}
      aria-hidden="true"
      style={{
        color: "var(--text-secondary)",
        animation: "spin 1s linear infinite",
        flexShrink: 0,
      }}
    />
  ) : isError ? (
    <AlertCircle
      size={18}
      aria-hidden="true"
      style={{ color: "var(--madder)", flexShrink: 0 }}
    />
  ) : (
    <Inbox
      size={18}
      aria-hidden="true"
      style={{ color: "var(--text-muted)", flexShrink: 0 }}
    />
  );

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className={`ca-panel ${isError ? "ca-error-shake" : ""} ${className}`.trim()}
      style={{
        padding: "var(--space-6)",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: "var(--space-2)",
        borderColor: isError ? "var(--madder-border)" : "var(--border-hairline)",
        background: isError ? "var(--madder-soft)" : "var(--bg-panel)",
        ...style,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
        {icon}
        <span
          style={{
            fontFamily: "var(--font-sans)",
            fontWeight: 600,
            fontSize: "0.9375rem",
            color: isError ? "var(--madder)" : "var(--text-primary)",
          }}
        >
          {title}
        </span>
      </div>
      {description && (
        <p
          style={{
            margin: 0,
            fontSize: "0.875rem",
            color: "var(--text-secondary)",
            lineHeight: 1.5,
          }}
        >
          {description}
        </p>
      )}
      {action && <div style={{ marginTop: "var(--space-2)" }}>{action}</div>}
    </div>
  );
}

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  width?: string;
  ariaLabel?: string;
  children: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  width = "min(540px, 100vw)",
  ariaLabel,
  children,
}: DrawerProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const instant = prefersReducedMotion ? INSTANT_TRANSITION : undefined;

  return (
    <AnimatePresence>
      {open && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <motion.div
            aria-hidden="true"
            onClick={onClose}
            variants={fadeSettleVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={instant}
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(11, 10, 9, 0.72)",
              backdropFilter: "blur(3px)",
            }}
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel ?? title ?? "Details drawer"}
            variants={drawerRightVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={instant}
            style={{
              position: "relative",
              zIndex: 1,
              width,
              height: "100%",
              background: "var(--surface-overlay)",
              borderLeft: "1px solid var(--border-strong)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {(title || subtitle) && (
              <header
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "var(--space-3)",
                  padding: "var(--space-4) var(--space-6)",
                  borderBottom: "1px solid var(--border-hairline)",
                  flexShrink: 0,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  {title && (
                    <h2
                      className="h3-title"
                      style={{
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p
                      className="mono"
                      style={{
                        margin: "4px 0 0",
                        fontSize: "0.75rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      {subtitle}
                    </p>
                  )}
                </div>
                <IconButton label="Close drawer" size="sm" onClick={onClose}>
                  <X size={16} aria-hidden="true" />
                </IconButton>
              </header>
            )}
            <div
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "var(--space-6)",
              }}
            >
              {children}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
