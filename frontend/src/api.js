import axios from 'axios';

const RAW_API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').trim();
const API_BASE_URL = RAW_API_BASE === '/api' ? '/api' : RAW_API_BASE.replace(/\/+$/, '');
const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('/api/')) {
    return API_ORIGIN ? `${API_ORIGIN}${url}` : url;
  }
  return url;
}

const api = axios.create({
  baseURL: API_BASE_URL,
});

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('token') || localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl = error?.config?.url || '';
    const isAuthRoute = reqUrl.includes('/auth/login') || reqUrl.includes('/auth/register') || reqUrl.includes('/auth/reset-password');
    const status = error?.response?.status;
    if ((status === 401 || (status === 403 && /suspended|deactivated/i.test(error?.response?.data?.message || ''))) && !isAuthRoute) {
      const tabToken = sessionStorage.getItem('token');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
      if (!tabToken || localStorage.getItem('token') === tabToken) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('bytemed:auth-revoked'));
      }
    }
    return Promise.reject(error);
  }
);

export default api;
