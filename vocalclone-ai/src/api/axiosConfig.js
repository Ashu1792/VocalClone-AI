import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api';
export const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

const API = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
});

// Attach JWT access token to every request
API.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise = null;

const clearAuthStorage = () => {
  localStorage.removeItem('token');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('user');
  window.dispatchEvent(new Event('auth:session-expired'));
};

// Handle 401 errors with automatic single-flight refresh token rotation
API.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const reqUrl = originalRequest?.url || '';

    const isAuthEndpoint =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/register') ||
      reqUrl.includes('/auth/logout') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/forgot-password') ||
      reqUrl.includes('/auth/verify-reset-code') ||
      reqUrl.includes('/auth/reset-password');

    if (status === 401 && !originalRequest?._retry && !isAuthEndpoint) {
      const storedRefresh = localStorage.getItem('refreshToken');
      if (storedRefresh) {
        originalRequest._retry = true;
        try {
          if (!refreshPromise) {
            refreshPromise = axios
              .post(`${API_BASE_URL}/auth/refresh`, { refreshToken: storedRefresh })
              .finally(() => {
                refreshPromise = null;
              });
          }
          const refreshRes = await refreshPromise;
          const { token, refreshToken, user } = refreshRes.data;
          localStorage.setItem('token', token);
          if (refreshToken) {
            localStorage.setItem('refreshToken', refreshToken);
          }
          if (user) {
            localStorage.setItem('user', JSON.stringify(user));
          }
          window.dispatchEvent(
            new CustomEvent('auth:token-refreshed', {
              detail: { token, refreshToken, user },
            })
          );
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return API(originalRequest);
        } catch {
          clearAuthStorage();
          return Promise.reject(error);
        }
      }

      clearAuthStorage();
    }

    if (Array.isArray(error.response?.data?.detail)) {
      error.response.data.detail = error.response.data.detail
        .map((item) => item?.msg || 'Invalid input')
        .join('; ');
    }

    return Promise.reject(error);
  }
);

// Authentication & Self-Service APIs
export const registerUser = (data) => API.post('/auth/register', data);
export const loginUser = (data) => API.post('/auth/login', data);
export const logoutUser = () => API.post('/auth/logout');
export const refreshAuthToken = (refreshToken) => API.post('/auth/refresh', { refreshToken });
export const forgotPassword = (email) => API.post('/auth/forgot-password', { email });
export const verifyResetCode = (email, code) => API.post('/auth/verify-reset-code', { email, code });
export const resetPassword = (data) => API.post('/auth/reset-password', data);
export const getMe = () => API.get('/auth/me');
export const updateProfile = (data) => API.put('/auth/profile', data);
export const changePassword = (data) => API.post('/auth/change-password', data);
export const getSessions = () => API.get('/auth/sessions');
export const revokeSession = (sessionId) => API.delete(`/auth/sessions/${sessionId}`);
export const revokeOtherSessions = () => API.post('/auth/sessions/revoke-others');
export const deleteMyAccount = (password) => API.delete('/auth/account', { data: { password } });
export const getUserPreferences = () => API.get('/auth/preferences');
export const updateUserPreferences = (prefs) => API.put('/auth/preferences', prefs);
export const getMySecurityEvents = (limit = 20) =>
  API.get('/auth/security-events', { params: { limit } });

// Admin User Management APIs (SQLite-backed)
export const getUsers = (params = {}) => API.get('/users', { params });
export const createUser = (data) => API.post('/users', data);
export const getUserDetail = (userId) => API.get(`/users/${userId}`);
export const updateUser = (userId, data) => API.patch(`/users/${userId}`, data);
export const resetUserPassword = (userId, new_password) =>
  API.post(`/users/${userId}/reset-password`, { new_password });
export const deleteUser = (userId) => API.delete(`/users/${userId}`);
export const getActivityLogs = (params = {}) => API.get('/users/logs/activity', { params });

// Audio APIs
export const uploadAudio = (file) => {
  const formData = new FormData();
  formData.append('file', file);
  return API.post('/audio/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
};

export const processAudio = (audioId) => API.post('/audio/process', { audioId }, { timeout: 60000 });

// Voice Profile APIs
export const cloneVoice = (processedAudioId, profileName = 'Personal Voice Profile', description = '') =>
  API.post('/voice/clone', { processedAudioId, profileName, description }, { timeout: 120000 });
export const trainVoice = ({ processedAudioIds, profileName = 'Personal Voice Profile', description = '' }) =>
  API.post('/voice/train', { processedAudioIds, profileName, description }, { timeout: 120000 });
export const retrainVoice = (voiceId, processedAudioIds) =>
  API.post(`/voice/profiles/${voiceId}/retrain`, { processedAudioIds }, { timeout: 120000 });
export const getVoiceProfiles = () => API.get('/voice/profiles');
export const getVoiceProfileDetail = (voiceId) => API.get(`/voice/profiles/${voiceId}`);
export const deleteVoiceProfile = (voiceId) => API.delete(`/voice/profiles/${voiceId}`);
export const renameVoiceProfile = (voiceId, profileName, description) =>
  API.patch(`/voice/profiles/${voiceId}`, {
    profileName,
    ...(description !== undefined ? { description } : {}),
  });

// Speech Generation APIs
export const generateSpeech = (text, voiceId, options = {}) =>
  API.post('/speech/generate', { text, voiceId, ...options }, { timeout: 120000 });
export const getAudioOutput = (audioId) => API.get(`/audio/output?audioId=${audioId}`);
export const getHistory = (params = {}) => API.get('/history', { params });
export const deleteHistoryItem = (speechId) => API.delete(`/history/${speechId}`);

// System, Analytics KPIs & Full SQLite Records Explorer
export const getMetrics = () => API.get('/metrics');
export const getDatabaseRecords = (params = {}) => API.get('/records', { params });

export default API;
