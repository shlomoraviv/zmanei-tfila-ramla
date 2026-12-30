import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowUpLeft,
  Landmark,
  MapPin,
  Megaphone,
  Menu,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/ui';
import { FooterCredit } from '../components/FooterCredit';
import { AssistantWidget } from '../components/AssistantWidget';
import { cx } from '../lib/format';

const NAV_LINKS = [
  { to: '/', label: 'דף הבית', end: true },
  { to: '/#upcoming', label: 'תפילות קרובות' },
  { to: '/#shuls', label: 'בתי כנסת' },
  { to: '/#announcements', label: 'הודעות' },
];

function ScrollManager() {
  const location = useLocation();

  useEffect(() => {
    if (!location.hash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    let cancelled = false;
    let attempts = 0;
    const tryScroll = () => {
      if (cancelled) return;
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      attempts += 1;
      if (attempts < 24) window.setTimeout(tryScroll, 80);
    };
    window.setTimeout(tryScroll, 30);
    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.hash, location.key]);

  return null;
}

function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.hash, location.key]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleNav = (to: string) => {
    if (location.pathname === '/' && to.startsWith('/#')) {
      const id = to.slice(2);
      const el = document.getElementById(id);
      if (el) {
        setMenuOpen(false);
        window.history.replaceState(null, '', `#${id}`);
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Link to="/" className="brand" aria-label="לוח התפילות של רמלה — לדף הבית">
          <BrandMark size={42} />
          <span className="brand-text">
            <span className="brand-title">לוח התפילות של רמלה</span>
            <span className="brand-sub">זמני תפילות · בתי כנסת · הודעות</span>
          </span>
        </Link>

        <nav className="site-nav" aria-label="ניווט ראשי">
          {NAV_LINKS.map((link) =>
            link.end ? (
              <NavLink
                key={link.to}
                to={link.to}
                end
                className={({ isActive }) => cx('site-nav-link', isActive && !location.hash && 'is-active')}
              >
                {link.label}
              </NavLink>
            ) : (
              <Link
                key={link.to}
                to={link.to}
                className="site-nav-link"
                onClick={() => handleNav(link.to)}
              >
                {link.label}
              </Link>
            ),
          )}
        </nav>

        <div className="site-header-actions">
          <Link to="/admin" className="header-admin-link">
            <Shield size={16} />
            <span>כניסת גבאים</span>
          </Link>
          <button
            type="button"
            className="header-menu-btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'סגירת תפריט' : 'פתיחת תפריט'}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div className="mobile-nav">
          <nav className="container mobile-nav-inner" aria-label="ניווט לנייד">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="mobile-nav-link"
                onClick={() => {
                  handleNav(link.to);
                  setMenuOpen(false);
                }}
              >
                {link.label}
              </Link>
            ))}
            <Link to="/admin" className="mobile-nav-link mobile-nav-admin">
              <Shield size={17} />
              כניסת גבאים
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer-grid">
        <div className="site-footer-about">
          <div className="footer-brand">
            <BrandMark size={38} />
            <div className="footer-brand-title">לוח התפילות של רמלה</div>
          </div>
          <div className="footer-info-row"><MapPin size={15} /><span>רמלה והשכונות</span></div>
        </div>

        <div className="site-footer-col">
          <div className="footer-col-title">ניווט</div>
          <Link to="/#upcoming" className="footer-link"><Sparkles size={15} /> תפילות קרובות</Link>
          <Link to="/#shuls" className="footer-link"><Landmark size={15} /> בתי הכנסת בעיר</Link>
          <Link to="/#announcements" className="footer-link"><Megaphone size={15} /> הודעות ופרסומים</Link>
          <Link to="/admin" className="footer-link"><Shield size={15} /> כניסת גבאים</Link>
        </div>
      </div>
      <div className="container site-footer-bottom">
        <span>© {new Date().getFullYear()} לוח התפילות של רמלה</span>
        <FooterCredit dark />
        <a
          href="#top"
          className="footer-top-link"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          חזרה למעלה <ArrowUpLeft size={14} />
        </a>
      </div>
    </footer>
  );
}

export default function PublicLayout() {
  return (
    <div className="public-shell" id="top">
      <ScrollManager />
      <SiteHeader />
      <main className="public-main">
        <Outlet />
      </main>
      <SiteFooter />
      <AssistantWidget />
    </div>
  );
}
