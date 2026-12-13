import { useEffect, useRef } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthenticateWithRedirectCallback, useAuth, useUser } from "@clerk/clerk-react";
import type { ReactNode } from "react";
import { api, loadApiUrl } from "./api";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import DashboardLayout from "./pages/DashboardLayout";
import Home from "./pages/dashboard/Home";
import Detect from "./pages/dashboard/Detect";
import History from "./pages/dashboard/History";
import Alerts from "./pages/dashboard/Alerts";
import Settings from "./pages/dashboard/Settings";
import Profile from "./pages/dashboard/Profile";
import { Spinner } from "./components/ui";

function Protected({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <Spinner full />;
  return isSignedIn ? <>{children}</> : <Navigate to="/login" replace />;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <Spinner full />;
  return isSignedIn ? <Navigate to="/dashboard" replace /> : <>{children}</>;
}

function UserProfileSync() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const { isLoaded: userLoaded, user } = useUser();
  const syncedUserId = useRef<string | null>(null);
  const userId = user?.id;
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  const fullName = user?.fullName ?? null;

  useEffect(() => {
    if (!authLoaded || !userLoaded) return;
    if (!isSignedIn || !userId) {
      syncedUserId.current = null;
      return;
    }
    if (syncedUserId.current === userId) return;

    syncedUserId.current = userId;
    void api.me(loadApiUrl(), { email, full_name: fullName }).catch((error: unknown) => {
      syncedUserId.current = null;
      console.error("Could not sync the signed-in user with the backend.", error);
    });
  }, [authLoaded, isSignedIn, userLoaded, userId, email, fullName]);

  return null;
}

export default function App() {
  return (
    <>
      <UserProfileSync />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
        <Route
          path="/sso-callback"
          element={
            <AuthenticateWithRedirectCallback
              signInFallbackRedirectUrl="/dashboard"
              signUpFallbackRedirectUrl="/dashboard"
            />
          }
        />
        <Route path="/dashboard" element={<Protected><DashboardLayout /></Protected>}>
          <Route index element={<Home />} />
          <Route path="detect" element={<Detect />} />
          <Route path="history" element={<History />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="settings" element={<Settings />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
