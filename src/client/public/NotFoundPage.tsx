import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="container page-narrow notfound-page">
      <div className="empty-card">
        <div className="empty-card-icon"><Compass size={28} /></div>
        <h1>הדף שחיפשתם לא נמצא</h1>
        <p>ייתכן שהקישור השתנה או שהוקלד בטעות. אפשר לחזור לדף הבית ולמצוא את בית הכנסת שלכם.</p>
        <Link to="/" className="btn btn-primary btn-lg">
          <span className="btn-label">חזרה לדף הבית</span>
        </Link>
      </div>
    </div>
  );
}
