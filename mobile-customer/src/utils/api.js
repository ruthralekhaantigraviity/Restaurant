import axios from 'axios';
import { Capacitor } from '@capacitor/core';

export const PROD_API_URL = 'https://restaurant-1-7400.onrender.com/api';

export const getApiBaseUrl = () => {
  if (typeof window !== 'undefined') {
    if (Capacitor.isNativePlatform() || window.location.protocol === 'capacitor:' || window.location.protocol === 'ionic:') {
      return PROD_API_URL;
    }
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.')) {
      return `http://${host}:5000/api`;
    }
  }
  return PROD_API_URL;
};

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl();
  try {
    const stored = JSON.parse(localStorage.getItem('mobile_customer_user') || 'null');
    const token = stored?.token || localStorage.getItem('mobile_customer_token');
    if (token) {
      config.headers.Authorization = `Bearer ${String(token).replace(/^Bearer\s+/i, '').trim()}`;
    }
  } catch (_) {}
  return config;
});

export const resolveImageUrl = (img) => {
  if (!img || typeof img !== 'string') return null;
  const trimmed = img.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
  if (trimmed.startsWith('data:image') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const base = getApiBaseUrl().replace(/\/api$/, '');
  return `${base}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
};

export default api;
