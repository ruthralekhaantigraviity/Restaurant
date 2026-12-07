import axios from 'axios';
import { Capacitor } from '@capacitor/core';

export const PROD_API_URL = 'https://restaurant-1-7400.onrender.com/api';
export const LOCAL_LAN_API_URL = 'http://172.18.251.101:5000/api';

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
    if (typeof window !== 'undefined') {
        if (isLocalEnvironment()) {
            const staleFailover = sessionStorage.getItem('foodnest_api_failover');
            if (staleFailover && staleFailover.includes('onrender.com')) {
                sessionStorage.removeItem('foodnest_api_failover');
            }
            const staleCustom = localStorage.getItem('foodnest_api_url') || localStorage.getItem('restosys_api_url');
            if (staleCustom && (staleCustom.includes('onrender.com') || staleCustom.includes('172.18.'))) {
                localStorage.removeItem('foodnest_api_url');
                localStorage.removeItem('restosys_api_url');
            }
        } else {
            const failover = sessionStorage.getItem('foodnest_api_failover');
            if (failover) return failover;
        }

        const customUrl = localStorage.getItem('foodnest_api_url') || localStorage.getItem('restosys_api_url');
        if (customUrl) return customUrl;
    }

    if (isNativeMobileApp()) {
        return PROD_API_URL;
    }

    if (isLocalEnvironment()) {
        if (typeof window !== 'undefined' && window.location && window.location.hostname && window.location.hostname !== '0.0.0.0') {
            return `http://${window.location.hostname}:5000/api`;
        }
        return 'http://localhost:5000/api';
    }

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
    timeout: 20000,
    withCredentials: true,
    headers: {
        'Content-Type': 'application/json',
    },
});

api.interceptors.request.use(
    (config) => {
        config.baseURL = getApiUrl();
        let token = null;
        try {
            const staffUser = JSON.parse(localStorage.getItem('restosys_staff_user'));
            if (staffUser?.token && staffUser.token !== 'undefined' && staffUser.token !== 'null') {
                token = staffUser.token;
            }
        } catch (e) { }
        if (!token) {
            const rawToken = localStorage.getItem('token');
            if (rawToken && rawToken !== 'undefined' && rawToken !== 'null') {
                token = rawToken;
            }
        }
        if (token) {
            const cleanToken = String(token).replace(/^Bearer\s+/i, '').trim();
            if (cleanToken && cleanToken !== 'undefined' && cleanToken !== 'null' && cleanToken.length > 20) {
                if (config.headers && typeof config.headers.set === 'function') {
                    config.headers.set('Authorization', `Bearer ${cleanToken}`);
                } else {
                    config.headers = config.headers || {};
                    config.headers.Authorization = `Bearer ${cleanToken}`;
                }
            }
        }
        if (config.headers && typeof config.headers.set === 'function') {
            config.headers.set('x-staff-portal', 'true');
        } else {
            config.headers = config.headers || {};
            config.headers['x-staff-portal'] = 'true';
        }
        return config;
    },
    (error) => Promise.reject(error)
);

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const config = error?.config;
        if (isNativeMobileApp() && !error.response && config && !config._retriedAlternateServer) {
            config._retriedAlternateServer = true;
            const currentBase = config.baseURL || getApiUrl();
            const alternateUrl = currentBase.includes('onrender.com') ? LOCAL_LAN_API_URL : PROD_API_URL;
            try {
                sessionStorage.setItem('foodnest_api_failover', alternateUrl);
                config.baseURL = alternateUrl;
                return await api.request(config);
            } catch (_) { }
        }
        return Promise.reject(error);
    }
);

export default api;
