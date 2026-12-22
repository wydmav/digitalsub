// Strictly in-memory token store — tokens are NEVER written to localStorage or sessionStorage.
let clientBearerToken: string | null = null;
let adminBearerToken: string | null = null;

export function setClientToken(token: string | null): void {
  clientBearerToken = token;
}

export function getClientToken(): string | null {
  return clientBearerToken;
}

export function setAdminToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminToken(): string | null {
  return adminBearerToken;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token: string | null = null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected server response.' };
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const clientApi = {
  get: <T>(path: string) => requestJson<T>(`/api/client${path}`, { method: 'GET' }, clientBearerToken),
  post: <T>(path: string, body: unknown) =>
    requestJson<T>(`/api/client${path}`, { method: 'POST', body: JSON.stringify(body) }, clientBearerToken),
  put: <T>(path: string, body: unknown) =>
    requestJson<T>(`/api/client${path}`, { method: 'PUT', body: JSON.stringify(body) }, clientBearerToken),
  delete: <T>(path: string) =>
    requestJson<T>(`/api/client${path}`, { method: 'DELETE' }, clientBearerToken),
  async fetchBlobUrl(path: string): Promise<{ url: string; contentType: string }> {
    const res = await fetch(`/api/client${path}`, {
      headers: clientBearerToken ? { Authorization: `Bearer ${clientBearerToken}` } : {},
    });
    if (!res.ok) {
      throw new Error('Unable to load private document.');
    }
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), contentType: blob.type };
  },
  async downloadFile(path: string, fallbackFileName: string): Promise<void> {
    const res = await fetch(`/api/client${path}`, {
      headers: clientBearerToken ? { Authorization: `Bearer ${clientBearerToken}` } : {},
    });
    if (!res.ok) {
      throw new Error('Unable to download file.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
};

export const adminApi = {
  get: <T>(path: string) => requestJson<T>(`/api/admin${path}`, { method: 'GET' }, adminBearerToken),
  post: <T>(path: string, body: unknown) =>
    requestJson<T>(`/api/admin${path}`, { method: 'POST', body: JSON.stringify(body) }, adminBearerToken),
  put: <T>(path: string, body: unknown) =>
    requestJson<T>(`/api/admin${path}`, { method: 'PUT', body: JSON.stringify(body) }, adminBearerToken),
  patch: <T>(path: string, body: unknown) =>
    requestJson<T>(`/api/admin${path}`, { method: 'PATCH', body: JSON.stringify(body) }, adminBearerToken),
  delete: <T>(path: string) =>
    requestJson<T>(`/api/admin${path}`, { method: 'DELETE' }, adminBearerToken),
  async downloadFile(path: string, fallbackFileName: string): Promise<void> {
    const res = await fetch(`/api/admin${path}`, {
      headers: adminBearerToken ? { Authorization: `Bearer ${adminBearerToken}` } : {},
    });
    if (!res.ok) {
      throw new Error('Unable to download file.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  async fetchBlobUrl(path: string): Promise<{ url: string; contentType: string }> {
    const res = await fetch(`/api/admin${path}`, {
      headers: adminBearerToken ? { Authorization: `Bearer ${adminBearerToken}` } : {},
    });
    if (!res.ok) {
      throw new Error('Unable to preview file.');
    }
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), contentType: blob.type };
  },
};

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}
