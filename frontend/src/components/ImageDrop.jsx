import { useState } from "react";

/** Accessible file chooser + drop target. The real <input> is visually hidden but keyboard-focusable. */
export default function ImageDrop({ id, testId, onFile, title = "Choose a photo of one handwritten digit" }) {
  const [dragging, setDragging] = useState(false);
  return (
    <label
      htmlFor={id}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); onFile(e.dataTransfer.files?.[0]); }}
      className={`cursor-pointer rounded border-2 border-dashed px-4 py-6 text-center text-sm transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 ${
        dragging ? "border-ink bg-ink/5" : "border-rule hover:border-ink/50"
      }`}
    >
      <span className="font-semibold">{title}</span>
      <span className="block text-muted text-xs mt-1">or drop it here · PNG, JPEG or WebP, up to 10 MB</span>
      <input
        id={id}
        type="file"
        accept="image/*"
        className="sr-only"
        data-testid={testId}
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
      />
    </label>
  );
}
