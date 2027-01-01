const defaultGroup = {
  id: 1,
  shgCode: '123456',
  name: 'Sakhi Group',
  village: 'Ranchi',
  meetingDay: 'Thursday',
  weeklySaving: 100,
  interestRate: 2,
  lateFine: 10,
  maxLoanMultiple: 3
};

const defaultLoginResult = {
  accessToken: 'test-access-token',
  refreshToken: 'test-refresh-token',
  group: defaultGroup,
  role: 'treasurer',
  financialKey: 'test-financial-key'
};

export const apiMockState = {
  hasSession: true,
  records: [],
  pushed: [],
  pushError: null,
  pullError: null,
  loginError: null,
  onPush: null,
  serverTime: '2026-12-09T00:00:00.000Z',
  loginResult: { ...defaultLoginResult },
  registerResult: { ...defaultLoginResult, role: 'president' },
  loginArgs: null,
  requests: [],
  roster: [],
  credentials: []
};

export function resetApiMock() {
  apiMockState.hasSession = true;
  apiMockState.records = [];
  apiMockState.pushed = [];
  apiMockState.pushError = null;
  apiMockState.pullError = null;
  apiMockState.loginError = null;
  apiMockState.onPush = null;
  apiMockState.serverTime = '2026-12-09T00:00:00.000Z';
  apiMockState.loginResult = { ...defaultLoginResult };
  apiMockState.registerResult = { ...defaultLoginResult, role: 'president' };
  apiMockState.loginArgs = null;
  apiMockState.requests = [];
  apiMockState.roster = [];
  apiMockState.credentials = [];
}

function throwIfConfigured(error) {
  if (!error) return;
  if (error instanceof Error) throw error;
  throw Object.assign(new Error(error.message || 'API request failed.'), {
    status: error.status || 500
  });
}

export async function apiRequest(path, options = {}) {
  apiMockState.requests.push({ path, options });
  if (path === '/api/sync/push') {
    throwIfConfigured(apiMockState.pushError);
    const records = options.body.records;
    await apiMockState.onPush?.(records);
    apiMockState.pushed.push(...records.map((record) => ({
      ...record,
      table_name: record.tableName,
      sync_id: record.syncId,
      group_id: 1,
      updated_at: apiMockState.serverTime
    })));
    return {
      records: records.map((record) => ({ tableName: record.tableName, updatedAt: apiMockState.serverTime })),
      serverTime: apiMockState.serverTime
    };
  }
  if (path.startsWith('/api/sync/pull')) {
    throwIfConfigured(apiMockState.pullError);
    return { records: apiMockState.records, serverTime: apiMockState.serverTime };
  }
  if (path === '/api/sync/roster') return { members: apiMockState.roster };
  if (path === '/api/auth/users' && options.method === 'POST') {
    apiMockState.credentials.push(options.body);
    return { ...options.body, id: `user-${apiMockState.credentials.length}` };
  }
  if (path === '/api/auth/users') return { credentials: apiMockState.credentials };
  return null;
}

export async function loginGroup(credentials) {
  apiMockState.loginArgs = credentials;
  throwIfConfigured(apiMockState.loginError);
  apiMockState.hasSession = true;
  return {
    ...apiMockState.loginResult,
    accessToken: apiMockState.loginResult.accessToken || 'test-access-token',
    refreshToken: apiMockState.loginResult.refreshToken || 'test-refresh-token'
  };
}

export async function registerGroup(details) {
  apiMockState.loginArgs = details;
  apiMockState.hasSession = true;
  return {
    ...apiMockState.registerResult,
    accessToken: apiMockState.registerResult.accessToken || 'test-access-token',
    refreshToken: apiMockState.registerResult.refreshToken || 'test-refresh-token'
  };
}

export function getAccessToken() {
  return apiMockState.hasSession ? 'test-access-token' : null;
}

export function hasApiSession() {
  return apiMockState.hasSession;
}

export function clearApiSession() {
  apiMockState.hasSession = false;
}

export async function logoutApiSession() {
  apiMockState.hasSession = false;
}

export function subscribeApiChanges() {
  return () => {};
}

export const isApiConfigured = true;
