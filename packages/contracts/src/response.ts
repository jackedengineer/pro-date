import { z } from 'zod';

/** A reply that carries one payload. */
export const dataResponse = <T extends z.ZodType>(data: T) =>
  z.object({ data, requestId: z.uuid() });

/** One page of a list, with the cursor that fetches the next one. */
export const pageResponse = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.array(item).max(20), nextCursor: z.string().nullable(), requestId: z.uuid() });
