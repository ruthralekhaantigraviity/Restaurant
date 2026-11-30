import { createContext, useContext, useState, useEffect } from 'react';
import api from '../utils/axiosInstance';

const defaultCustomerAuthContext = {
    customer: null,
    setCustomer: () => { },
    login: async () => ({ success: false, message: 'Initializing auth...' }),
    logout: () => { },
    api: null,
};

const CustomerAuthContext = createContext(defaultCustomerAuthContext);

export const useCustomerAuth = () => {
    const context = useContext(CustomerAuthContext);
    return context || defaultCustomerAuthContext;
};

export const CustomerAuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const storedUser = localStorage.getItem('restosys_customer_user');
        if (storedUser) {
            try {
                setUser(JSON.parse(storedUser));
            } catch (e) {
                localStorage.removeItem('restosys_customer_user');
            }
        }
        setLoading(false);
    }, []);

    const login = async (email, password) => {
        try {
            const { data } = await api.post('/auth/login', { email, password, loginType: 'customer' });
            setUser(data);
            if (data?.token) localStorage.setItem('token', data.token);
            localStorage.setItem('restosys_customer_user', JSON.stringify(data));
            return { success: true, data };
        } catch (error) {
            const errorMsg = error.response?.data?.message || 'Login failed';
            if (!error.response || error.response.status !== 401) {
                console.error('Login error:', errorMsg);
            }
            return { success: false, message: errorMsg };
        }
    };

    const register = async (name, email, password, roleName, phoneNumber) => {
        try {
            const { data } = await api.post('/auth/register', { name, email, password, phoneNumber, roleName: 'Customer', loginType: 'customer' });
            setUser(data);
            if (data?.token) localStorage.setItem('token', data.token);
            localStorage.setItem('restosys_customer_user', JSON.stringify(data));
            localStorage.removeItem('restosys_cart');
            localStorage.removeItem('restosys_wishlist');
            localStorage.removeItem('customerWalletBalance');
            localStorage.removeItem('customerReservations');
            return { success: true, data };
        } catch (error) {
            console.error('Register error:', error.response?.data || error.message);
            return { success: false, message: error.response?.data?.message || 'Registration failed' };
        }
    };

    const logout = () => {
        try {
            api.post('/auth/logout').catch(() => { });
        } catch (_) { }
        setUser(null);
        localStorage.removeItem('token');
        localStorage.removeItem('restosys_customer_user');
        localStorage.removeItem('restosys_cart');
        localStorage.removeItem('restosys_wishlist');
        localStorage.removeItem('customerWalletBalance');
        localStorage.removeItem('customerWalletTransactions');
        localStorage.removeItem('customerReservations');
        try {
            sessionStorage.removeItem('restosys_cust_orders_cache');
            sessionStorage.removeItem('restosys_reg_rests_cache');
            sessionStorage.removeItem('restosys_live_menu_cache');
            sessionStorage.removeItem('foodnest_menu_cache');
        } catch (_) { }
        window.location.href = '/customer/login';
    };

    return (
        <CustomerAuthContext.Provider value={{ user, login, register, logout, loading, api }}>
            {!loading && children}
        </CustomerAuthContext.Provider>
    );
};
