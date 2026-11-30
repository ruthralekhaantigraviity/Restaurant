/**
 * Robust Image Helper for FoodNest Customer App
 * Ensures food images always display reliably across mobile devices, LAN QR scanners, and production.
 */

// Category and keyword-matched fallback food images (high-speed, CDN optimized)
const FALLBACK_CATEGORY_IMAGES = {
    pizza: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=400&q=80',
    burger: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=400&q=80',
    sandwich: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=400&q=80',
    biryani: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=400&q=80',
    rice: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=400&q=80',
    dosa: 'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?auto=format&fit=crop&w=400&q=80',
    idli: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=400&q=80',
    idily: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=400&q=80',
    noodles: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=400&q=80',
    pasta: 'https://images.unsplash.com/photo-1551183053-bf91a1d81141?auto=format&fit=crop&w=400&q=80',
    beverage: 'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=400&q=80',
    drink: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=400&q=80',
    coffee: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=400&q=80',
    tea: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=400&q=80',
    dessert: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=400&q=80',
    cake: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=400&q=80',
    chicken: 'https://images.unsplash.com/photo-1606728035253-49e8a23146de?auto=format&fit=crop&w=400&q=80',
    meat: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=400&q=80',
    salad: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=400&q=80',
    meal: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=400&q=80',
    curry: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=400&q=80',
    bread: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=400&q=80',
    roti: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?auto=format&fit=crop&w=400&q=80',
    default: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=400&q=80'
};

/**
 * Returns a category or name matched appetizing fallback food image URL
 */
export const getFallbackFoodImage = (itemOrName) => {
    let lookup = '';
    if (typeof itemOrName === 'string') {
        lookup = itemOrName.toLowerCase();
    } else if (itemOrName && typeof itemOrName === 'object') {
        lookup = `${itemOrName.name || ''} ${itemOrName.category || ''} ${itemOrName.cuisine || ''}`.toLowerCase();
    }

    for (const [key, url] of Object.entries(FALLBACK_CATEGORY_IMAGES)) {
        if (key !== 'default' && lookup.includes(key)) {
            return url;
        }
    }
    return FALLBACK_CATEGORY_IMAGES.default;
};

/**
 * Resolves a dish or item image, fixing localhost issues on mobile and handling relative paths
 */
export const getItemImage = (item) => {
    if (!item) return getFallbackFoodImage('default');

    let imgUrl = typeof item === 'string'
        ? item.trim()
        : (item.image || item.img || item.imageUrl || item.picture || '').trim();

    if (!imgUrl || imgUrl === 'null' || imgUrl === 'undefined') {
        return getFallbackFoodImage(item);
    }

    // Reject HTML search URLs (e.g. Bing or Google Search page links)
    if (imgUrl.includes('.html') || imgUrl.includes('/images/search?') || imgUrl.includes('bing.com/images/search')) {
        return getFallbackFoodImage(item);
    }

    // Base64 Data URL is completely self-contained
    if (imgUrl.startsWith('data:image')) {
        return imgUrl;
    }

    // Resolve Backend API Host dynamically
    const currentHost = typeof window !== 'undefined' && window.location ? window.location.hostname : 'localhost';
    const isLocalDev = currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost.startsWith('192.168.') || currentHost.startsWith('10.');
    const backendBase = isLocalDev ? `http://${currentHost}:5000` : 'https://restaurant-1-7400.onrender.com';

    // 1. Mobile LAN fix: If the database stored "http://localhost:5000" or "http://127.0.0.1:5000",
    // on a mobile phone that refers to the phone itself. Replace with the actual LAN host.
    if (imgUrl.includes('localhost:5000') || imgUrl.includes('127.0.0.1:5000')) {
        return imgUrl
            .replace('http://localhost:5000', backendBase)
            .replace('http://127.0.0.1:5000', backendBase);
    }

    // 2. Relative upload path: prepend backend host
    if (imgUrl.startsWith('/uploads') || imgUrl.startsWith('uploads/')) {
        const cleanPath = imgUrl.startsWith('/') ? imgUrl : `/${imgUrl}`;
        return `${backendBase}${cleanPath}`;
    }

    // 3. Absolute HTTP/HTTPS URLs
    if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://')) {
        return imgUrl;
    }

    // 4. Other relative paths
    if (imgUrl.startsWith('/')) {
        return `${backendBase}${imgUrl}`;
    }

    return getFallbackFoodImage(item);
};
