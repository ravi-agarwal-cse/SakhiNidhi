import { io } from 'socket.io-client';

const ACCESS_TOKEN_KEY = 'sakhinidhi_access_token';
const REFRESH_TOKEN_KEY = 'sakhinidhi_refresh_token';
const apiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export const isApiConfigured = Boolean(apiBaseUrl);

function storage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function saveTokens(data) {
  const store = storage();
  if (!store || typeof data?.accessToken !== 'string' || typeof data?.refreshToken !== 'string') {
    throw new Error('The API did not return a valid session.');
  }
  store.setItem(ACCESS_TOKEN_KEY, data.accessToken);
  store.setItem(REFRESH_TOKEN_KEY, data.refreshToken);
}

export function getAccessToken() {
  return storage()?.getItem(ACCESS_TOKEN_KEY) || null;
}

export function hasApiSession() {
  return Boolean(getAccessToken() || storage()?.getItem(REFRESH_TOKEN_KEY));
}

function getRefreshToken() {
  return storage()?.getItem(REFRESH_TOKEN_KEY) || null;
}

export function clearApiSession() {
  const store = storage();
  store?.removeItem(ACCESS_TOKEN_KEY);
  store?.removeItem(REFRESH_TOKEN_KEY);
  store?.removeItem('sakhinidhi_sync_token');
}

function getErrorMessage(data, status) {
  return typeof data?.error === 'string' ? data.error : `API request failed (${status}).`;
}

async function parseResponse(response) {
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(getErrorMessage(data, response.status)), { status: response.status });
  return data;
}

function isPublicAuthPath(path) {
  return [
    '/api/auth/login',
    '/api/auth/register/group',
    '/api/auth/refresh',
    '/api/auth/logout'
  ].includes(path);
}

async function refreshSession() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) throw new Error('Your session has expired. Sign in again.');
  const response = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken })
  });
  const data = await parseResponse(response);
  saveTokens(data);
  return data.accessToken;
}

export async function apiRequest(path, options = {}) {
  if (!isApiConfigured) throw new Error('API is not configured. Set VITE_API_BASE_URL.');
  const request = async (token) => fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  let response = await request(getAccessToken());
  if (response.status === 401 && !isPublicAuthPath(path)) {
    try {
      response = await request(await refreshSession());
    } catch (error) {
      clearApiSession();
      throw error;
    }
  }
  return parseResponse(response);
}

export async function loginGroup(credentials) {
  const data = await apiRequest('/api/auth/login', { method: 'POST', body: credentials });
  saveTokens(data);
  return data;
}

export async function registerGroup(details) {
  const data = await apiRequest('/api/auth/register/group', { method: 'POST', body: details });
  saveTokens(data);
  return data;
}

export async function updateOwnCredential(currentCredential, newCredential) {
  await apiRequest('/api/auth/credentials', {
    method: 'PUT',
    body: { currentCredential, newCredential }
  });
  clearApiSession();
  storage()?.removeItem('sakhinidhi_financial_key');
}

export async function updateGroupPin(currentPin, newPin) {
  await apiRequest('/api/auth/group-pin', {
    method: 'PUT',
    body: { currentPin, newPin }
  });
  clearApiSession();
  storage()?.removeItem('sakhinidhi_financial_key');
}

export function resetUserCredential(userId, newCredential) {
  return apiRequest(`/api/auth/users/${encodeURIComponent(String(userId))}/credentials`, {
    method: 'PUT',
    body: { newCredential }
  });
}

export async function logoutApiSession() {
  const refreshToken = getRefreshToken();
  try {
    if (refreshToken && isApiConfigured) {
      const response = await fetch(`${apiBaseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken })
      });
      await parseResponse(response);
    }
  } finally {
    clearApiSession();
  }
}

export function subscribeApiChanges(onChange) {
  if (!isApiConfigured || !getAccessToken()) return () => {};
  const socket = io(apiBaseUrl, {
    auth: (callback) => callback({ token: getAccessToken() }),
    reconnection: true,
    transports: ['websocket', 'polling']
  });
  socket.on('sync:changed', onChange);
  socket.on('connect', onChange);
  return () => socket.disconnect();
}
