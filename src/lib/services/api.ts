import axios from 'axios';
import Cookies from 'js-cookie';

const TOKEN_KEY = 'authToken';

const getStoredToken = (): string | null => {
  const cookieToken = Cookies.get(TOKEN_KEY);
  if (cookieToken) return cookieToken;
  return typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
};

const storeToken = (token: string) => {
  Cookies.set(TOKEN_KEY, token, { expires: 7, path: '/' });
  if (typeof window !== 'undefined') localStorage.setItem(TOKEN_KEY, token);
};

const removeStoredToken = () => {
  Cookies.remove(TOKEN_KEY, { path: '/' });
  if (typeof window !== 'undefined') localStorage.removeItem(TOKEN_KEY);
};

// Variáveis para controle de refresh token
let isRefreshing = false;
let failedQueue: any[] = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });

  failedQueue = [];
};

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL ? `${process.env.NEXT_PUBLIC_API_URL}/api` : 'http://localhost:8080/api',
});

api.interceptors.request.use(async (config) => {
  if (typeof window !== 'undefined') {
    const token = getStoredToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    // Verifica se o erro é 401 OU 403
    if (
      (error.response?.status === 401 || error.response?.status === 403) &&
      !originalRequest._retry &&
      !originalRequest.url.includes('/auth/login') &&
      !originalRequest.url.includes('/auth/refresh')
    ) {
      if (isRefreshing) {
        return new Promise(function (resolve, reject) {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers['Authorization'] = 'Bearer ' + token;
            return api(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const currentToken = getStoredToken();
        
        const refreshApi = axios.create({
            baseURL: api.defaults.baseURL,
        });

        const response = await refreshApi.post(
          '/auth/refresh',
          {}, 
          {
            headers: {
              Authorization: `Bearer ${currentToken}`,
            },
          }
        );

        if (response.data && response.data.token) {
          const newToken = response.data.token;
          
          storeToken(newToken);
          
          api.defaults.headers.common['Authorization'] = 'Bearer ' + newToken;
          
          processQueue(null, newToken);
          
          originalRequest.headers['Authorization'] = 'Bearer ' + newToken;
          return api(originalRequest);
        } else {
            throw new Error('Token não retornado no refresh');
        }
      } catch (refreshError) {
        processQueue(refreshError, null);
        removeStoredToken();
        if (typeof window !== 'undefined') {
          window.location.href = '/signin';
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;
