"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";

import { MagneticButton } from "@/components/motion/MagneticButton";

export function MarketingNav({ onIndexClick }: { onIndexClick?: () => void }) {
  const mobileDialogRef = useRef<HTMLDialogElement | null>(null);

  const openMenu = () => mobileDialogRef.current?.showModal();
  const closeMenu = () => mobileDialogRef.current?.close();

  return (
    <header
      style={{
        borderBottom: "1px solid var(--line)",
        background: "var(--soil-0)",
        position: "relative",
        zIndex: 30,
      }}
    >
      <div
        className="ca-container"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          paddingBlock: "16px",
        }}
      >
        <Link
          href="/"
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 800,
            fontSize: "1.2rem",
            letterSpacing: "-0.025em",
            textDecoration: "none",
            color: "var(--bone)",
          }}
        >
          Commit Archaeology
        </Link>

        {/* Desktop Links */}
        <nav
          aria-label="Primary navigation"
          className="ca-desktop-nav"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "24px",
            fontSize: "1rem",
          }}
        >
          <Link href="/how-it-works" style={{ textDecoration: "none", color: "var(--dust)" }}>
            How it works
          </Link>
          <Link href="/limits" style={{ textDecoration: "none", color: "var(--dust)" }}>
            Limits
          </Link>
          <a
            href="https://github.com/asg-7/CommitArchaelogy"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none", color: "var(--dust)" }}
          >
            GitHub
          </a>
          {onIndexClick ? (
            <MagneticButton
              type="button"
              onClick={onIndexClick}
              cursorLabel="Paste a repo"
            >
              Index a repo
            </MagneticButton>
          ) : (
            <Link href="/#try-repo" className="ca-btn ca-btn-primary">
              Index a repo
            </Link>
          )}
        </nav>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={openMenu}
          aria-label="Open navigation menu"
          className="ca-mobile-menu-btn ca-btn ca-btn-secondary"
          style={{ minWidth: "44px", padding: "8px" }}
        >
          <Menu size={18} strokeWidth={1.5} />
        </button>
      </div>

      <dialog
        ref={mobileDialogRef}
        aria-label="Navigation menu"
        style={{
          width: "min(360px, 92vw)",
          padding: "20px",
          background: "var(--soil-2)",
          color: "var(--bone)",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius-control)",
          margin: "12vh auto auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
          <span style={{ fontFamily: "var(--font-display)", fontWeight: 800 }}>Commit Archaeology</span>
          <button
            type="button"
            onClick={closeMenu}
            aria-label="Close navigation menu"
            className="ca-btn ca-btn-secondary"
            style={{ minWidth: "44px", padding: "8px" }}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <div style={{ display: "grid", gap: "14px", fontSize: "1rem" }}>
          <Link href="/how-it-works" onClick={closeMenu} style={{ textDecoration: "none", paddingBlock: "6px" }}>
            How it works
          </Link>
          <Link href="/limits" onClick={closeMenu} style={{ textDecoration: "none", paddingBlock: "6px" }}>
            Limits
          </Link>
          <a
            href="https://github.com/asg-7/CommitArchaelogy"
            target="_blank"
            rel="noreferrer"
            onClick={closeMenu}
            style={{ textDecoration: "none", paddingBlock: "6px" }}
          >
            GitHub
          </a>
          <Link href="/#try-repo" onClick={closeMenu} className="ca-btn ca-btn-primary">
            Index a repo
          </Link>
        </div>
      </dialog>

      <style jsx global>{`
        .ca-mobile-menu-btn {
          display: none;
        }
        @media (max-width: 760px) {
          .ca-desktop-nav {
            display: none !important;
          }
          .ca-mobile-menu-btn {
            display: inline-flex !important;
          }
        }
      `}</style>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer
      style={{
        borderTop: "1px solid var(--line)",
        paddingBlock: "36px",
        background: "var(--soil-0)",
      }}
    >
      <div
        className="ca-container"
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "18px",
          fontSize: "0.875rem",
          color: "var(--silt)",
        }}
      >
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, color: "var(--dust)" }}>
          Commit Archaeology
        </span>
        <nav aria-label="Footer navigation" style={{ display: "flex", flexWrap: "wrap", gap: "20px" }}>
          <Link href="/how-it-works" style={{ textDecoration: "none", color: "var(--dust)" }}>
            How it works
          </Link>
          <Link href="/limits" style={{ textDecoration: "none", color: "var(--dust)" }}>
            Limits
          </Link>
          <a
            href="https://github.com/asg-7/CommitArchaelogy"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none", color: "var(--dust)" }}
          >
            GitHub repo
          </a>
          <Link href="/limits#removal" style={{ textDecoration: "none", color: "var(--dust)" }}>
            Request removal
          </Link>
          <Link href="/limits#privacy" style={{ textDecoration: "none", color: "var(--dust)" }}>
            Privacy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
