import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Info,
  Landmark,
  LocateFixed,
  MapPin,
  Megaphone,
  MoonStar,
  Navigation,
  Search,
  Sparkles,
  Sunrise,
  Sunset,
  X,
} from 'lucide-react';
import type {
  HomePayload,
  Occurrence,
  PublicAnnouncement,
  ShulSummary,
  UpcomingPayload,
} from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { isStaticSite } from '../lib/staticBackend';
import {
  TEFILLAH_META,
  cx,
  formatWeekday,
  formatYmdNoYear,
  isKnownNusach,
  parseYmd,
  placeLabel,
} from '../lib/format';
import { Button, ErrorPanel, SkeletonBlock, Spinner } from '../components/ui';
import { CoverArt } from '../components/CoverArt';
import { AnnouncementCard, AnnouncementModal } from '../components/AnnouncementViews';

const UPCOMING_LIMIT = 12;

function AddDays(ymd: string, n: number): string {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayHeading(ymd: string, today: string): string {
  if (ymd === today) return 'היום';
  if (ymd === AddDays(today, 1)) return 'מחר';
  return formatWeekday(ymd);
}

function TefillahIcon({ tefillah, size = 16 }: { tefillah: Occurrence['tefillah']; size?: number }) {
  if (tefillah === 'shacharit') return <Sunrise size={size} />;
  if (tefillah === 'mincha') return <Sunset size={size} />;
  return <MoonStar size={size} />;
}

function matchesQuery(shul: ShulSummary, q: string): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [shul.name, shul.neighborhood, shul.address, shul.nusach, shul.contact_name]
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  window.history.replaceState(null, '', `#${id}`);
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function HeroSkeleton() {
  return (
    <div className="container home-skeleton">
      <div className="home-skeleton-hero">
        <div>
          <SkeletonBlock height={28} className="sk-w40" />
          <SkeletonBlock height={54} className="sk-w80" style={{ marginTop: 18 }} />
          <SkeletonBlock height={54} className="sk-w60" style={{ marginTop: 10 }} />
          <SkeletonBlock height={20} className="sk-w70" style={{ marginTop: 22 }} />
          <SkeletonBlock height={60} className="sk-w100" style={{ marginTop: 26 }} />
        </div>
        <SkeletonBlock height={330} className="sk-rounded-lg" />
      </div>
      <div className="home-skeleton-cards">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <SkeletonBlock key={i} height={190} className="sk-rounded-lg" />
        ))}
      </div>
    </div>
  );
}

function UpcomingSkeleton() {
  return (
    <div className="upcoming-list">
      {[0, 1, 2, 3].map((i) => (
        <SkeletonBlock key={i} height={96} className="sk-rounded-lg" />
      ))}
    </div>
  );
}

function ShulCard({ shul }: { shul: ShulSummary }) {
  const next = shul.next_prayer;
  return (
    <article className="shul-card">
      <Link to={`/shul/${shul.id}`} className="shul-card-cover" aria-label={`לעמוד ${shul.name}`}>
        <CoverArt imageUrl={shul.image_url} imageAlt={shul.image_alt} name={shul.name} seed={shul.cover_seed} />
        {isKnownNusach(shul.nusach) ? <span className="shul-card-nusach">{shul.nusach}</span> : null}
      </Link>
      <div className="shul-card-body">
        <div className="shul-card-head">
          <h3 className="shul-card-title">
            <Link to={`/shul/${shul.id}`}>{shul.name}</Link>
          </h3>
          {shul.neighborhood ? (
            <span className="shul-card-area">
              <MapPin size={14} />
              {shul.neighborhood}
            </span>
          ) : null}
        </div>
        {shul.address && shul.address !== shul.neighborhood ? (
          <div className="shul-card-address">{shul.address}</div>
        ) : null}

        {next ? (
          <div className={cx('shul-next', `tone-${TEFILLAH_META[next.tefillah].tone}`)}>
            <div className="shul-next-top">
              <span className="shul-next-label">
                <Clock3 size={13} />
                התפילה הבאה
              </span>
              <span className="shul-next-rel">{next.relative}</span>
            </div>
            <div className="shul-next-main">
              <span className="shul-next-time" dir="ltr">{next.time_label}</span>
              <span className="shul-next-tefillah">
                <TefillahIcon tefillah={next.tefillah} size={15} />
                {TEFILLAH_META[next.tefillah].label}
              </span>
              <span className="shul-next-minyan">{next.minyan_label}</span>
            </div>
          </div>
        ) : (
          <div className="shul-next shul-next-empty">
            <MoonStar size={15} />
            <span>אין תפילות נוספות היום</span>
          </div>
        )}

        <div className="shul-card-foot">
          <span className="shul-today-count">{shul.prayers_today} תפילות היום</span>
          <Link to={`/shul/${shul.id}`} className="shul-card-link">
            לפרטים ולזמנים
            <ArrowLeft size={15} />
          </Link>
        </div>
      </div>
    </article>
  );
}

