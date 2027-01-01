import { io } from 'socket.io-client';
import { deleteSecret, getSecret, saveSecret } from './secureStorage';

const apiBaseUrl = String(process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/+$/, '');
const ACCESS_TOKEN_KEY = 'auth_access_token';
const REFRESH_TOKEN_KEY = 'auth_refresh_token';

export const isApiConfigured = Boolean(apiBaseUrl);

async function saveTokens(data) {
  if (typeof data?.accessToken !== 'string' || typeof data?.refreshToken !== 'string') {
    throw new Error('The API did not return a valid session.');
  }
  await saveSecret(ACCESS_TOKEN_KEY, data.accessToken);
  await saveSecret(REFRESH_TOKEN_KEY, data.refreshToken);
}

export async function getAccessToken() {
  return getSecret(ACCESS_TOKEN_KEY);
}

export async function hasApiSession() {
  const [accessToken, refreshToken] = await Promise.all([
    getSecret(ACCESS_TOKEN_KEY),
    getSecret(REFRESH_TOKEN_KEY)
  ]);
  return Boolean(accessToken || refreshToken);
}

export async function clearApiSession() {
  await Promise.all([deleteSecret(ACCESS_TOKEN_KEY), deleteSecret(REFRESH_TOKEN_KEY)]);
}

async function parseResponse(response) {
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(
      new Error(typeof data?.error === 'string' ? data.error : `API request failed (${response.status}).`),
      { status: response.status }
    );
  }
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
  const refreshToken = await getSecret(REFRESH_TOKEN_KEY);
  if (!refreshToken) throw new Error('Your session has expired. Sign in again.');
  const response = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken })
  });
  const data = await parseResponse(response);
  await saveTokens(data);
  return data.accessToken;
}

export async function apiRequest(path, options = {}) {
  if (!isApiConfigured) throw new Error('API is not configured. Set EXPO_PUBLIC_API_BASE_URL.');
  const request = async (token) => fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  let response = await request(await getAccessToken());
  if (response.status === 401 && !isPublicAuthPath(path)) {
    try {
      response = await request(await refreshSession());
    } catch (error) {
      await clearApiSession();
      throw error;
    }
  }
  return parseResponse(response);
}

export async function loginGroup(credentials) {
  const data = await apiRequest('/api/auth/login', { method: 'POST', body: credentials });
  await saveTokens(data);
  return data;
}

export async function registerGroup(details) {
  const data = await apiRequest('/api/auth/register/group', { method: 'POST', body: details });
  await saveTokens(data);
  return data;
}

export async function updateOwnCredential(currentCredential, newCredential) {
  await apiRequest('/api/auth/credentials', {
    method: 'PUT',
    body: { currentCredential, newCredential }
  });
  await Promise.all([clearApiSession(), deleteSecret('financial_key')]);
}

export async function updateGroupPin(currentPin, newPin) {
  await apiRequest('/api/auth/group-pin', {
    method: 'PUT',
    body: { currentPin, newPin }
  });
  await Promise.all([clearApiSession(), deleteSecret('financial_key')]);
}

export function resetUserCredential(userId, newCredential) {
  return apiRequest(`/api/auth/users/${encodeURIComponent(String(userId))}/credentials`, {
    method: 'PUT',
    body: { newCredential }
  });
}

export async function logoutApiSession() {
  const refreshToken = await getSecret(REFRESH_TOKEN_KEY);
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
    await clearApiSession();
  }
}

export async function subscribeApiChanges(onChange) {
  if (!isApiConfigured) return () => {};
  const token = await getAccessToken();
  if (!token) return () => {};
  const socket = io(apiBaseUrl, {
    auth: (callback) => {
      getAccessToken()
        .then((currentToken) => callback({ token: currentToken }))
        .catch((error) => {
          console.warn('Unable to refresh the realtime auth token.', error.message);
          callback({ token: null });
        });
    },
    reconnection: true,
    transports: ['websocket', 'polling']
  });
  socket.on('sync:changed', onChange);
  socket.on('connect', onChange);
  return () => socket.disconnect();
}
