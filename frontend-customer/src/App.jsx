import { useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import CustomerProtectedRoute from './components/CustomerProtectedRoute';
import CustomerLayout from './layouts/CustomerLayout';
import ScrollToTop from './components/ScrollToTop';
import Explore from './pages/customer/Explore';
import Menu from './pages/customer/Menu';
import RestaurantDetails from './pages/customer/RestaurantDetails';
import Restaurants from './pages/customer/Restaurants';
import CustomerMenu from './pages/customer/CustomerMenu';
import CustomerDashboard from './pages/customer/CustomerDashboard';
import Checkout from './pages/customer/Checkout';
import Reservations from './pages/customer/Reservations';
import OrderTracking from './pages/customer/OrderTracking';
import OrderHistory from './pages/customer/OrderHistory';
import ReservationHistory from './pages/customer/ReservationHistory';
import CustomerOrderTracking from './pages/customer/CustomerOrderTracking';
import CustomerAuthPage from './pages/CustomerAuthPage';
import toast, { Toaster } from 'react-hot-toast';
import { isMobileApp } from './utils/platformHelper';
import { useCustomerAuth } from './context/CustomerAuthContext';

// Zomato-style Mobile App Root: No landing page on mobile.
// If not authenticated -> direct login/register. If authenticated -> directly into food menu/ordering.
const MobileHomeRoute = () => {
  const { user, loading } = useCustomerAuth();
  const isMobile = isMobileApp();

  if (isMobile) {
    if (loading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#070b14]">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#FF5A1F]"></div>
        </div>
      );
    }
    if (!user) {
      return <Navigate to="/customer/login" replace />;
    }
    return <Navigate to="/menu" replace />;
  }

  // Web Browser: Standard landing page
  return <Explore />;
};

// Gate /explore for mobile app: redirect to menu or login so marketing landing page is never shown on mobile
const MobileExploreRoute = () => {
  const { user, loading } = useCustomerAuth();
  const isMobile = isMobileApp();

  if (isMobile) {
    if (loading) return null;
    if (!user) return <Navigate to="/customer/login" replace />;
    return <Navigate to="/menu" replace />;
  }
  return <Explore />;
};

function App() {
  // Strictly protect website inside content from being copied
  useEffect(() => {
    const handleCopy = (e) => {
      const targetTag = e.target?.tagName?.toLowerCase();
      if (targetTag === 'input' || targetTag === 'textarea') {
        return;
      }
      e.preventDefault();
      toast.error('Copying website content is disabled.', { id: 'copy-disabled' });
    };

    const handleCut = (e) => {
      const targetTag = e.target?.tagName?.toLowerCase();
      if (targetTag !== 'input' && targetTag !== 'textarea') {
        e.preventDefault();
      }
    };

    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);
    return () => {
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
    };
  }, []);

  return (
    <>
      <Toaster
        position={isMobileApp() ? 'top-center' : 'top-right'}
        containerStyle={{
          top: 'calc(env(safe-area-inset-top, 0px) + 16px)',
          zIndex: 99999,
        }}
        toastOptions={{
          duration: 3200,
          style: {
            maxWidth: '92vw',
            borderRadius: '14px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15)',
          },
        }}
      />
      <ScrollToTop />
      <Routes>
        {/* Main Customer Layout with Navbar & Footer */}
        <Route path="/" element={<CustomerLayout />}>
          <Route index element={<MobileHomeRoute />} />
          <Route path="explore" element={<MobileExploreRoute />} />
          <Route path="menu" element={<Menu />} />
          <Route path="restaurants" element={<Restaurants />} />
          <Route path="outlets" element={<Restaurants />} />
          <Route path="restaurant/:id" element={<RestaurantDetails />} />
          
          {/* Protected Customer Routes */}
          <Route path="profile" element={<CustomerProtectedRoute><CustomerDashboard /></CustomerProtectedRoute>} />
          <Route path="dashboard" element={<CustomerProtectedRoute><CustomerDashboard /></CustomerProtectedRoute>} />
          <Route path="profile/orders" element={<CustomerProtectedRoute><OrderHistory /></CustomerProtectedRoute>} />
          <Route path="profile/reservations" element={<CustomerProtectedRoute><ReservationHistory /></CustomerProtectedRoute>} />
          <Route path="checkout" element={<CustomerProtectedRoute><Checkout /></CustomerProtectedRoute>} />
          <Route path="track/:id" element={<CustomerProtectedRoute><OrderTracking /></CustomerProtectedRoute>} />
          <Route path="reservations" element={<CustomerProtectedRoute><Reservations /></CustomerProtectedRoute>} />
        </Route>

        {/* Standalone / QR Ordering & Live Tracking (Contactless Dining) */}
        <Route path="/customer/menu" element={<CustomerMenu />} />
        <Route path="/customer/track/:orderId" element={<CustomerOrderTracking />} />

        {/* Customer Authentication */}
        <Route path="/login" element={<CustomerAuthPage />} />
        <Route path="/register" element={<CustomerAuthPage />} />
        <Route path="/customer/login" element={<CustomerAuthPage />} />
        <Route path="/customer/register" element={<CustomerAuthPage />} />

        {/* 404 Fallback */}
        <Route path="*" element={
          <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 p-4">
            <h1 className="text-6xl font-black mb-3">404</h1>
            <p className="text-lg font-medium text-gray-500 mb-6">Page not found</p>
            <a href="/" className="px-6 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl transition-colors">
              Back to Explore
            </a>
          </div>
        } />
      </Routes>
    </>
  );
}

export default App;
