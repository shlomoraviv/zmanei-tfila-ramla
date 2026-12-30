import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import PublicLayout from './public/PublicLayout';
import HomePage from './public/HomePage';
import ShulPage from './public/ShulPage';
import NotFoundPage from './public/NotFoundPage';
import AdminApp from './admin/AdminApp';
import { BrandMark } from './components/ui';
import { isStaticSite } from './lib/staticBackend';

function StaticAdminNotice() {
  return (
    <div className="entry-page entry-splash">
      <div className="entry-splash-inner">
        <BrandMark size={52} />
        <div className="entry-splash-title">אזור הניהול זמין באתר המלא</div>
        <p className="muted-text">
          גרסת GitHub Pages היא תצוגה ציבורית לקריאה בלבד. ניהול בתי הכנסת, הזמנים, הפרסומים והמשתמשים מתבצע במערכת המלאה.
        </p>
        <Link to="/" className="btn btn-primary">
          <span className="btn-label">חזרה לאתר הציבורי</span>
        </Link>
      </div>
    </div>
  );
}

export default function App() {
  const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || '/';
  return (
    <BrowserRouter basename={basename === '/' ? undefined : basename}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/shul/:id" element={<ShulPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="/admin/*" element={isStaticSite ? <StaticAdminNotice /> : <AdminApp />} />
      </Routes>
    </BrowserRouter>
  );
}
