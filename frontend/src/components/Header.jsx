import { useEffect, useRef, useState } from "react";
import { gsap, prefersReducedMotion } from "../lib/smooth";
import { readTheme, toggleTheme } from "../lib/theme";

const LINKS = [
  ["read", "#/", "Studio"],
  ["lab", "#/lab", "Lab"],
  ["network", "#/network", "Network"],
  ["learn", "#/learn", "Learn"],
];

const STATUS = {
  connected: { dot: "bg-emerald-400", text: "Connected" },
  checking: { dot: "bg-amber animate-pulse-soft", text: "Connecting" },
  offline: { dot: "bg-stamp", text: "Offline" },
};

function ThemeIcon({ theme }) {
  return theme === "dark" ? (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

export default function Header({ view = "read", apiStatus, onRecheck }) {
  const [theme, setTheme] = useState(readTheme);
  const ref = useRef(null);
  const status = STATUS[apiStatus] ?? STATUS.checking;

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const tween = gsap.from(ref.current, { y: -24, opacity: 0, duration: 0.8, ease: "power3.out" });
    return () => tween.kill();
  }, []);

  return (
    <header ref={ref} className="fixed top-0 inset-x-0 z-50 pt-[max(0.75rem,env(safe-area-inset-top))] px-3 sm:px-6">
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
        <a
          href="#/"
          className="glass-nav flex items-center gap-2.5 pl-3 pr-3 sm:pr-4 py-2 font-display font-bold tracking-wide max-[379px]:hidden"
        >
          <span className="grid place-items-center w-7 h-7 rounded-full bg-gradient-to-br from-ink to-violet text-paper" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 4h14M7 4v6a5 5 0 0 0 10 0V4M12 15v5" />
            </svg>
          </span>
          <span className="sr-only sm:not-sr-only whitespace-nowrap">Digit Reader</span>
        </a>

        <nav aria-label="Views" className="glass-nav flex items-center gap-0.5 p-1 text-[12px] sm:text-[13px] font-semibold">
          {LINKS.map(([id, href, label]) => (
            <a
              key={id}
              href={href}
              aria-current={view === id ? "page" : undefined}
              className={`px-2 min-[400px]:px-2.5 sm:px-3.5 py-1.5 rounded-full transition-colors ${
                view === id
                  ? "bg-gradient-to-r from-ink to-violet text-paper"
                  : "text-muted hover:text-on-desk hover:bg-on-desk/10"
              }`}
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheme(toggleTheme())}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="glass-nav grid place-items-center w-10 h-10 text-muted hover:text-on-desk transition-colors"
          >
            <ThemeIcon theme={theme} />
          </button>
          <button
            type="button"
            onClick={onRecheck}
            disabled={apiStatus === "connected"}
            aria-label={`API status: ${status.text}`}
            className="glass-nav hidden sm:flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-muted"
          >
            <span className={`w-2 h-2 rounded-full ${status.dot}`} />
            {status.text}
          </button>
        </div>
      </div>
    </header>
  );
}
