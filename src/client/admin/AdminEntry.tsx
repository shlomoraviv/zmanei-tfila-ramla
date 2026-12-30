import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  KeyRound,
  LogIn,
  Mail,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { MePayload } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { BrandMark, Button, Field, Notice, Spinner, useToast } from '../components/ui';
import { FooterCredit } from '../components/FooterCredit';

export function AdminSplash({ label = 'טוען את אזור הניהול…' }: { label?: string }) {
  return (
    <div className="entry-page entry-splash">
      <div className="entry-splash-inner">
        <BrandMark size={52} />
        <div className="entry-splash-title">לוח התפילות של רמלה</div>
        <div className="entry-splash-status"><Spinner size={17} /> {label}</div>
      </div>
    </div>
  );
}

function EntryShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="entry-page">
      <div className="entry-bg" aria-hidden="true" />
      <header className="entry-top">
        <Link to="/" className="brand brand-light">
          <BrandMark size={40} />
          <span className="brand-text">
            <span className="brand-title">לוח התפילות של רמלה</span>
            <span className="brand-sub">מערכת הניהול</span>
          </span>
        </Link>
        <Link to="/" className="entry-home-link">
          <ArrowRight size={16} />
          חזרה לאתר הציבורי
        </Link>
      </header>
      <main className="entry-main">
        <div className={wide ? 'entry-card entry-card-wide' : 'entry-card'}>{children}</div>
      </main>
      <footer className="entry-footer">
        <FooterCredit dark />
      </footer>
    </div>
  );
}

export function LoginView({ returnTo, onDone }: { returnTo: string; onDone: () => Promise<void> }) {
  const signInHref = `/auth/freebuff/signin?returnTo=${encodeURIComponent(returnTo)}`;
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('יש להזין שם משתמש וסיסמה');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
      });
      toast.success('התחברת בהצלחה');
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <EntryShell>
      <div className="entry-icon entry-icon-brand" aria-hidden="true">
        <ShieldCheck size={28} />
      </div>
      <span className="entry-eyebrow">אזור ניהול</span>
      <h1 className="entry-title">כניסת גבאים</h1>
      <form className="entry-form" onSubmit={submit}>
        {error ? (
          <Notice tone="danger" icon={<ShieldAlert size={18} />}>{error}</Notice>
        ) : null}
        <Field label="שם משתמש">
          <input
            className="input input-lg"
            dir="ltr"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={32}
            disabled={busy}
            data-autofocus
          />
        </Field>
        <Field label="סיסמה">
          <input
            type="password"
            className="input input-lg"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            maxLength={128}
            disabled={busy}
          />
        </Field>
        <Button type="submit" size="lg" fullWidth loading={busy} icon={<LogIn size={18} />}>
          כניסה
        </Button>
      </form>
      <div className="entry-links">
        <Link to="/" className="entry-link">לאתר הציבורי</Link>
        <span className="entry-dot" aria-hidden="true">·</span>
        <a href={signInHref} className="entry-link">כניסה עם Freebuff</a>
      </div>
    </EntryShell>
  );
}

