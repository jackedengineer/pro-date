import { useCallback, useEffect, useState } from 'react';

import { errorText } from '../../api/error-text';

/** Loads once on mount, ignoring a reply that arrives after unmount, and again on `refresh`. */
export function useLoad<T, Initial = T>(
  load: () => Promise<T>,
  initial: Initial | (() => Initial),
  fallback: string,
) {
  const [data, setData] = useState<T | Initial>(initial);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const run = useCallback(
    (isActive: () => boolean) => {
      const finish = (apply: () => void) => {
        if (!isActive()) return;
        apply();
        setIsLoading(false);
      };
      return load().then(
        (loaded) => finish(() => setData(loaded)),
        (error: unknown) => finish(() => setLoadError(errorText(error, fallback))),
      );
    },
    [fallback, load],
  );

  useEffect(() => {
    let isActive = true;
    void run(() => isActive);

    return () => {
      isActive = false;
    };
  }, [run]);

  const refresh = useCallback(() => {
    setLoadError(null);
    setIsLoading(true);
    return run(() => true);
  }, [run]);

  return { data, isLoading, loadError, refresh, setData };
}
