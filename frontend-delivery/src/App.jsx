import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import DeliveryPartnerLogin from './pages/DeliveryPartnerLogin';
import DeliveryPartnerDashboard from './pages/DeliveryPartnerDashboard';
import { useAuth } from './context/AuthContext';

const RootRoute = () => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-emerald-500"></div>
      </div>
    );
  }
  if (user && user.role === 'DeliveryPartner') {
    return <Navigate to="/delivery/dashboard" replace />;
  }
  return <Navigate to="/delivery/login" replace />;
};

const ProtectedDeliveryRoute = ({ children }) => {
  const { user, loading } = useAuth();
  const stored = (() => {
    try {
      return JSON.parse(localStorage.getItem('restosys_staff_user') || 'null');
    } catch {
      return null;
    }
  })();

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-emerald-500"></div>
      </div>
    );
  }

  const activeUser = user || stored;
  if (!activeUser || activeUser.role !== 'DeliveryPartner') {
    return <Navigate to="/delivery/login" replace />;
  }
  return children;
};

function App() {
  return (
    <>
      <Toaster
        position="top-center"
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
      <Routes>
        <Route path="/" element={<RootRoute />} />
        <Route path="/delivery/login" element={<DeliveryPartnerLogin />} />
        <Route
          path="/delivery/dashboard"
          element={
            <ProtectedDeliveryRoute>
              <DeliveryPartnerDashboard />
            </ProtectedDeliveryRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default App;
