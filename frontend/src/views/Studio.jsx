import { useEffect, useRef } from "react";
import History from "../components/History";
import InputSection from "../components/InputSection";
import ResultSection from "../components/ResultSection";
import useModelInfo from "../lib/useModelInfo";
import { ScrollTrigger, gsap, prefersReducedMotion, scrollToY } from "../lib/smooth";
import PixelSculpture from "../scene/PixelSculpture";

const TOUR = [
  ["#/lab", "Preprocessing Lab", "Follow a photo through every real stage before the model sees it, and compare two pipelines on the same image."],
  ["#/network", "3D Network", "Fly through the real network in 3D. Every layer shows the actual activations your digit produced."],
  ["#/learn", "Learning Mode", "Recompute a convolution and a pooling step yourself, and watch them match the model's own numbers."],
];

export default function Studio({ mode, onModeChange, onRecognize, loading, result, error, history, onSelect, onClear }) {
  const info = useModelInfo();
  const rootRef = useRef(null);

  // Cards below the fold fade up as they scroll into view (skipped entirely for reduced motion).
  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      const items = gsap.utils.toArray("[data-scroll-reveal]");
      gsap.set(items, { opacity: 0, y: 32 });
      ScrollTrigger.batch(items, {
        start: "top 90%",
        once: true,
        onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.8, stagger: 0.1, ease: "power3.out", overwrite: true }),
      });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  const goToStudio = () => {
    const el = document.getElementById("studio");
    if (el) scrollToY(el.getBoundingClientRect().top + window.scrollY - 96);
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-10">
      <section className="grid lg:grid-cols-[1.05fr_1fr] gap-8 items-center pt-28 sm:pt-32" aria-labelledby="hero-h">
        <div data-reveal>
          <p className="inline-flex items-center gap-2 glass-card !rounded-full px-3.5 py-1.5 text-xs font-semibold text-muted">
            <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-ink to-violet" aria-hidden="true" />
            Interactive CNN lab
          </p>
          <h1 id="hero-h" className="mt-5 font-display font-bold text-5xl sm:text-6xl leading-[1.04] tracking-tight">
            Read handwriting.
            <br />
            <span className="gradient-text">See exactly how.</span>
          </h1>
          <p className="mt-5 text-lg text-muted max-w-xl leading-relaxed">
            Draw, snap or upload a digit. A small convolutional network reads it, and every step it took stays open to
            inspect, in 3D and with the real numbers.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button type="button" onClick={goToStudio} className="btn btn-primary px-6 py-3 text-base">Start reading</button>
            <a href="#/network" className="btn px-6 py-3 text-base">Explore the network</a>
          </div>
          {info && (
            <ul className="mt-7 flex flex-wrap gap-2 text-xs font-mono text-muted" aria-label="Model facts">
              <li className="glass-card !rounded-full px-3 py-1.5">{info.total_params.toLocaleString()} parameters</li>
              {info.evaluation && <li className="glass-card !rounded-full px-3 py-1.5">{(info.evaluation.accuracy * 100).toFixed(2)}% on {info.evaluation.samples.toLocaleString()} MNIST test digits</li>}
            </ul>
          )}
        </div>

        <div data-reveal className="glass-panel overflow-hidden aspect-[4/3] sm:aspect-[16/11] lg:aspect-[5/4]">
          <PixelSculpture values={result?.model_input ?? null} className="absolute inset-0" />
        </div>
      </section>

      <div id="studio" className="grid lg:grid-cols-2 gap-6 items-start scroll-mt-24" data-reveal>
        <InputSection mode={mode} onModeChange={onModeChange} onRecognize={onRecognize} loading={loading} />
        <ResultSection result={result} loading={loading} error={error} />
      </div>

      <div data-reveal>
        <History readings={history} current={result} onSelect={onSelect} onClear={onClear} />
      </div>

      <section aria-labelledby="tour-h" className="flex flex-col gap-4">
        <h2 id="tour-h" className="font-display font-bold text-2xl tracking-tight" data-scroll-reveal>Look under the hood</h2>
        <div className="grid md:grid-cols-3 gap-4">
          {TOUR.map(([href, title, text]) => (
            <a key={href} href={href} data-scroll-reveal className="glass-card p-5 flex flex-col gap-2 hover:border-ink/60 transition-colors group">
              <span className="font-display font-bold text-lg">{title}</span>
              <span className="text-sm text-muted leading-relaxed">{text}</span>
              <span className="mt-auto pt-2 text-sm font-semibold text-ink group-hover:translate-x-1 transition-transform">Open →</span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
