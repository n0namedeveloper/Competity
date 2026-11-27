const API_KEY = import.meta.env.VITE_API_KEY as string | undefined;

export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (API_KEY) {
    headers.set('X-API-Key', API_KEY);
  }
  return fetch(input, { ...init, headers });
}
