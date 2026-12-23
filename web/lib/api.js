class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, body, { signal } = {}) {
  const isForm = body instanceof FormData;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check your connection.');
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  throw new ApiError(
    response.status,
    data?.error?.code ?? 'UNKNOWN',
    data?.error?.message ?? 'The server did not respond. Try again.',
  );
}

export const api = {
  get: (path, options) => request('GET', path, undefined, options),
  post: (path, body, options) => request('POST', path, body, options),
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
};
