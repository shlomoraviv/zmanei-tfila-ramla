import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ExternalLink,
  Landmark,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { MePayload } from '../../shared/types';
import { BrandMark } from '../components/ui';
import { FooterCredit } from '../components/FooterCredit';
import { api } from '../lib/api';
import { cx, initials } from '../lib/format';

export interface AdminOutletContext {
  me: MePayload;
  refreshMe: () => Promise<void>;
}

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  superOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/admin', label: 'דשבורד', icon: <LayoutDashboard size={19} />, end: true },
  { to: '/admin/shuls', label: 'בתי כנסת', icon: <Landmark size={19} /> },
  { to: '/admin/announcements', label: 'הודעות ופרסומים', icon: <Megaphone size={19} /> },
  { to: '/admin/users', label: 'משתמשים והרשאות', icon: <Users size={19} />, superOnly: true },
  { to: '/admin/settings', label: 'הגדרות מערכת', icon: <Settings size={19} />, superOnly: true },
];

function AdminNav({ isSuper, onNavigate }: { isSuper: boolean; onNavigate?: () => void }) {
  return (
    <nav className="admin-nav" aria-label="ניווט מערכת הניהול">
      <div className="admin-nav-label">ניהול</div>
      {NAV_ITEMS.filter((item) => !item.superOnly || isSuper).map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) => cx('admin-nav-link', isActive && 'is-active')}
          onClick={onNavigate}
        >
          <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span>
          <span className="admin-nav-text">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function AdminLayout({ me, refreshMe }: { me: MePayload; refreshMe: () => Promise<void> }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const user = me.user!;
  const isSuper = user.role === 'super_admin';

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* ignore — still reset the admin view */
    }
    window.location.assign('/admin');
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  return (
    <div className="admin-shell">
      {drawerOpen ? (
        <div className="admin-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
      ) : null}

      <aside className={cx('admin-sidebar', drawerOpen && 'is-open')} aria-label="סרגל ניהול">
        <div className="admin-sidebar-head">
          <Link to="/admin" className="admin-brand" onClick={() => setDrawerOpen(false)}>
            <BrandMark size={40} />
            <span className="admin-brand-text">
              <span className="admin-brand-title">לוח התפילות</span>
              <span className="admin-brand-sub">רמלה · מערכת הניהול</span>
            </span>
          </Link>
          <button
            type="button"
            className="admin-drawer-close"
            onClick={() => setDrawerOpen(false)}
            aria-label="סגירת התפריט"
          >
            <X size={20} />
          </button>
        </div>

        <div className="admin-sidebar-scroll">
          <AdminNav isSuper={isSuper} onNavigate={() => setDrawerOpen(false)} />

          <div className="admin-sidebar-links">
            <a href="/" target="_blank" rel="noopener noreferrer" className="admin-side-link">
              <ExternalLink size={17} />
              <span>לאתר הציבורי</span>
            </a>
          </div>
        </div>

        <div className="admin-user-box">
          <div className="admin-user-main">
            <span className="admin-user-avatar" aria-hidden="true">{initials(user.name)}</span>
            <span className="admin-user-text">
              <span className="admin-user-name">{user.name}</span>
              <span className="admin-user-role">
                {isSuper ? <ShieldCheck size={12} /> : null}
                {user.role_label}
              </span>
            </span>
          </div>
          <button type="button" className="admin-logout-btn" title="התנתקות" onClick={() => void handleLogout()}>
            <LogOut size={17} />
            <span>התנתקות</span>
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <div className="admin-mobile-bar">
          <button
            type="button"
            className="admin-mobile-menu"
            onClick={() => setDrawerOpen(true)}
            aria-label="פתיחת תפריט הניהול"
          >
            <Menu size={22} />
          </button>
          <Link to="/admin" className="admin-mobile-brand">
            <BrandMark size={32} />
            <span>לוח התפילות · ניהול</span>
          </Link>
          <a href="/" target="_blank" rel="noopener noreferrer" className="admin-mobile-site" aria-label="לאתר הציבורי">
            <ExternalLink size={18} />
          </a>
        </div>

        <main className="admin-content">
          <Outlet context={{ me, refreshMe } satisfies AdminOutletContext} />
        </main>

        <footer className="admin-footer">
          <span>לוח התפילות של רמלה · מערכת ניהול</span>
          <FooterCredit />
        </footer>
      </div>
    </div>
  );
}
