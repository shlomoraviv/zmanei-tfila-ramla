import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { MePayload } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { BrandMark, ErrorPanel } from '../components/ui';
import AdminLayout from './AdminLayout';
import {
  AdminSplash,
  InvitePage,
  LoginView,
  SetupPage,
  UnauthorizedView,
} from './AdminEntry';
import DashboardPage from './DashboardPage';
import ShulsPage from './ShulsPage';
import ShulEditPage from './ShulEditPage';
import AnnouncementsPage from './AnnouncementsPage';
import AnnouncementEditPage from './AnnouncementEditPage';
import UsersPage from './UsersPage';
import SettingsPage from './SettingsPage';

function RequireSuper({ me, children }: { me: MePayload; children: ReactNode }) {
  if (me.user?.role !== 'super_admin') return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

function AdminNotFound() {
  return (
    <div className="card admin-notfound">
      <div className="empty-card-icon"><BrandMark size={38} /></div>
      <h1 className="card-title">הדף המבוקש לא נמצא</h1>
      <p className="muted-text">אפשר לחזור ללוח הבקרה ולהמשיך משם.</p>
      <Link to="/admin" className="btn btn-primary">
        <span className="btn-label">חזרה לדשבורד</span>
      </Link>
    </div>
  );
}

function AdminBootError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="entry-page entry-splash">
      <div className="entry-splash-inner entry-error-box">
        <BrandMark size={52} />
        <div className="entry-splash-title">לא הצלחנו לפתוח את אזור הניהול</div>
        <ErrorPanel message={message} onRetry={onRetry} />
        <Link to="/" className="btn btn-ghost">
          <span className="btn-label">חזרה לאתר הציבורי</span>
        </Link>
      </div>
    </div>
  );
}

export default function AdminApp() {
  const location = useLocation();
  const [me, setMe] = useState<MePayload | null>(null);
  const [booting, setBooting] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    const data = await api<MePayload>('/api/auth/me');
    setMe(data);
    setLoadError(null);
    setBooting(false);
  }, []);

  const boot = useCallback(() => {
    setBooting(true);
    setLoadError(null);
    refreshMe().catch((err) => {
      setLoadError(errorMessage(err));
      setBooting(false);
    });
  }, [refreshMe]);

  useEffect(() => {
    boot();
  }, [boot]);

  if (booting) return <AdminSplash />;
  if (loadError || !me) {
    return <AdminBootError message={loadError ?? 'שגיאה בטעינת פרטי המשתמש'} onRetry={boot} />;
  }

  const inviteMatch = /^\/admin\/invite\/([^/]+)\/?$/.exec(location.pathname);
  if (inviteMatch) {
    let token = inviteMatch[1];
    try {
      token = decodeURIComponent(token);
    } catch {
      /* keep raw token */
    }
    return <InvitePage token={token} me={me} onRefreshMe={refreshMe} />;
  }

  if (!me.authenticated) {
    return <LoginView returnTo={`${location.pathname}${location.search}`} onDone={refreshMe} />;
  }

  if (me.needs_setup) {
    return <SetupPage me={me} onDone={refreshMe} />;
  }

  if (!me.authorized || !me.user) {
    return <UnauthorizedView me={me} />;
  }

  return (
    <Routes>
      <Route element={<AdminLayout me={me} refreshMe={refreshMe} />}>
        <Route index element={<DashboardPage />} />
        <Route path="shuls" element={<ShulsPage />} />
        <Route path="shuls/:id" element={<ShulEditPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="announcements/:id" element={<AnnouncementEditPage />} />
        <Route
          path="users"
          element={
            <RequireSuper me={me}>
              <UsersPage />
            </RequireSuper>
          }
        />
        <Route
          path="settings"
          element={
            <RequireSuper me={me}>
              <SettingsPage />
            </RequireSuper>
          }
        />
        <Route path="*" element={<AdminNotFound />} />
      </Route>
    </Routes>
  );
}
