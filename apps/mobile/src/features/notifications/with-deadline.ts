/** Settles with `work`, or with what `expire` returns or throws once `ms` have passed. */
export async function withDeadline<T>(work: Promise<T>, ms: number, expire: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    return await Promise.race([work, deadline.then(expire)]);
  } finally {
    clearTimeout(timer);
  }
}
