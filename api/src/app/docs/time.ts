/** Server timestamps: always written with `toISOString`, so the sync filter compares them as strings safely. */
export const isoAt = (ms: number): string => new Date(ms).toISOString();

/** The earliest timestamp: the cursor of an empty event, and the base of a `put` that becomes a patch. */
export const EPOCH = isoAt(0);
