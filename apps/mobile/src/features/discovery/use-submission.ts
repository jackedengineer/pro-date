import { useRef, useState } from 'react';

import { errorText } from '../../api/error-text';

/** Runs one action at a time, with its busy flag and the message to show when it fails. */
export function useSubmission(fallback: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State updates land after a fast second tap; the ref does not.
  const running = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure: unknown) {
      setError(errorText(failure, fallback));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}
