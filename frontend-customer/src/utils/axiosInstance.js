import axios from 'axios';
import { Capacitor } from '@capacitor/core';

export const PROD_API_URL = 'https://restaurant-1-7400.onrender.com/api';
export const LOCAL_LAN_API_URL = 'http://172.18.251.101:5000/api';

/**
 * Checks if running as a native mobile app (Capacitor Android/iOS)
 */
export const isNativeMobileApp = () => {
    if (typeof window === 'undefined') return false;
    return Boolean(
        Capacitor.isNativePlatform() ||
        window.Capacitor?.isNativePlatform?.() ||
        window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'ionic:' ||
        window.location.search.includes('mobile_app=true') ||
        localStorage.getItem('foodnest_force_mobile_app') === 'true'
    );
};

/**
 * Checks whether the current runtime is a local browser development environment.
 * IMPORTANT: Native mobile apps (Capacitor) run on Android where hostname is 'localhost',
 * but the mobile device itself does NOT run the backend, so isLocalEnvironment must be false for mobile apps!
 */
export const isLocalEnvironment = (hostname = '') => {
    if (isNativeMobileApp()) {
        return false;
    }
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV) {
        return true;
    }
    if (!hostname && typeof window !== 'undefined' && window.location) {
        hostname = window.location.hostname;
    }
    const host = String(hostname || '').toLowerCase();
    return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host.startsWith('192.168.') ||
        host.startsWith('10.') ||
        host.startsWith('172.16.') ||
        host.startsWith('172.17.') ||
        host.startsWith('172.18.') ||
        host.startsWith('172.19.') ||
        host.startsWith('172.20.') ||
        host.startsWith('172.21.') ||
        host.startsWith('172.22.') ||
        host.startsWith('172.23.') ||
        host.startsWith('172.24.') ||
        host.startsWith('172.25.') ||
        host.startsWith('172.26.') ||
        host.startsWith('172.27.') ||
        host.startsWith('172.28.') ||
        host.startsWith('172.29.') ||
        host.startsWith('172.30.') ||
        host.startsWith('172.31.') ||
        host.endsWith('.local')
    );
};

export const getApiUrl = () => {
    // 1. Explicit user preference stored in storage
    if (typeof window !== 'undefined') {
        if (isLocalEnvironment()) {
            const staleFailover = sessionStorage.getItem('foodnest_api_failover');
            if (staleFailover && staleFailover.includes('onrender.com')) {
                sessionStorage.removeItem('foodnest_api_failover');
            }
        } else {
            const failover = sessionStorage.getItem('foodnest_api_failover');
            if (failover) return failover;
        }

        const customUrl = localStorage.getItem('foodnest_api_url') || localStorage.getItem('restosys_api_url');
        if (customUrl) return customUrl;
    }

    // 2. Native Mobile App:
    // By default uses the live cloud backend (accessible from any phone on WiFi or mobile data).
    // Automatically fails over to LOCAL_LAN_API_URL or vice-versa on network failure.
    if (isNativeMobileApp()) {
        return PROD_API_URL;
    }

    // 3. Desktop / Web Local Development:
    if (isLocalEnvironment()) {
        if (typeof window !== 'undefined' && window.location && window.location.hostname && window.location.hostname !== '0.0.0.0') {
            return `http://${window.location.hostname}:5000/api`;
        }
        return 'http://localhost:5000/api';
    }

    // 4. Deployed web environment
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL) {
        let envUrl = String(import.meta.env.VITE_API_URL).trim();
        if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
            if (envUrl.endsWith('/')) envUrl = envUrl.slice(0, -1);
            if (!envUrl.endsWith('/api')) envUrl += '/api';
            return envUrl;
        }
    }

    return PROD_API_URL;
};

const api = axios.create({
    baseURL: getApiUrl(),
    timeout: 15000,
    withCredentials: true,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Request interceptor to attach Bearer token and ensure baseURL matches current dev/prod environment
api.interceptors.request.use(
    (config) => {
        config.baseURL = getApiUrl();
        let token = localStorage.getItem('token');
        if (!token) {
            try {
                const custUser = JSON.parse(localStorage.getItem('restosys_customer_user'));
                if (custUser?.token) token = custUser.token;
            } catch (e) { }
        }

        if (token) {
            config.headers = config.headers || {};
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response interceptor to handle automatic failover, cold-start retries, and unauthorized redirects
api.interceptors.response.use(
    (response) => response,
    async (error) => {
        if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
            return Promise.reject(error);
        }
        const config = error.config;
        const status = error.response ? error.response.status : 0;
        const isTimeout = error.code === 'ECONNABORTED' || (error.message && error.message.toLowerCase().includes('timeout'));
        const isNetworkDown = !error.response || error.code === 'ERR_NETWORK' || isTimeout;
        const isColdStart = status === 502 || status === 503 || status === 504 || isNetworkDown;

        // Auto failover only in native mobile app builds (never hijack local web dev localhost:5000 to Render)
        if (isNativeMobileApp() && config && (isNetworkDown || isTimeout) && !config._failoverAttempted) {
            config._failoverAttempted = true;
            const currentBase = config.baseURL || '';
            const alternateUrl = currentBase.includes('onrender.com') ? LOCAL_LAN_API_URL : PROD_API_URL;

            if (currentBase !== alternateUrl) {
                console.warn(`[Network Failover] Switching backend from ${currentBase} to ${alternateUrl}`);
                config.baseURL = alternateUrl;
                if (typeof window !== 'undefined' && window.sessionStorage) {
                    sessionStorage.setItem('foodnest_api_failover', alternateUrl);
                }
                return axios(config);
            }
        }

        // Exponential backoff retry on cold start
        if (config && isColdStart && (!config._retryCount || config._retryCount < 2)) {
            config._retryCount = (config._retryCount || 0) + 1;
            const backoffMs = Math.min(config._retryCount * 1200 + 800, 3000);
            await new Promise((resolve) => setTimeout(resolve, backoffMs));
            return api.request(config);
        }

        if (status === 401 && typeof window !== 'undefined') {
            const path = window.location.pathname;
            const isLoginRoute = path === '/login' || path === '/register' || path === '/customer/login' || path === '/customer/register';
            const isAuthEndpoint = config && config.url && (config.url.includes('/auth/login') || config.url.includes('/auth/register'));

            if (!isLoginRoute && !isAuthEndpoint) {
                localStorage.removeItem('restosys_customer_user');
                localStorage.removeItem('token');
                window.location.href = '/customer/login';
            }
        }

        return Promise.reject(error);
    }
);

export default api;
