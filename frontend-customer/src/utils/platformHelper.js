import { Capacitor } from '@capacitor/core';

/**
 * Checks if the current runtime environment is the mobile app (Capacitor Android/iOS)
 */
export const isMobileApp = () => {
    if (typeof window === 'undefined') return false;
    return Boolean(
        Capacitor.isNativePlatform() ||
        window.Capacitor?.isNativePlatform?.() ||
        window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'ionic:' ||
        (window.location.hostname === 'localhost' && window.Capacitor) ||
        window.location.search.includes('mobile_app=true') ||
        localStorage.getItem('foodnest_force_mobile_app') === 'true'
    );
};

export default isMobileApp;
