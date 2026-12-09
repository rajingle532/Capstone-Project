import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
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
    const isAuthRoute = reqUrl.includes('/auth/login') || reqUrl.includes('/auth/register');
    if (error?.response?.status === 401 && !isAuthRoute) {
      const tabToken = sessionStorage.getItem('token');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
      if (!tabToken || localStorage.getItem('token') === tabToken) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
      }
    }
    return Promise.reject(error);
  }
);

export default api;
