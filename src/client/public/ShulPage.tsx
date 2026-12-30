import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock3,
  Flame,
  Info,
  Landmark,
  MapPin,
  MoonStar,
  Navigation,
  Phone,
  Sparkles,
  Sunrise,
  Sunset,
  UserRound,
} from 'lucide-react';
import type {
  DaySchedule,
  PublicAnnouncement,
  ShulPagePayload,
  ZmanimDay,
} from '../../shared/types';
import { TEFILLAH_ORDER, type Tefillah } from '../../shared/constants';
import { api, errorMessage, RequestError } from '../lib/api';
import {
  TEFILLAH_META,
  cx,
  formatMsTime,
  formatWeekday,
  formatYmd,
  formatYmdNoYear,
  formatPhoneHref,
  isKnownNusach,
  placeLabel,
} from '../lib/format';
import { AnnouncementCard, AnnouncementModal } from '../components/AnnouncementViews';
import { CoverArt } from '../components/CoverArt';
import { Button, ErrorPanel, SkeletonBlock } from '../components/ui';

function TefillahIcon({ tefillah, size = 16 }: { tefillah: Tefillah; size?: number }) {
  if (tefillah === 'shacharit') return <Sunrise size={size} />;
  if (tefillah === 'mincha') return <Sunset size={size} />;
  return <MoonStar size={size} />;
}

