import { useRef } from "react";
import CameraView from "./CameraView";
import DrawingPad from "./DrawingPad";
import UploadView from "./UploadView";

const ICONS = {
  draw: "M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5zM2 2l7.6 7.6",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
};
const TABS = [["draw", "Draw"], ["camera", "Camera"], ["upload", "Upload"]];

export default function InputSection({ mode, onModeChange, onRecognize, loading }) {
  const tabRefs = useRef({});

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onKeyDown = (event) => {
    const i = TABS.findIndex(([id]) => id === mode);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = TABS[(next + TABS.length) % TABS.length][0];
    onModeChange(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <section className="glass-panel p-5 sm:p-6" aria-labelledby="input-h">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 id="input-h" className="font-display font-bold text-xl tracking-tight">Input</h2>
        <div role="tablist" aria-label="Input method" onKeyDown={onKeyDown} className="glass-nav flex p-1 text-[13px] font-semibold">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              ref={(el) => { tabRefs.current[id] = el; }}
              role="tab"
              id={`tab-${id}`}
              aria-selected={mode === id}
              aria-controls="input-panel"
              tabIndex={mode === id ? 0 : -1}
              type="button"
              onClick={() => onModeChange(id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full transition-colors ${
                mode === id ? "bg-gradient-to-r from-ink to-violet text-paper" : "text-muted hover:text-on-desk"
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={ICONS[id]} />
              </svg>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div role="tabpanel" id="input-panel" aria-labelledby={`tab-${mode}`} key={mode} className="animate-fade-in">
        {mode === "draw" && <DrawingPad onRecognize={onRecognize} loading={loading} />}
        {mode === "camera" && <CameraView onRecognize={onRecognize} loading={loading} />}
        {mode === "upload" && <UploadView onRecognize={onRecognize} loading={loading} />}
      </div>
    </section>
  );
}
