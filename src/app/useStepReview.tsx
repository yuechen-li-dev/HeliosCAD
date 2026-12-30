import { lazy, Suspense, useRef, useState } from 'react';

const StepReview = lazy(() => import('../viewport/StepReview'));
type Decision = 'close' | 'import' | 'single';

// Preserve the quick editable route for small exchange files. Inspection owns
// a disposable worker and never changes the current document or draft history.
export function useStepReview() {
  const [file, setFile] = useState<File>();
  const decision = useRef<((value: Decision) => void) | undefined>(undefined);
  function review(source: File): Promise<Decision> {
    if (source.size < 8 * 1024 * 1024) return Promise.resolve('import');
    return new Promise((resolve) => {
      decision.current = resolve;
      setFile(source);
    });
  }
  function finish(value: Decision) {
    setFile(undefined);
    decision.current?.(value);
    decision.current = undefined;
  }
  return {
    review,
    dialog: file && (
      <Suspense fallback={<div className="app-loading">Preparing STEP viewer…</div>}>
        <StepReview file={file} finish={finish} />
      </Suspense>
    )
  };
}