export function SetupPage({ me, onDone }: { me: MePayload; onDone: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError('יש להזין את קוד ההקמה');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/setup', { method: 'POST', body: { code: code.trim() } });
      toast.success('מנהל המערכת הראשי הוקם בהצלחה');
      await onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const displayName = me.profile?.name || me.profile?.email || '';

  return (
    <EntryShell>
      <div className="entry-icon entry-icon-gold" aria-hidden="true">
        <KeyRound size={28} />
      </div>
      <span className="entry-eyebrow">הגדרה ראשונית</span>
      <h1 className="entry-title">הקמת מנהל המערכת הראשי</h1>
      <p className="entry-text">
        טרם הוגדר מנהל מערכת ראשי. החשבון שאיתו התחברת יקבל שליטה מלאה במערכת לאחר הזנת
        קוד ההקמה שהוגדר בשרת.
      </p>

      {displayName ? (
        <div className="entry-profile">
          <div className="entry-profile-avatar" aria-hidden="true">{displayName.slice(0, 1)}</div>
          <div>
            <div className="entry-profile-label">מחובר בתור</div>
            <div className="entry-profile-name">{me.profile?.name || 'משתמש Freebuff'}</div>
            {me.profile?.email ? <div className="entry-profile-email" dir="ltr">{me.profile.email}</div> : null}
          </div>
        </div>
      ) : null}

      {!me.setup_configured ? (
        <Notice tone="danger" icon={<ShieldAlert size={19} />}>
          <strong>קוד ההקמה אינו מוגדר בשרת.</strong> יש להגדיר את המשתנה <code>ADMIN_SETUP_CODE</code> בסביבת
          השרת (למשל דרך Sites → Secrets), לפרוס מחדש ואז לחזור לדף הזה.
        </Notice>
      ) : null}

      <form className="entry-form" onSubmit={submit}>
        <Field label="קוד ההקמה" error={error} hint="הקוד הוגדר על ידי מפעיל האתר ואינו מופיע באתר הציבורי.">
          <input
            type="password"
            className="input input-lg"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="הזינו את קוד ההקמה"
            autoComplete="off"
            disabled={busy || !me.setup_configured}
            data-autofocus
          />
        </Field>
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={busy}
          disabled={!me.setup_configured}
          icon={<ShieldCheck size={18} />}
        >
          הקמת מנהל המערכת
        </Button>
      </form>

      <form action="/auth/freebuff/signout" method="post" className="entry-signout">
        <input type="hidden" name="returnTo" value="/admin" />
        <button type="submit" className="link-btn">התחברות עם חשבון אחר</button>
      </form>
    </EntryShell>
  );
}

export function UnauthorizedView({ me }: { me: MePayload }) {
  const name = me.profile?.name || me.profile?.email || 'משתמש Freebuff';
  const email = me.profile?.email;
  return (
    <EntryShell>
      <div className="entry-icon entry-icon-danger" aria-hidden="true">
        <ShieldAlert size={28} />
      </div>
      <span className="entry-eyebrow">גישה מוגבלת</span>
      <h1 className="entry-title">החשבון אינו מורשה לניהול</h1>
      <p className="entry-text">
        התחברת בהצלחה, אך החשבון הזה אינו משויך למשתמש פעיל במערכת הניהול. כדי לקבל גישה,
        מנהל המערכת הראשי צריך להזמין אותך או להפעיל את המשתמש שלך.
      </p>
      <div className="entry-profile">
        <div className="entry-profile-avatar" aria-hidden="true">{name.slice(0, 1)}</div>
        <div>
          <div className="entry-profile-label">מחובר בתור</div>
          <div className="entry-profile-name">{name}</div>
          {email ? <div className="entry-profile-email" dir="ltr">{email}</div> : null}
        </div>
      </div>
      <Notice tone="info" icon={<Mail size={18} />}>
        יש לפנות למנהל המערכת הראשי של לוח התפילות של רמלה. אם קיבלת קישור הזמנה, יש לפתוח אותו
        מהדפדפן אחרי ההתחברות כדי להשלים את השיוך.
      </Notice>
      <form action="/auth/freebuff/signout" method="post" className="entry-form">
        <input type="hidden" name="returnTo" value="/admin" />
        <Button type="submit" size="lg" fullWidth variant="secondary" icon={<LogIn size={18} />}>
          התחברות עם חשבון אחר
        </Button>
      </form>
      <div className="entry-links">
        <Link to="/" className="entry-link">חזרה לאתר הציבורי</Link>
      </div>
    </EntryShell>
  );
}

export function InvitePage({
  token,
  me,
  onRefreshMe,
}: {
  token: string;
  me: MePayload;
  onRefreshMe: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<{ name: string; role_label: string } | null>(null);

  const returnTo = `/admin/invite/${token}`;
  const signInHref = `/auth/freebuff/signin?returnTo=${encodeURIComponent(returnTo)}`;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ ok: true; user: { name: string; role_label: string } }>('/api/invite/accept', {
        method: 'POST',
        body: { token },
      });
      setAccepted(res.user);
      toast.success('ההצטרפות הושלמה בהצלחה');
      await onRefreshMe();
      window.setTimeout(() => navigate('/admin', { replace: true }), 900);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (accepted) {
    return (
      <EntryShell>
        <div className="entry-icon entry-icon-success" aria-hidden="true">
          <UserCheck size={28} />
        </div>
        <span className="entry-eyebrow">ברוכים הבאים</span>
        <h1 className="entry-title">הצטרפת למערכת בהצלחה</h1>
        <p className="entry-text">
          {accepted.name}, התפקיד שלך במערכת הוא <strong>{accepted.role_label}</strong>. מעבירים אותך
          לאזור הניהול…
        </p>
        <Button size="lg" fullWidth loading onClick={() => navigate('/admin', { replace: true })}>
          מעבר למערכת הניהול
        </Button>
      </EntryShell>
    );
  }

  return (
    <EntryShell>
      <div className="entry-icon entry-icon-brand" aria-hidden="true">
        <UserCheck size={28} />
      </div>
      <span className="entry-eyebrow">הזמנה למערכת</span>
      <h1 className="entry-title">הוזמנת לניהול לוח התפילות</h1>
      <p className="entry-text">
        קיבלת הזמנה להצטרף למערכת הניהול של לוח התפילות של רמלה. כדי להשלים את ההצטרפות,
        יש להתחבר עם חשבון Freebuff ולאשר את ההזמנה. הקישור חד־פעמי ותקף לזמן מוגבל.
      </p>

      {!me.authenticated ? (
        <>
          <a href={signInHref} className="btn btn-primary btn-lg btn-block entry-cta">
            <LogIn size={19} />
            <span className="btn-label">התחברות להשלמת ההצטרפות</span>
          </a>
          <div className="entry-note">
            <ShieldCheck size={16} />
            <span>לאחר ההתחברות תועבר חזרה לכאן להשלמת ההצטרפות. אין צורך בסיסמה נוספת.</span>
          </div>
        </>
      ) : (
        <>
          <div className="entry-profile">
            <div className="entry-profile-avatar" aria-hidden="true">
              {(me.profile?.name || me.profile?.email || 'מ').slice(0, 1)}
            </div>
            <div>
              <div className="entry-profile-label">מחובר בתור</div>
              <div className="entry-profile-name">{me.profile?.name || 'משתמש Freebuff'}</div>
              {me.profile?.email ? <div className="entry-profile-email" dir="ltr">{me.profile.email}</div> : null}
            </div>
          </div>
          {error ? (
            <Notice tone="danger" icon={<ShieldAlert size={18} />}>{error}</Notice>
          ) : null}
          <Button
            size="lg"
            fullWidth
            loading={busy}
            icon={<UserCheck size={19} />}
            onClick={() => void accept()}
          >
            הצטרפות למערכת
          </Button>
          {me.authorized ? (
            <div className="entry-links">
              <Link to="/admin" className="entry-link">כבר מחובר? מעבר לאזור הניהול</Link>
            </div>
          ) : null}
          <form action="/auth/freebuff/signout" method="post" className="entry-signout">
            <input type="hidden" name="returnTo" value={returnTo} />
            <button type="submit" className="link-btn">התחברות עם חשבון אחר</button>
          </form>
        </>
      )}

      <div className="entry-links">
        <Link to="/" className="entry-link">לאתר הציבורי</Link>
      </div>
    </EntryShell>
  );
}
