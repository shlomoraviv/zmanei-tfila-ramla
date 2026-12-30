import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  LocateFixed,
  MapPin,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { AssistantRequest, AssistantResponse, PublicMeta } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { cx } from '../lib/format';
import { Button, Spinner } from './ui';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  sources?: AssistantResponse['sources'];
  suggestions?: string[];
  notice?: string | null;
  mode?: 'ai' | 'fallback';
}

interface GeoPoint {
  lat: number;
  lon: number;
}

const geoErrorMessage = (code: number): string => {
  if (code === 1) return 'הדפדפן לא מאשר גישה למיקום. אפשר לבחור שכונה מהרשימה.';
  if (code === 2) return 'לא הצלחנו לזהות את המיקום כרגע. אפשר לבחור שכונה מהרשימה.';
  if (code === 3) return 'ארכה בקשת המיקום. נסו שוב או בחרו שכונה מהרשימה.';
  return 'לא הצלחנו לקבל מיקום. אפשר לבחור שכונה מהרשימה.';
};

export function AssistantWidget() {
  const [meta, setMeta] = useState<PublicMeta['assistant'] | null>(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [neighborhood, setNeighborhood] = useState('');
  const [geo, setGeo] = useState<GeoPoint | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [neighborhoods, setNeighborhoods] = useState<string[]>([]);
  const [configured, setConfigured] = useState(false);
  const counterRef = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const initializedRef = useRef(false);

  const nextId = () => {
    counterRef.current += 1;
    return counterRef.current;
  };

  useEffect(() => {
    let cancelled = false;
    api<PublicMeta>('/api/public/meta')
      .then((m) => {
        if (cancelled) return;
        setMeta(m.assistant);
        setConfigured(m.assistant.configured);
        setNeighborhoods(m.neighborhoods);
        if (!initializedRef.current && m.assistant.enabled) {
          initializedRef.current = true;
          setMessages([
            {
              id: nextId(),
              role: 'assistant',
              text: m.assistant.greeting,
              suggestions: m.assistant.suggested_questions,
              mode: m.assistant.configured ? 'ai' : 'fallback',
            },
          ]);
        }
      })
      .catch(() => {
        /* The assistant stays hidden if public meta is unavailable. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('open-assistant', onOpen);
    return () => window.removeEventListener('open-assistant', onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open, error]);

  const requestLocation = useCallback(() => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError('הדפדפן הזה אינו תומך בשיתוף מיקום. אפשר לבחור שכונה מהרשימה.');
      return;
    }
    if (!window.isSecureContext) {
      setGeoError('שיתוף מיקום זמין רק בחיבור מאובטח (HTTPS). אפשר לבחור שכונה מהרשימה.');
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setNeighborhood('');
        setGeoBusy(false);
        setGeoError(null);
      },
      (err) => {
        setGeoError(geoErrorMessage(err.code));
        setGeoBusy(false);
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 5 * 60 * 1000 },
    );
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || loading) return;
      if (text.length > 500) {
        setError('השאלה ארוכה מדי. אפשר לקצר אותה עד 500 תווים.');
        return;
      }
      setError(null);
      const history = messages
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));
      setMessages((prev) => [...prev, { id: nextId(), role: 'user', text }]);
      setInput('');
      setLoading(true);
      try {
        const body: AssistantRequest = {
          message: text,
          history,
          neighborhood: geo ? null : neighborhood || null,
          lat: geo?.lat ?? null,
          lon: geo?.lon ?? null,
        };
        const res = await api<AssistantResponse>('/api/public/assistant', { method: 'POST', body });
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: 'assistant',
            text: res.answer,
            sources: res.sources,
            suggestions: res.suggestions,
            notice: res.notice,
            mode: res.mode,
          },
        ]);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [geo, loading, messages, neighborhood],
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  const onInputKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  if (!meta || !meta.enabled) return null;

  const locationLabel = geo ? 'מיקום נוכחי' : neighborhood || 'כל העיר';

  return (
    <>
      {!open ? (
        <button
          type="button"
          className="assistant-fab"
          onClick={() => setOpen(true)}
          aria-label="פתיחת העוזר החכם"
        >
          <span className="assistant-fab-icon" aria-hidden="true">
            <Sparkles size={21} />
          </span>
          <span className="assistant-fab-text">
            <span className="assistant-fab-title">העוזר החכם</span>
            <span className="assistant-fab-sub">שאלו על מניינים וזמנים</span>
          </span>
        </button>
      ) : null}

      {open ? (
        <div className="assistant-layer" role="presentation">
          <section className="assistant-panel" role="dialog" aria-modal="false" aria-label="העוזר החכם">
            <header className="assistant-head">
              <div className="assistant-head-icon" aria-hidden="true">
                <Sparkles size={20} />
              </div>
              <div className="assistant-head-text">
                <div className="assistant-title">העוזר החכם</div>
                <div className="assistant-subtitle">
                  {configured ? 'מענה חכם לפי נתוני התפילות באתר' : 'מענה ישיר ומדויק מנתוני האתר'}
                </div>
              </div>
              <button type="button" className="assistant-close" onClick={() => setOpen(false)} aria-label="סגירת העוזר">
                <X size={20} />
              </button>
            </header>

            <div className="assistant-location">
              <div className="assistant-location-row">
                <MapPin size={15} aria-hidden="true" />
                <span className="assistant-location-current">{locationLabel}</span>
                <select
                  className="select assistant-neighborhood"
                  aria-label="בחירת שכונה"
                  value={geo ? '' : neighborhood}
                  onChange={(e) => {
                    setGeo(null);
                    setGeoError(null);
                    setNeighborhood(e.target.value);
                  }}
                >
                  <option value="">{geo ? 'מיקום נוכחי' : 'כל העיר'}</option>
                  {neighborhoods.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
                {geo ? (
                  <button
                    type="button"
                    className="assistant-clear-geo"
                    onClick={() => setGeo(null)}
                  >
                    הסרת מיקום
                  </button>
                ) : (
                  <Button
                    variant="soft"
                    size="sm"
                    icon={geoBusy ? undefined : <LocateFixed size={15} />}
                    loading={geoBusy}
                    onClick={requestLocation}
                  >
                    המיקום שלי
                  </Button>
                )}
              </div>
              {geoError ? <div className="assistant-geo-error" role="alert">{geoError}</div> : null}
            </div>

            <div className="assistant-messages" ref={listRef} aria-live="polite">
              {messages.map((m) => (
                <div key={m.id} className={cx('assistant-msg', m.role === 'user' ? 'is-user' : 'is-assistant')}>
                  {m.role === 'assistant' ? (
                    <span className="assistant-msg-avatar" aria-hidden="true">
                      <Sparkles size={14} />
                    </span>
                  ) : null}
                  <div className="assistant-msg-content">
                    <div className="assistant-bubble">
                      {m.notice ? <div className="assistant-notice">{m.notice}</div> : null}
                      <div className="assistant-text">{m.text}</div>
                      {m.sources && m.sources.length > 0 ? (
                        <div className="assistant-sources">
                          <span className="assistant-sources-label">בתי הכנסת שהוזכרו:</span>
                          <div className="assistant-source-list">
                            {m.sources.map((s) => (
                              <Link
                                key={s.id}
                                to={`/shul/${s.id}`}
                                className="assistant-source"
                                onClick={() => setOpen(false)}
                              >
                                <MapPin size={12} />
                                {s.name}
                                <span className="assistant-source-area">{s.neighborhood}</span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    {m.suggestions && m.suggestions.length > 0 && !loading ? (
                      <div className="assistant-suggestions">
                        {m.suggestions.map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="assistant-suggestion"
                            onClick={() => void send(q)}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}

              {loading ? (
                <div className="assistant-msg is-assistant">
                  <span className="assistant-msg-avatar" aria-hidden="true">
                    <Sparkles size={14} />
                  </span>
                  <div className="assistant-bubble assistant-typing" aria-label="העוזר מנסח תשובה">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              ) : null}

              {error ? (
                <div className="assistant-error" role="alert">
                  <span>{error}</span>
                  {messages.length > 0 && messages[messages.length - 1].role === 'user' ? (
                    <button
                      type="button"
                      className="assistant-retry"
                      onClick={() => void send(messages[messages.length - 1].text)}
                    >
                      ניסיון נוסף
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <form className="assistant-form" onSubmit={onSubmit}>
              <div className="assistant-input-wrap">
                <textarea
                  ref={inputRef}
                  className="assistant-input"
                  rows={1}
                  placeholder="שאלו למשל: מתי יש מנחה עכשיו באזור שלי?"
                  value={input}
                  maxLength={500}
                  disabled={loading}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={onInputKeyDown}
                />
                <button
                  type="submit"
                  className="assistant-send"
                  disabled={loading || !input.trim()}
                  aria-label="שליחת שאלה"
                >
                  {loading ? <Spinner size={18} /> : <Send size={18} />}
                </button>
              </div>
              <div className="assistant-form-foot">
                <span>העוזר עונה לפי זמני התפילות שנשמרו באתר בלבד.</span>
                {input.length > 420 ? <span>{input.length}/500</span> : null}
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