function ZmanimGrid({ z, title, compact }: { z: ZmanimDay; title?: string; compact?: boolean }) {
  const items = [
    { label: 'עלות השחר', value: z.alot_label },
    { label: 'הנץ החמה', value: z.sunrise_label },
    { label: 'חצות היום', value: z.chatzot_label },
    { label: 'שקיעה', value: z.sunset_label },
    { label: 'צאת הכוכבים', value: z.tzeit_label },
  ];
  return (
    <div className={cx('zmanim-box', compact && 'is-compact')}>
      {title ? <div className="zmanim-box-title">{title}</div> : null}
      <div className="zmanim-box-grid">
        {items.map((item) => (
          <div key={item.label} className="zmanim-item">
            <span className="zmanim-label">{item.label}</span>
            <span className="zmanim-value" dir="ltr">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ShulSkeleton() {
  return (
    <div className="container shul-page-skeleton">
      <SkeletonBlock height={22} className="sk-w25" style={{ marginBottom: 18 }} />
      <SkeletonBlock height={280} className="sk-rounded-lg" />
      <div className="shul-skeleton-grid">
        <SkeletonBlock height={460} className="sk-rounded-lg" />
        <div>
          <SkeletonBlock height={200} className="sk-rounded-lg" />
          <SkeletonBlock height={200} className="sk-rounded-lg" style={{ marginTop: 18 }} />
        </div>
      </div>
    </div>
  );
}

export default function ShulPage() {
  const { id } = useParams<{ id: string }>();
  const [payload, setPayload] = useState<ShulPagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [openAnnouncement, setOpenAnnouncement] = useState<PublicAnnouncement | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const data = await api<ShulPagePayload>(`/api/public/shuls/${encodeURIComponent(id)}`);
      setPayload(data);
      setSelectedDate(data.days[0]?.date ?? data.today);
    } catch (err) {
      if (err instanceof RequestError && err.status === 404) {
        setNotFound(true);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [load]);

  if (loading) {
    return (
      <div className="shul-page">
        <ShulSkeleton />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="container page-narrow shul-missing">
        <div className="empty-card">
          <div className="empty-card-icon"><Landmark size={28} /></div>
          <h3>בית הכנסת לא נמצא</h3>
          <p>ייתכן שהקישור שגוי או שבית הכנסת אינו פעיל יותר.</p>
          <Link to="/#shuls" className="btn btn-primary">
            <ArrowRight size={17} />
            <span className="btn-label">לכל בתי הכנסת</span>
          </Link>
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="container page-narrow" style={{ paddingTop: 60 }}>
        <ErrorPanel message={error ?? 'לא נמצאו נתונים'} onRetry={() => void load()} />
      </div>
    );
  }

  const { shul, days, meta, shabbat, announcements } = payload;
  const selectedDay: DaySchedule | undefined = days.find((d) => d.date === selectedDate) ?? days[0];
  const grouped = selectedDay
    ? TEFILLAH_ORDER.map((tefillah) => ({
        tefillah,
        items: selectedDay.occurrences.filter((o) => o.tefillah === tefillah),
      })).filter((g) => g.items.length > 0)
    : [];
  const totalPrayers = selectedDay?.occurrences.length ?? 0;
  const plainDirectionsUrl = `https://www.google.com/maps/search/?api=1&query=${shul.latitude},${shul.longitude}`;

  return (
    <div className="shul-page">
      <div className="container shul-topbar">
        <Link to="/#shuls" className="back-link">
          <ArrowRight size={17} />
          כל בתי הכנסת
        </Link>
        <Link to="/#upcoming" className="back-link back-link-soft">
          <Clock3 size={16} />
          תפילות קרובות בעיר
        </Link>
      </div>

      {/* ============================ SHUL HERO ============================ */}
      <section className="container">
        <div className="shul-hero">
          <div className="shul-hero-cover">
            <CoverArt
              imageUrl={shul.image_url}
              imageAlt={shul.image_alt || shul.name}
              name={shul.name}
              seed={shul.cover_seed}
              priority
            />
            <div className="shul-hero-shade" aria-hidden="true" />
            <div className="shul-hero-content">
              <div className="shul-hero-badges">
                {isKnownNusach(shul.nusach) ? <span className="shul-hero-badge shul-hero-badge-nusach">{shul.nusach}</span> : null}
                {shul.neighborhood ? <span className="shul-hero-badge"><MapPin size={14} /> {shul.neighborhood}</span> : null}
              </div>
              <h1 className="shul-hero-title">{shul.name}</h1>
              <div className="shul-hero-address">
                <MapPin size={17} />
                {shul.address && shul.address !== shul.neighborhood
                  ? `${shul.address}, ${shul.neighborhood || meta.city_name}`
                  : shul.neighborhood || meta.city_name}
              </div>
            </div>
          </div>

          <div className="shul-hero-actions">
            {shul.phone ? (
              <a href={formatPhoneHref(shul.phone)} className="btn btn-primary">
                <Phone size={17} />
                <span className="btn-label">{shul.phone}</span>
              </a>
            ) : null}
            <a href={plainDirectionsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
              <Navigation size={17} />
              <span className="btn-label">ניווט למיקום</span>
            </a>
            {meta.assistant.enabled ? (
              <Button
                variant="soft"
                icon={<Sparkles size={17} />}
                onClick={() => window.dispatchEvent(new Event('open-assistant'))}
              >
                שאלו את העוזר
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="container shul-page-grid">
        {/* ============================ MAIN COLUMN ============================ */}
        <div className="shul-main-col">
          <section className="card schedule-card">
            <div className="card-head">
              <div>
                <h2 className="card-title">זמני התפילות</h2>
              </div>
              <span className="schedule-note">
                <Clock3 size={14} />
                מתעדכן אוטומטית
              </span>
            </div>

            <div className="day-tabs" role="tablist" aria-label="בחירת יום">
              {days.map((day) => {
                const active = day.date === selectedDay?.date;
                return (
                  <button
                    key={day.date}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={cx('day-tab', active && 'is-active', day.is_shabbat && 'is-shabbat', day.holiday_name && 'is-holiday')}
                    onClick={() => setSelectedDate(day.date)}
                  >
                    <span className="day-tab-label">{day.label}</span>
                    <span className="day-tab-weekday">{day.weekday_name}</span>
                    <span className="day-tab-date">{formatYmdNoYear(day.date)}</span>
                  </button>
                );
              })}
            </div>

            {selectedDay ? (
              <div className="day-panel">
                <div className="day-panel-head">
                  <div className="day-panel-title-wrap">
                    <div className="day-panel-title">
                      {selectedDay.label}
                      <span className="day-panel-date">
                        {formatWeekday(selectedDay.date)}, {formatYmd(selectedDay.date)}
                      </span>
                    </div>
                    <div className="day-panel-hebrew">{selectedDay.hebrew_date}</div>
                  </div>
                  <div className="day-panel-badges">
                    {selectedDay.holiday_name ? (
                      <span className="day-badge day-badge-holiday"><Sparkles size={13} /> {selectedDay.holiday_name}</span>
                    ) : null}
                    {selectedDay.parsha ? (
                      <span className="day-badge day-badge-parsha">פרשת {selectedDay.parsha}</span>
                    ) : null}
                    {selectedDay.is_shabbat ? (
                      <span className="day-badge day-badge-shabbat">שבת</span>
                    ) : null}
                  </div>
                </div>

                {totalPrayers === 0 ? (
                  <div className="schedule-empty">
                    <MoonStar size={24} />
                    <div>
                      <div className="schedule-empty-title">לא פורסמו תפילות ליום זה</div>
                      <div className="schedule-empty-text">אפשר לבחור יום אחר בלשוניות למעלה, או לפנות לבית הכנסת לפרטים.</div>
                    </div>
                  </div>
                ) : (
                  <div className="tefillah-groups">
                    {grouped.map(({ tefillah, items }) => {
                      const metaT = TEFILLAH_META[tefillah];
                      return (
                        <div key={tefillah} className={cx('tefillah-group', `tone-${metaT.tone}`)}>
                          <div className="tefillah-group-head">
                            <span className="tefillah-group-icon" aria-hidden="true">
                              <TefillahIcon tefillah={tefillah} size={18} />
                            </span>
                            <span className="tefillah-group-title">{metaT.label}</span>
                            <span className="tefillah-group-count">{items.length} {items.length === 1 ? 'מניין' : 'מניינים'}</span>
                            <span className="tefillah-group-line" aria-hidden="true" />
                          </div>
                          <div className="tefillah-group-items">
                            {items.map((occ) => (
                              <div key={occ.key} className={cx('tefillah-occ', `tone-${metaT.tone}`, occ.is_override && 'is-override')}>
                                <div className="tefillah-occ-time" dir="ltr">{occ.time_label}</div>
                                <div className="tefillah-occ-info">
                                  <div className="tefillah-occ-label">{occ.minyan_label}</div>
                                  <div className="tefillah-occ-tags">
                                    {occ.is_override ? (
                                      <span className="prayer-tag prayer-tag-override">
                                        <Sparkles size={12} />
                                        {occ.override_kind === 'add' ? 'מניין חד־פעמי' : 'שינוי חד־פעמי'}
                                      </span>
                                    ) : null}
                                    {!occ.is_override && occ.time_source === 'global' ? (
                                      <span className="prayer-tag">לפי הכלל הכללי</span>
                                    ) : null}
                                    {occ.date === payload.today && occ.relative ? (
                                      <span className="shul-occ-rel">{occ.relative}</span>
                                    ) : null}
                                  </div>
                                  {occ.note ? (
                                    <div className="shul-occ-note">
                                      <Info size={13} />
                                      {occ.note}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="schedule-zmanim">
                  <ZmanimGrid z={selectedDay.zmanim} title="זמני היום ההלכתיים" />
                </div>
              </div>
            ) : null}

            <div className="card-foot-note">
              <Info size={14} />
              <span>
                הזמנים מחושבים אוטומטית לפי לוח בית הכנסת והכללים העירוניים. שינויים חד־פעמיים
                מוצגים בתגית נפרדת ואינם משנים את הלוח הקבוע.
              </span>
            </div>
          </section>

          {announcements.length > 0 ? (
            <section className="shul-announces">
              <div className="shul-section-head">
                <div>
                  <h2 className="card-title">הודעות</h2>
                </div>
              </div>
              <div className="announce-grid announce-grid-single">
                {announcements.map((a) => (
                  <AnnouncementCard key={a.id} announcement={a} onOpen={setOpenAnnouncement} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        {/* ============================== SIDEBAR ============================== */}
        <aside className="shul-side-col">
          {shabbat ? (
            <section className="card shabbat-card">
              <div className="shabbat-card-head">
                <div className="shabbat-icon" aria-hidden="true"><Flame size={19} /></div>
                <div>
                  <div className="shabbat-kicker">שבת הקרובה</div>
                  <div className="shabbat-title">
                    {shabbat.parsha ? `פרשת ${shabbat.parsha}` : 'שבת שלום'}
                  </div>
                  {shabbat.holiday ? <div className="shabbat-holiday">{shabbat.holiday}</div> : null}
                </div>
              </div>
              <div className="shabbat-times">
                <div className="shabbat-time-row">
                  <span className="shabbat-time-label">
                    <Sunset size={15} />
                    הדלקת נרות · {formatWeekday(shabbat.friday_date)} {formatYmdNoYear(shabbat.friday_date)}
                  </span>
                  <span className="shabbat-time-value" dir="ltr">{formatMsTime(shabbat.candle_ms)}</span>
                </div>
                <div className="shabbat-time-row">
                  <span className="shabbat-time-label">
                    <MoonStar size={15} />
                    צאת השבת · {formatWeekday(shabbat.saturday_date)} {formatYmdNoYear(shabbat.saturday_date)}
                  </span>
                  <span className="shabbat-time-value" dir="ltr">{formatMsTime(shabbat.havdalah_ms)}</span>
                </div>
              </div>
            </section>
          ) : null}

          <section className="card zmanim-card">
            <div className="card-head card-head-tight">
              <h3 className="card-title card-title-sm">זמני היום</h3>
              <span className="zmanim-card-date">{formatWeekday(payload.today)}, {formatYmdNoYear(payload.today)}</span>
            </div>
            <ZmanimGrid z={payload.zmanim_today} compact />
          </section>

          <section className="card info-card">
            <h3 className="card-title card-title-sm">פרטי בית הכנסת</h3>
            <ul className="info-list">
              <li>
                <span className="info-icon"><MapPin size={16} /></span>
                <div>
                  <div className="info-label">מיקום</div>
                  <div className="info-value">{placeLabel(shul.neighborhood, shul.address)}</div>
                </div>
              </li>
              {isKnownNusach(shul.nusach) ? (
                <li>
                  <span className="info-icon"><Landmark size={16} /></span>
                  <div>
                    <div className="info-label">נוסח התפילה</div>
                    <div className="info-value">{shul.nusach}</div>
                  </div>
                </li>
              ) : null}
              {shul.phone ? (
                <li>
                  <span className="info-icon"><Phone size={16} /></span>
                  <div>
                    <div className="info-label">טלפון</div>
                    <a className="info-value info-link" href={formatPhoneHref(shul.phone)} dir="ltr">{shul.phone}</a>
                  </div>
                </li>
              ) : null}
              {shul.contact_name ? (
                <li>
                  <span className="info-icon"><UserRound size={16} /></span>
                  <div>
                    <div className="info-label">איש קשר</div>
                    <div className="info-value">{shul.contact_name}</div>
                  </div>
                </li>
              ) : null}
            </ul>
            {shul.description ? (
              <div className="info-description">
                <div className="info-label">אודות בית הכנסת</div>
                <p>{shul.description}</p>
              </div>
            ) : null}
            <a
              href={plainDirectionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-soft btn-block"
            >
              <Navigation size={16} />
              <span className="btn-label">פתיחה במפות וניווט</span>
            </a>
          </section>

          <Link to="/#upcoming" className="side-link-card">
            <span className="side-link-icon"><CalendarDays size={19} /></span>
            <span>
              <span className="side-link-title">לכל התפילות הקרובות</span>
            </span>
            <ArrowLeft size={17} />
          </Link>
        </aside>
      </div>

      <AnnouncementModal announcement={openAnnouncement} onClose={() => setOpenAnnouncement(null)} />
    </div>
  );
}
