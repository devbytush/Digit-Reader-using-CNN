import useModelInfo from "../lib/useModelInfo";

export default function Footer() {
  const info = useModelInfo();
  const evaluation = info?.evaluation;

  return (
    <footer className="mt-20 pb-10">
      <div className="glass-card p-5 flex flex-col gap-3 text-sm" data-testid="model-card">
        <h2 className="font-display font-bold text-base">Model card</h2>
        {info ? (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div><dt className="text-muted text-xs">Parameters</dt><dd className="font-mono font-semibold">{info.total_params.toLocaleString()}</dd></div>
            <div><dt className="text-muted text-xs">Layers</dt><dd className="font-mono font-semibold">{info.layers.length}</dd></div>
            {evaluation && (
              <>
                <div><dt className="text-muted text-xs">Test accuracy</dt><dd className="font-mono font-semibold">{(evaluation.accuracy * 100).toFixed(2)}%</dd></div>
                <div><dt className="text-muted text-xs">Test images</dt><dd className="font-mono font-semibold">{evaluation.samples.toLocaleString()}</dd></div>
              </>
            )}
          </dl>
        ) : (
          <p className="text-muted">Model details appear when the API is reachable.</p>
        )}
        <p className="text-xs text-muted max-w-3xl">
          Accuracy is measured on clean 28×28 MNIST test digits. Photos are harder; the Lab shows how preprocessing
          handles them. Confidence is a score, not a guarantee of correctness. Handwriting you read here is processed
          in memory and not stored; reading history stays in your browser.
        </p>
      </div>
      <p className="mt-5 text-center text-xs text-muted">
        React · GSAP · Lenis · Three.js · FastAPI · TensorFlow
      </p>
    </footer>
  );
}
