import { useState } from 'react';

import { errorText } from '../../api/error-text';

/**
 * Runs one save at a time and keeps the reason the last one failed. A successful save leaves
 * `isSaving` on, because the step is about to be replaced; call `setIsSaving` when it is not.
 */
export function useStepSave(fallback: string) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (run: () => Promise<void>) => {
    if (isSaving) return;
    setErrorMessage(null);
    setIsSaving(true);

    try {
      await run();
    } catch (error: unknown) {
      setErrorMessage(errorText(error, fallback));
      setIsSaving(false);
    }
  };

  return { errorMessage, isSaving, save, setErrorMessage, setIsSaving };
}
