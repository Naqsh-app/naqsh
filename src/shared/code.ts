/** Files that the Run button knows. */
export const runnable = (path: string): boolean => /\.(py|c|cpp|cc|cxx|js|mjs|cjs|ts|go|java|rs|sh)$/i.test(path)