function PrayerRow({ occurrence, showDate }: { occurrence: Occurrence; showDate?: boolean }) {
  const meta = TEFILLAH_META[occurrence.tefillah];
  return (
    <Link to={`/shul/${occurrence.shul_id}`} className={cx('prayer-row', `tone-${meta.tone}`, occurrence.is_override && 'is-override')}>
      <div className="prayer-time-col">
        <span className="prayer-time" dir="ltr">{occurrence.time_label}</span>
        <span className="prayer-relative">{showDate ? `${dayHeading(occurrence.date, occurrence.date)}` : occurrence.relative}</span>
      </div>
      <div className="prayer-icon" aria-hidden="true">
        <TefillahIcon tefillah={occurrence.tefillah} size={19} />
      </div>
      <div className="prayer-main">
        <div className="prayer-top">
          <span className="prayer-tefillah">{meta.label}</span>
          <span className="prayer-minyan">{occurrence.minyan_label}</span>
          {occurrence.is_override ? (
            <span className="prayer-tag prayer-tag-override">
              <Sparkles size={12} />
              {occurrence.override_kind === 'add' ? 'מניין חד־פעמי' : 'שינוי חד־פעמי'}
            </span>
          ) : null}
          {occurrence.time_source === 'global' && !occurrence.is_override ? (
            <span className="prayer-tag">לפי הכלל הכללי</span>
          ) : null}
        </div>
        <div className="prayer-shul-line">
          <span className="prayer-shul">
            <Landmark size={14} />
            {occurrence.shul_name}
          </span>
          <span className="prayer-area">
            <MapPin size={13} />
            {occurrence.neighborhood}
          </span>
        </div>
        {occurrence.note ? (
          <div className="prayer-note">
            <Info size={13} />
            {occurrence.note}
          </div>
        ) : null}
      </div>
      <div className="prayer-side">
        {occurrence.distance_km != null ? (
          <span className="prayer-distance">
            <Navigation size={13} />
            {occurrence.distance_km < 1
              ? `${Math.round(occurrence.distance_km * 1000)} מ׳`
              : `${occurrence.distance_km.toFixed(1)} ק״מ`}
          </span>
        ) : null}
        <span className="prayer-arrow" aria-hidden="true">
          <ArrowLeft size={18} />
        </span>
      </div>
    </Link>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const [home, setHome] = useState<HomePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('all');
  const [nusachFilter, setNusachFilter] = useState('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  const [upcomingData, setUpcomingData] = useState<UpcomingPayload | null>(null);
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  const [locationMode, setLocationMode] = useState<'all' | 'neighborhood' | 'geo'>('all');
  const [selectedNeighborhood, setSelectedNeighborhood] = useState('');
  const [geo, setGeo] = useState<{ lat: number; lon: number } | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);

  const [openAnnouncement, setOpenAnnouncement] = useState<PublicAnnouncement | null>(null);
  const [showAllAnnouncements, setShowAllAnnouncements] = useState(false);

  const loadHome = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await api<HomePayload>('/api/public/home');
      setHome(data);
      if (!silent) setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHome();
    const timer = window.setInterval(() => void loadHome(true), 60000);
    return () => window.clearInterval(timer);
  }, [loadHome]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const loadUpcoming = useCallback(async (opts: { neighborhood?: string | null; geo?: { lat: number; lon: number } | null }) => {
    setUpcomingLoading(true);
    setUpcomingError(null);
    try {
      const params = new URLSearchParams();
      if (opts.geo) {
        params.set('lat', String(opts.geo.lat));
        params.set('lon', String(opts.geo.lon));
      } else if (opts.neighborhood) {
        params.set('neighborhood', opts.neighborhood);
      }
      const qs = params.toString();
      const data = await api<UpcomingPayload>(`/api/public/prayers/upcoming${qs ? `?${qs}` : ''}`);
      setUpcomingData(data);
      setShowAllUpcoming(false);
    } catch (err) {
      setUpcomingError(errorMessage(err));
    } finally {
      setUpcomingLoading(false);
    }
  }, []);

  const clearLocation = () => {
    setGeo(null);
    setSelectedNeighborhood('');
    setLocationMode('all');
    setUpcomingData(null);
    setUpcomingError(null);
    setGeoMessage(null);
    setShowAllUpcoming(false);
  };

  const handleNeighborhoodChange = (value: string) => {
    setGeoMessage(null);
    setGeo(null);
    setSelectedNeighborhood(value);
    if (!value) {
      clearLocation();
      return;
    }
    setLocationMode('neighborhood');
    void loadUpcoming({ neighborhood: value });
  };

  const requestGeo = () => {
    setGeoMessage(null);
    if (!navigator.geolocation) {
      setGeoMessage('הדפדפן אינו תומך בשיתוף מיקום. אפשר לבחור שכונה מהרשימה.');
      return;
    }
    if (!window.isSecureContext) {
      setGeoMessage('שיתוף מיקום זמין רק בחיבור מאובטח (HTTPS). אפשר לבחור שכונה מהרשימה.');
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const point = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setGeo(point);
        setSelectedNeighborhood('');
        setLocationMode('geo');
        setGeoBusy(false);
        setGeoMessage(null);
        void loadUpcoming({ geo: point });
      },
      (err) => {
        setGeoBusy(false);
        const message =
          err.code === 1
            ? 'לא ניתנה הרשאת מיקום. אפשר לבחור שכונה מהרשימה.'
            : err.code === 3
              ? 'ארכה בקשת המיקום. נסו שוב או בחרו שכונה מהרשימה.'
              : 'לא הצלחנו לזהות את המיקום כרגע. אפשר לבחור שכונה מהרשימה.';
        setGeoMessage(message);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  };

  const trimmedQuery = query.trim();
  const suggestionMatches = useMemo(() => {
    if (!home || !trimmedQuery) return [];
    return home.shuls.filter((s) => matchesQuery(s, trimmedQuery)).slice(0, 6);
  }, [home, trimmedQuery]);

  const filteredShuls = useMemo(() => {
    if (!home) return [];
    return home.shuls.filter((s) => {
      if (!matchesQuery(s, query)) return false;
      if (neighborhoodFilter !== 'all' && s.neighborhood !== neighborhoodFilter) return false;
      if (nusachFilter !== 'all' && s.nusach !== nusachFilter) return false;
      return true;
    });
  }, [home, query, neighborhoodFilter, nusachFilter]);

  const upcomingList = upcomingData?.upcoming ?? home?.upcoming ?? [];
  const upcomingVisible = showAllUpcoming ? upcomingList : upcomingList.slice(0, UPCOMING_LIMIT);

  const upcomingGroups = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const occ of upcomingVisible) {
      const list = map.get(occ.date) ?? [];
      list.push(occ);
      map.set(occ.date, list);
    }
    return Array.from(map.entries());
  }, [upcomingVisible]);

  const activeLocationLabel =
    locationMode === 'geo'
      ? 'מיקומכם הנוכחי'
      : locationMode === 'neighborhood' && selectedNeighborhood
        ? `שכונת ${selectedNeighborhood}`
        : 'כל רחבי העיר';

  const submitHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    setSearchFocused(false);
    scrollToSection('shuls');
  };

  const activeFilters = trimmedQuery !== '' || neighborhoodFilter !== 'all' || nusachFilter !== 'all';

  if (loading && !home) {
    return (
      <div className="home-page">
        <section className="hero hero-loading">
          <HeroSkeleton />
        </section>
      </div>
    );
  }

  if (error && !home) {
    return (
      <div className="container page-narrow">
        <div style={{ paddingTop: 80 }}>
          <ErrorPanel message={error} onRetry={() => void loadHome()} />
        </div>
      </div>
    );
  }

  if (!home) return null;

  const nextPrayer: Occurrence | null = upcomingList[0] ?? null;
  const z = home.zmanim;
  const visibleAnnouncements = showAllAnnouncements ? home.announcements : home.announcements.slice(0, 6);
  const todayWeekday = formatWeekday(home.today);

  return (
    <div className="home-page">
      {/* ================================ HERO ================================ */}
      <section className="hero">
        <div className="hero-pattern" aria-hidden="true" />
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <Sparkles size={15} />
              זמני תפילות · רמלה
            </div>
            <h1 className="hero-title">
              כל המניינים של העיר
              <span className="hero-title-accent"> במקום אחד.</span>
            </h1>
            <p className="hero-lead">
              {isStaticSite
                ? 'שחרית, מנחה וערבית בכל בתי הכנסת של העיר — במקום אחד.'
                : 'שחרית, מנחה וערבית בכל בתי הכנסת — מעודכן בזמן אמת.'}
            </p>

            <div className="hero-search-wrap" ref={searchWrapRef}>
              <form className="hero-search" onSubmit={submitHeroSearch} role="search">
                <span className="hero-search-icon" aria-hidden="true">
                  <Search size={20} />
                </span>
                <input
                  type="text"
                  className="hero-search-input"
                  placeholder="חיפוש בית כנסת לפי שם, שכונה או נוסח…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  onFocus={() => setSearchFocused(true)}
                  aria-label="חיפוש בית כנסת"
                  autoComplete="off"
                />
                {query ? (
                  <button
                    type="button"
                    className="hero-search-clear"
                    onClick={() => {
                      setQuery('');
                      setSearchFocused(false);
                    }}
                    aria-label="ניקוי החיפוש"
                  >
                    <X size={17} />
                  </button>
                ) : null}
                <button type="submit" className="hero-search-submit">חיפוש</button>
              </form>

              {searchFocused && trimmedQuery ? (
                <div className="hero-suggestions" onMouseDown={(e) => e.preventDefault()}>
                  {suggestionMatches.length > 0 ? (
                    <>
                      {suggestionMatches.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className="hero-suggestion"
                          onClick={() => {
                            setSearchFocused(false);
                            navigate(`/shul/${s.id}`);
                          }}
                        >
                          <span className="hero-suggestion-icon"><Landmark size={16} /></span>
                          <span className="hero-suggestion-text">
                            <span className="hero-suggestion-name">{s.name}</span>
                            <span className="hero-suggestion-meta">{placeLabel(s.neighborhood, s.address)}</span>
                          </span>
                          {isKnownNusach(s.nusach) ? <span className="hero-suggestion-nusach">{s.nusach}</span> : null}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="hero-suggestion-all"
                        onClick={() => {
                          setSearchFocused(false);
                          scrollToSection('shuls');
                        }}
                      >
                        הצג את כל התוצאות ברשימת בתי הכנסת
                        <ArrowLeft size={14} />
                      </button>
                    </>
                  ) : (
                    <div className="hero-suggestions-empty">
                      לא נמצא בית כנסת בשם או בשכונה ״{trimmedQuery}״. אפשר לנסות שם אחר או לבחור שכונה מהרשימה.
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <div className="hero-actions">
              <Button
                variant="gold"
                size="lg"
                icon={<Clock3 size={19} />}
                onClick={() => scrollToSection('upcoming')}
              >
                הצג תפילות קרובות
              </Button>
              <button type="button" className="btn btn-outline-light btn-lg" onClick={() => scrollToSection('shuls')}>
                <Landmark size={18} />
                <span className="btn-label">בתי הכנסת בעיר</span>
              </button>
            </div>

            <dl className="hero-stats">
              <div className="hero-stat">
                <dt>בתי כנסת</dt>
                <dd>{home.stats.shuls}</dd>
              </div>
              <div className="hero-stat">
                <dt>תפילות היום</dt>
                <dd>{home.stats.prayers_today}</dd>
              </div>
              <div className="hero-stat">
                <dt>שכונות</dt>
                <dd>{home.stats.neighborhoods}</dd>
              </div>
              <div className="hero-stat">
                <dt>הודעות פעילות</dt>
                <dd>{home.stats.active_announcements}</dd>
              </div>
            </dl>
          </div>

          <aside className="hero-side" aria-label="התפילה הקרובה וזמני היום">
            <div className="next-prayer-card">
              <div className="next-card-head">
                <div>
                  <div className="next-card-date">{todayWeekday}, {formatYmdNoYear(home.today)}</div>
                  <div className="next-card-hebrew">{home.hebrew_date}</div>
                </div>
                <div className="next-card-dateicon" aria-hidden="true">
                  <CalendarDays size={20} />
                </div>
              </div>
              {home.holiday_name ? (
                <div className="next-card-holiday">
                  <Sparkles size={13} />
                  {home.holiday_name}
                </div>
              ) : null}

              <div className="next-card-divider" />

              {nextPrayer ? (
                <div className={cx('next-prayer', `tone-${TEFILLAH_META[nextPrayer.tefillah].tone}`)}>
                  <div className="next-prayer-kicker">
                    <span className="pulse-dot" aria-hidden="true" />
                    התפילה הקרובה
                  </div>
                  <div className="next-prayer-time-row">
                    <div className="next-prayer-time" dir="ltr">{nextPrayer.time_label}</div>
                    <div className="next-prayer-when">
                      <span className="next-prayer-tefillah">
                        <TefillahIcon tefillah={nextPrayer.tefillah} size={15} />
                        {TEFILLAH_META[nextPrayer.tefillah].label}
                      </span>
                      <span className="next-prayer-rel">{nextPrayer.relative}</span>
                    </div>
                  </div>
                  <div className="next-prayer-shul">
                    <Landmark size={15} />
                    <Link to={`/shul/${nextPrayer.shul_id}`}>{nextPrayer.shul_name}</Link>
                    <span className="next-prayer-sep" aria-hidden="true">·</span>
                    <span>{nextPrayer.minyan_label}</span>
                  </div>
                  <div className="next-prayer-area">
                    <MapPin size={13} />
                    {placeLabel(nextPrayer.neighborhood, nextPrayer.address)}
                  </div>
                  {nextPrayer.is_override ? (
                    <div className="next-prayer-override">
                      <Info size={13} />
                      {nextPrayer.note || 'זמן חד־פעמי לפי עדכון בית הכנסת'}
                    </div>
                  ) : null}
                  <Link to={`/shul/${nextPrayer.shul_id}`} className="next-prayer-link">
                    לכל הזמנים של בית הכנסת
                    <ArrowLeft size={15} />
                  </Link>
                </div>
              ) : (
                <div className="next-prayer-empty">
                  <MoonStar size={24} />
                  <div>
                    <div className="next-prayer-empty-title">אין תפילות נוספות היום</div>
                    <div className="next-prayer-empty-text">אפשר לראות את כל התפילות הקרובות בקישור למטה.</div>
                  </div>
                </div>
              )}

              <div className="next-card-zmanim">
                <div className="next-zmanim-title">זמני היום</div>
                <div className="next-zmanim-grid">
                  <div className="next-zman">
                    <span className="next-zman-label">עלות השחר</span>
                    <span className="next-zman-time" dir="ltr">{z.alot_label}</span>
                  </div>
                  <div className="next-zman">
                    <span className="next-zman-label">הנץ החמה</span>
                    <span className="next-zman-time" dir="ltr">{z.sunrise_label}</span>
                  </div>
                  <div className="next-zman">
                    <span className="next-zman-label">שקיעה</span>
                    <span className="next-zman-time" dir="ltr">{z.sunset_label}</span>
                  </div>
                  <div className="next-zman">
                    <span className="next-zman-label">צאת הכוכבים</span>
                    <span className="next-zman-time" dir="ltr">{z.tzeit_label}</span>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* ============================= UPCOMING ============================= */}
      <section id="upcoming" className="section upcoming-section">
        <div className="container">
          <div className="section-head">
            <div className="section-head-main">
              <span className="section-eyebrow">תפילות</span>
              <h2 className="section-title">זמני התפילות הקרובים</h2>
              <p className="section-sub">
                לפי סדר הזמן · סינון לפי שכונה או מיקום
              </p>
            </div>
            <div className="location-panel">
              <div className="location-panel-row">
                <label className="location-select-wrap">
                  <MapPin size={16} aria-hidden="true" />
                  <span className="sr-only">סינון לפי שכונה</span>
                  <select
                    className="location-select"
                    value={geo ? '__geo' : selectedNeighborhood || 'all'}
                    onChange={(e) => {
                      if (e.target.value === '__geo') return;
                      handleNeighborhoodChange(e.target.value === 'all' ? '' : e.target.value);
                    }}
                  >
                    <option value="all">כל רחבי העיר</option>
                    {geo ? <option value="__geo">המיקום שלי</option> : null}
                    {home.meta.neighborhoods.map((n) => (
                      <option key={n} value={n}>שכונת {n}</option>
                    ))}
                  </select>
                </label>
                {geo ? (
                  <Button variant="ghost" size="sm" icon={<X size={15} />} onClick={clearLocation}>
                    הסרת מיקום
                  </Button>
                ) : (
                  <Button
                    variant="soft"
                    size="sm"
                    icon={<LocateFixed size={15} />}
                    loading={geoBusy}
                    onClick={requestGeo}
                  >
                    השתמש במיקום שלי
                  </Button>
                )}
              </div>
              {geoMessage ? (
                <div className="location-message" role="status">
                  <Info size={14} />
                  <span>{geoMessage}</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="upcoming-context">
            <span className="upcoming-context-pill">
              <span className={cx('live-dot', upcomingLoading && 'is-loading')} aria-hidden="true" />
              {upcomingLoading ? 'מעדכן זמנים…' : `מציג: ${activeLocationLabel}`}
            </span>
            {locationMode !== 'all' ? (
              <button type="button" className="upcoming-reset" onClick={clearLocation}>
                <X size={13} />
                הצג את כל העיר
              </button>
            ) : null}
            <span className="upcoming-count">
              {upcomingList.length > 0 ? `${upcomingList.length} מניינים קרובים` : ''}
            </span>
          </div>

          {upcomingError ? (
            <ErrorPanel
              message={upcomingError}
              onRetry={() => {
                if (geo) void loadUpcoming({ geo });
                else if (selectedNeighborhood) void loadUpcoming({ neighborhood: selectedNeighborhood });
                else void loadUpcoming({});
              }}
            />
          ) : upcomingLoading ? (
            <UpcomingSkeleton />
          ) : upcomingList.length === 0 ? (
            <div className="empty-card">
              <div className="empty-card-icon"><MoonStar size={26} /></div>
              <h3>לא נמצאו תפילות קרובות{locationMode !== 'all' ? ` ב${activeLocationLabel}` : ''}</h3>
              <p>
                {locationMode !== 'all'
                  ? 'אפשר לנסות שכונה אחרת או להציג את כל התפילות בעיר.'
                  : 'נראה שאין מניינים נוספים בלוח הזמנים הקרוב. אפשר לחזור מאוחר יותר.'}
              </p>
              {locationMode !== 'all' ? (
                <Button variant="secondary" onClick={clearLocation}>הצג את כל העיר</Button>
              ) : null}
            </div>
          ) : (
            <div className="upcoming-list">
              {upcomingGroups.map(([date, items]) => (
                <div key={date} className="upcoming-day-group">
                  <div className="upcoming-day-head">
                    <span className="upcoming-day-title">
                      {dayHeading(date, home.today)}
                      <span className="upcoming-day-date">{formatWeekday(date)}, {formatYmdNoYear(date)}</span>
                    </span>
                    <span className="upcoming-day-line" aria-hidden="true" />
                    <span className="upcoming-day-count">{items.length} מניינים</span>
                  </div>
                  <div className="upcoming-day-items">
                    {items.map((occ) => (
                      <PrayerRow key={occ.key} occurrence={occ} />
                    ))}
                  </div>
                </div>
              ))}
              {upcomingList.length > UPCOMING_LIMIT ? (
                <div className="upcoming-more">
                  <Button
                    variant="secondary"
                    onClick={() => setShowAllUpcoming((v) => !v)}
                  >
                    {showAllUpcoming ? 'הצג פחות תפילות' : `הצג עוד ${upcomingList.length - UPCOMING_LIMIT} תפילות`}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>

      {/* =============================== SHULS =============================== */}
      <section id="shuls" className="section shuls-section">
        <div className="container">
          <div className="section-head">
            <div className="section-head-main">
              <span className="section-eyebrow">בתי כנסת</span>
              <h2 className="section-title">בתי הכנסת ברמלה</h2>
              <p className="section-sub">
                {home.stats.shuls} בתי כנסת · חיפוש לפי שם או שכונה
              </p>
            </div>
          </div>

          <div className="filters-bar">
            <div className="filters-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                placeholder="חיפוש לפי שם בית כנסת או שכונה…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="חיפוש בתי כנסת"
              />
              {query ? (
                <button type="button" onClick={() => setQuery('')} aria-label="ניקוי החיפוש" className="filters-clear">
                  <X size={15} />
                </button>
              ) : null}
            </div>
            <div className="filters-selects">
              <select
                className="select"
                value={neighborhoodFilter}
                onChange={(e) => setNeighborhoodFilter(e.target.value)}
                aria-label="סינון לפי שכונה"
              >
                <option value="all">כל השכונות</option>
                {home.meta.neighborhoods.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              {home.meta.nusachim.length > 0 ? (
                <select
                  className="select"
                  value={nusachFilter}
                  onChange={(e) => setNusachFilter(e.target.value)}
                  aria-label="סינון לפי נוסח"
                >
                  <option value="all">כל הנוסחים</option>
                  {home.meta.nusachim.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              ) : null}
            </div>
            <div className="filters-result">
              <span>{filteredShuls.length} מתוך {home.shuls.length}</span>
              {activeFilters ? (
                <button
                  type="button"
                  className="filters-reset"
                  onClick={() => {
                    setQuery('');
                    setNeighborhoodFilter('all');
                    setNusachFilter('all');
                  }}
                >
                  ניקוי סינון
                </button>
              ) : null}
            </div>
          </div>

          {filteredShuls.length > 0 ? (
            <div className="shuls-grid">
              {filteredShuls.map((shul) => (
                <ShulCard key={shul.id} shul={shul} />
              ))}
            </div>
          ) : (
            <div className="empty-card">
              <div className="empty-card-icon"><Search size={26} /></div>
              <h3>לא נמצאו בתי כנסת מתאימים</h3>
              <p>אפשר לנסות חיפוש אחר, לבחור שכונה אחרת או לאפס את הסינון.</p>
              <Button
                variant="secondary"
                onClick={() => {
                  setQuery('');
                  setNeighborhoodFilter('all');
                  setNusachFilter('all');
                }}
              >
                ניקוי כל הסינונים
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* =========================== ANNOUNCEMENTS =========================== */}
      <section id="announcements" className="section announce-section">
        <div className="container">
          <div className="section-head">
            <div className="section-head-main">
              <span className="section-eyebrow">מה חדש</span>
              <h2 className="section-title">הודעות ופרסומים</h2>
            </div>
            {home.announcements.length > 0 ? (
              <div className="section-head-badge">
                <Megaphone size={15} />
                {home.announcements.length} הודעות פעילות
              </div>
            ) : null}
          </div>

          {home.announcements.length === 0 ? (
            <div className="empty-card">
              <div className="empty-card-icon"><Megaphone size={26} /></div>
              <h3>אין הודעות חדשות כרגע</h3>
              <p>כשיתפרסם עדכון מבתי הכנסת הוא יופיע כאן.</p>
            </div>
          ) : (
            <>
              <div className="announce-grid">
                {visibleAnnouncements.map((a) => (
                  <AnnouncementCard key={a.id} announcement={a} onOpen={setOpenAnnouncement} />
                ))}
              </div>
              {home.announcements.length > 6 ? (
                <div className="announce-more">
                  <Button variant="secondary" onClick={() => setShowAllAnnouncements((v) => !v)}>
                    {showAllAnnouncements ? 'הצג פחות הודעות' : `הצג עוד ${home.announcements.length - 6} הודעות`}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* ============================ ASSISTANT CTA ========================== */}
      {home.meta.assistant.enabled ? (
        <section className="assistant-cta-section">
          <div className="container">
            <div className="assistant-cta">
              <div className="assistant-cta-pattern" aria-hidden="true" />
              <div className="assistant-cta-text">
                <span className="assistant-cta-eyebrow">
                  <Sparkles size={15} />
                  עוזר AI
                </span>
                <h2>לא בטוחים מתי המניין הבא?</h2>
                <p>
                  שאלו בשפה חופשית והעוזר יאתר את התשובה מתוך זמני בתי הכנסת בעיר.
                </p>
              </div>
              <Button
                variant="gold"
                size="lg"
                icon={<Sparkles size={18} />}
                onClick={() => window.dispatchEvent(new Event('open-assistant'))}
              >
                שאלו את העוזר
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      <AnnouncementModal announcement={openAnnouncement} onClose={() => setOpenAnnouncement(null)} />
      {upcomingLoading ? (
        <div className="sr-only" role="status"><Spinner size={14} /> מעדכן תפילות קרובות</div>
      ) : null}
    </div>
  );
}
