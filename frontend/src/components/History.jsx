import { percent } from "../lib/lab";

export default function History({ readings, current, onSelect, onClear }) {
  if (readings.length === 0) return null;
  return (
    <section aria-labelledby="history-h" className="glass-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 id="history-h" className="font-display font-bold text-base">
          Recent readings <span className="font-normal text-muted text-sm">· saved in this browser</span>
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted font-mono">
            {readings.length} {readings.length === 1 ? "entry" : "entries"}
          </span>
          {onClear && (
            <button type="button" onClick={onClear} aria-label="Clear reading history" className="text-xs font-semibold text-muted underline underline-offset-2 hover:text-on-desk">
              Clear history
            </button>
          )}
        </div>
      </div>
      <ul className="flex gap-2.5 overflow-x-auto pb-1 history-scroll" data-lenis-prevent>
        {readings.map((r) => {
          const active = current?.id === r.id;
          return (
            <li key={r.id} className="flex-none">
              <button
                type="button"
                onClick={() => onSelect(r)}
                aria-pressed={active}
                aria-label={`Reading ${r.digit}, ${percent(r.confidence, 0)} confidence, from ${r.source || "unknown source"}`}
                className={`w-[86px] rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                  active ? "border-ink bg-ink/15" : "border-rule bg-paper/40 hover:border-rule-dim"
                }`}
              >
                <span className="block font-display font-bold text-3xl leading-none gradient-text">{r.digit}</span>
                <span className="block mt-1 text-[11px] font-mono text-muted">{percent(r.confidence, 0)}</span>
                <span className="block text-[10px] text-muted truncate">{r.source}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
