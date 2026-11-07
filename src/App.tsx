import { Navigate, Route, Routes } from "react-router-dom";
import Landing from "./Landing";
import { useAuth } from "./context/AuthContext";
import AccountBookingDetailPage from "./pages/AccountBookingDetailPage";
import AccountLoyaltyPage from "./pages/AccountLoyaltyPage";
import AccountPage from "./pages/AccountPage";
import AdminAvailabilityPage from "./pages/AdminAvailabilityPage";
import AdminBookingsPage from "./pages/AdminBookingsPage";
import AdminDashboardPage from "./pages/AdminDashboardPage";
import AdminLoyaltyPage from "./pages/AdminLoyaltyPage";
import AdminServicesPage from "./pages/AdminServicesPage";
import AdminShopPage from "./pages/AdminShopPage";
import AdminStatsPage from "./pages/AdminStatsPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminLayout from "./components/AdminLayout";
import LoginPage from "./pages/LoginPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import AboutPage from "./pages/AboutPage";
import AvailabilityPage from "./pages/AvailabilityPage";
import PaymentSuccessPage from "./pages/PaymentSuccessPage";
import RegisterPage from "./pages/RegisterPage";
import GiftCardPage from "./pages/GiftCardPage";
import ShopPage from "./pages/ShopPage";
import ShopSuccessPage from "./pages/ShopSuccessPage";
import ReservationPage from "./pages/ReservationPage";

function AdminRoute({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050507] text-white">
        Chargement…
      </div>
    );
  }
  if (!user) return <Navigate to="/connexion" replace />;
  if (user.role !== "admin")
    return (
      <div className="min-h-screen bg-[#050507] px-5 py-20 text-white">
        <p>Accès réservé aux administrateurs.</p>
      </div>
    );
  return children;
}

/** Espace personnel : client ou admin (réservations / QR / points). */
function AccountRoute({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050507] text-white">
        Chargement…
      </div>
    );
  }
  if (!user) return <Navigate to="/connexion" replace />;
  if (user.role !== "client" && user.role !== "admin")
    return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/a-propos" element={<AboutPage />} />
      <Route path="/disponibilites" element={<AvailabilityPage />} />
      <Route path="/boutique" element={<ShopPage />} />
      <Route
        path="/boutique/merci"
        element={
          <AccountRoute>
            <ShopSuccessPage />
          </AccountRoute>
        }
      />
      <Route path="/carte-cadeau/:code" element={<GiftCardPage />} />
      <Route path="/connexion" element={<LoginPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />
      <Route path="/inscription" element={<RegisterPage />} />

      {/* Admin routes — partagent le layout sidebar */}
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminLayout />
          </AdminRoute>
        }
      >
        <Route index element={<AdminDashboardPage />} />
        <Route path="reservations" element={<AdminBookingsPage />} />
        <Route path="statistiques" element={<AdminStatsPage />} />
        <Route path="prestations" element={<AdminServicesPage />} />
        <Route path="fidelite" element={<AdminLoyaltyPage />} />
        <Route path="boutique" element={<AdminShopPage />} />
        <Route path="utilisateurs" element={<AdminUsersPage />} />
      </Route>

      {/* Disponibilités — layout propre différent */}
      <Route
        path="/admin/disponibilites"
        element={
          <AdminRoute>
            <AdminAvailabilityPage />
          </AdminRoute>
        }
      />

      <Route
        path="/compte"
        element={
          <AccountRoute>
            <AccountPage />
          </AccountRoute>
        }
      />
      <Route
        path="/compte/fidelite"
        element={
          <AccountRoute>
            <AccountLoyaltyPage />
          </AccountRoute>
        }
      />
      <Route
        path="/compte/prestation/:id"
        element={
          <AccountRoute>
            <AccountBookingDetailPage />
          </AccountRoute>
        }
      />
      <Route path="/reservation/:token/merci" element={<PaymentSuccessPage />} />
      <Route path="/reservation/:token" element={<ReservationPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
