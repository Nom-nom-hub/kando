/** Resolve a lesson media path against the app base URL so relative-base builds work. */
export function resolveLearnMediaUrl(path: string, base: string = import.meta.env.BASE_URL): string {
  if (/^(?:[a-z]+:)?\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const relativePath = path.replace(/^\/+/, '');
  const normalizedBase = base === '' ? '/' : base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath}`;
}
