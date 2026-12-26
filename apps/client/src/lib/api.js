// apps/client/src/lib/api.js

const DEFAULT_ERROR_MESSAGE = 'A apărut o eroare la procesarea cererii.';
const NETWORK_ERROR_MESSAGE = 'Nu ne-am putut conecta la server. Încearcă din nou.';

export class ApiError extends Error {
  constructor(message, { status = 0, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function buildUrl(path, params) {
  if (!params || typeof params !== 'object') {
    return path;
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const query = searchParams.toString();
  if (!query) {
    return path;
  }
  return path.includes('?') ? `${path}&${query}` : `${path}?${query}`;
}

export async function apiRequest(
  path,
  { method = 'GET', body, params, signal, headers, credentials } = {},
) {
  const url = buildUrl(path, params);
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const isAdminPath = typeof path === 'string' && path.startsWith('/api/admin');

  const requestHeaders = { ...headers };
  let requestBody;

  if (body !== undefined && body !== null) {
    if (isFormData) {
      requestBody = body;
      delete requestHeaders['Content-Type'];
    } else if (typeof body === 'string') {
      requestBody = body;
      if (!requestHeaders['Content-Type']) {
        requestHeaders['Content-Type'] = 'application/json';
      }
    } else {
      requestBody = JSON.stringify(body);
      if (!requestHeaders['Content-Type']) {
        requestHeaders['Content-Type'] = 'application/json';
      }
    }
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal,
      credentials: credentials ?? (isAdminPath ? 'include' : 'same-origin'),
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(NETWORK_ERROR_MESSAGE, { status: 0 });
  }

  const contentType = response.headers.get('content-type') || '';
  let data = null;

  if (response.status !== 204) {
    if (contentType.includes('application/json')) {
      data = await response.json().catch(() => null);
    } else {
      const text = await response.text().catch(() => '');
      data = text ? { message: text } : null;
    }
  }

  if (!response.ok) {
    const message =
      (typeof data?.error === 'string' && data.error.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      DEFAULT_ERROR_MESSAGE;
    throw new ApiError(message, { status: response.status, data });
  }

  return data;
}

export function apiGet(path, options = {}) {
  return apiRequest(path, { ...options, method: 'GET' });
}

export function apiPost(path, body, options = {}) {
  return apiRequest(path, { ...options, method: 'POST', body });
}

export function apiPatch(path, body, options = {}) {
  return apiRequest(path, { ...options, method: 'PATCH', body });
}

export function apiDelete(path, options = {}) {
  return apiRequest(path, { ...options, method: 'DELETE' });
}

export function apiUpload(path, formData, options = {}) {
  return apiRequest(path, { ...options, method: options.method || 'POST', body: formData });
}
