import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { checkHealth, convertImage } from "./api";
import Footer from "./components/Footer";
import Header from "./components/Header";
import { clearHistory, loadHistory, saveHistory } from "./lib/history";
import { gsap, prefersReducedMotion, scrollToY, startSmoothScroll } from "./lib/smooth";
import Studio from "./views/Studio";

// Heavy views are separate chunks: visitors who only read digits never download them (or three.js scenes).
const Lab = lazy(() => import("./views/Lab"));
const Learn = lazy(() => import("./views/Learn"));
const Network = lazy(() => import("./views/Network"));

const VIEWS = { "#/lab": "lab", "#/learn": "learn", "#/network": "network" };
const TITLES = {
  lab: "Preprocessing Lab · Digit Reader",
  learn: "Learning Mode · Digit Reader",
  network: "3D Network · Digit Reader",
};
const currentView = () => VIEWS[window.location.hash] ?? "read";
const DIGIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export default function App() {
  const [apiStatus, setApiStatus] = useState("checking");
  const [mode, setMode] = useState("draw");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState(() => loadHistory());
  const [error, setError] = useState(null);
  const [view, setView] = useState(currentView);
  const mainRef = useRef(null);
  const pageRef = useRef(null);

  useEffect(() => {
    const onHash = () => setView(currentView());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => startSmoothScroll(), []);

  // New page: set the title, return to the top, and fade the page's marked blocks in.
  useEffect(() => {
    document.title = TITLES[view] ?? "Digit Reader";
    scrollToY(0, { immediate: true });
    if (prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      gsap.from("[data-reveal]", { y: 26, opacity: 0, duration: 0.75, stagger: 0.1, ease: "power3.out", delay: 0.05 });
    }, pageRef);
    return () => ctx.revert();
  }, [view]);

  // History stays in this browser only (digits and confidences, never images).
  useEffect(() => { saveHistory(history); }, [history]);
  const handleClearHistory = useCallback(() => { clearHistory(); setHistory([]); }, []);

  useEffect(() => { checkHealth().then((ok) => setApiStatus(ok ? "connected" : "offline")); }, []);
  const recheck = useCallback(() => {
    setApiStatus("checking");
    checkHealth().then((ok) => setApiStatus(ok ? "connected" : "offline"));
  }, []);

  const handleRecognize = useCallback(async (canvas, source) => {
    setLoading(true);
    setError(null);
    try {
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), source === "Drawing" ? "image/png" : "image/jpeg", 0.92),
      );
      const t0 = performance.now();
      const data = await convertImage(blob, { includeInput: true });
      const ms = Math.round(performance.now() - t0);
      const reading = {
        id: Date.now(),
        digit: data.digit,
        text: data.text,
        word: data.word || DIGIT_WORDS[data.digit] || String(data.digit),
        confidence: data.confidence,
        top_predictions: data.top_predictions,
        warnings: data.warnings || [],
        source,
        ms,
        // Held in memory for the result card and 3D view only; saveHistory strips it before persisting.
        model_input: data.model_input,
      };
      setResult(reading);
      setHistory((prev) => [reading, ...prev].slice(0, 12));
      setApiStatus("connected");
    } catch (err) {
      setError(err.message);
      if (err.status >= 500 || !err.status) setApiStatus("offline");
    } finally {
      setLoading(false);
    }
  }, []);

  const fallback = <div className="pt-32 text-muted text-sm" role="status">Loading…</div>;

  return (
    <div className="min-h-screen">
      <div className="aurora" aria-hidden="true"><div className="aurora-grid" /></div>
      <button
        type="button"
        onClick={() => mainRef.current?.focus()}
        className="sr-only-focusable fixed top-3 left-3 z-[60] btn btn-primary"
      >
        Skip to content
      </button>
      <Header view={view} apiStatus={apiStatus} onRecheck={recheck} />
      <main id="main" ref={mainRef} tabIndex={-1} className="outline-none max-w-6xl mx-auto px-4 sm:px-6">
        <div ref={pageRef}>
          {view === "read" && (
            <Studio
              mode={mode} onModeChange={setMode} onRecognize={handleRecognize} loading={loading}
              result={result} error={error} history={history} onSelect={setResult} onClear={handleClearHistory}
            />
          )}
          <Suspense fallback={fallback}>
            {view === "lab" && <Lab />}
            {view === "learn" && <Learn />}
            {view === "network" && <Network />}
          </Suspense>
        </div>
        <Footer />
      </main>
    </div>
  );
}
