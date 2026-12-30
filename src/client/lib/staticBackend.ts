import type { HomePayload, Occurrence, ShulPagePayload, UpcomingPayload } from '../../shared/types';
import { RequestError } from './requestError';

export const isStaticSite = import.meta.env.VITE_STATIC_SITE === '1';

interface StaticData {
  generated_at: number;
  home: HomePayload;
  shuls: Record<string, ShulPagePayload>;
}

let dataPromise: Promise<StaticData> | null = null;

function relativeLabel(actualMs: number, nowMs: number): string {
  const diff = Math.round((actualMs - nowMs) / 60000);
  if (Math.abs(diff) < 1) return 'עכשיו';
  if (diff > 0) {
    if (diff < 60) return `בעוד ${diff} דק׳`;
    const hours = Math.floor(diff / 60);
    const mins = diff % 60;
    return mins === 0 ? `בעוד ${hours} שע׳` : `בעוד ${hours} שע׳ ו־${mins} דק׳`;
  }
  const past = Math.abs(diff);
  if (past < 60) return `החל לפני ${past} דק׳`;
  const hours = Math.floor(past / 60);
  return `החל לפני ${hours} שע׳`;
}

function loadData(): Promise<StaticData> {
  if (!dataPromise) {
    const base = import.meta.env.BASE_URL || '/';
    dataPromise = fetch(`${base}static-data.json`, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new RequestError('לא ניתן לטעון את נתוני האתר.', res.status, 'network');
        return res.json() as Promise<StaticData>;
      })
      .catch((err) => {
        dataPromise = null;
        if (err instanceof RequestError) throw err;
        throw new RequestError('לא ניתן לטעון את נתוני האתר. יש לבדוק את החיבור לאינטרנט ולנסות שוב.', 0, 'network');
      });
  }
  return dataPromise;
}

function refreshOccurrence(occ: Occurrence, nowMs: number): Occurrence {
  return { ...occ, relative: relativeLabel(occ.actual_ms, nowMs) };
}

function refreshedHome(data: StaticData, nowMs: number): HomePayload {
  const upcoming = data.home.upcoming
    .filter((o) => o.actual_ms >= nowMs)
    .map((o) => refreshOccurrence(o, nowMs));
  const shuls = data.home.shuls.map((s) => ({
    ...s,
    next_prayer: upcoming.find((o) => o.shul_id === s.id) ?? null,
  }));
  return {
    ...data.home,
    server_now: nowMs,
    meta: { ...data.home.meta, assistant: { ...data.home.meta.assistant, enabled: false } },
    shuls,
    upcoming,
  };
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function refreshShul(payload: ShulPagePayload, nowMs: number): ShulPagePayload {
  return {
    ...payload,
    server_now: nowMs,
    meta: { ...payload.meta, assistant: { ...payload.meta.assistant, enabled: false } },
    days: payload.days.map((day) => ({
      ...day,
      occurrences: day.occurrences.map((occ) => refreshOccurrence(occ, nowMs)),
    })),
  };
}

async function staticUpcoming(data: StaticData, path: string, nowMs: number): Promise<UpcomingPayload> {
  const url = new URL(path, 'http://static.local');
  const neighborhood = (url.searchParams.get('neighborhood') ?? '').trim();
  const latRaw = url.searchParams.get('lat');
  const lonRaw = url.searchParams.get('lon');
  const lat = latRaw !== null && latRaw !== '' ? Number(latRaw) : null;
  const lon = lonRaw !== null && lonRaw !== '' ? Number(lonRaw) : null;
  const home = refreshedHome(data, nowMs);
  const shulMap = new Map(home.shuls.map((s) => [s.id, s]));

  let upcoming = home.upcoming;
  let mode: UpcomingPayload['location']['mode'] = 'all';
  let label = 'כל רחבי העיר';
  let selectedNeighborhood: string | null = null;
  let selectedLat: number | null = null;
  let selectedLon: number | null = null;

  if (lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    mode = 'geo';
    label = 'מיקומכם הנוכחי';
    selectedLat = lat;
    selectedLon = lon;
    upcoming = upcoming
      .map((occ) => {
        const shul = shulMap.get(occ.shul_id);
        if (!shul) return { ...occ, distance_km: null };
        return { ...occ, distance_km: haversineKm(lat, lon, shul.latitude, shul.longitude) };
      })
      .filter((occ) => (occ.distance_km ?? Infinity) <= 12)
      .sort((a, b) => a.actual_ms - b.actual_ms);
  } else if (neighborhood) {
    mode = 'neighborhood';
    label = `שכונת ${neighborhood}`;
    selectedNeighborhood = neighborhood;
    upcoming = upcoming.filter((occ) => occ.neighborhood === neighborhood);
  }

  return {
    server_now: nowMs,
    location: {
      mode,
      label,
      neighborhood: selectedNeighborhood,
      lat: selectedLat,
      lon: selectedLon,
    },
    upcoming,
    neighborhoods: home.meta.neighborhoods,
  };
}

export async function staticApi<T>(path: string, method: string, body?: unknown): Promise<T> {
  const data = await loadData();
  const nowMs = Date.now();
  const pathname = path.split('?')[0];

  if (method === 'GET') {
    if (pathname === '/api/public/home') return refreshedHome(data, nowMs) as T;
    if (pathname === '/api/public/meta') return refreshedHome(data, nowMs).meta as T;
    if (pathname === '/api/public/prayers/upcoming') return (await staticUpcoming(data, path, nowMs)) as T;
    const shulMatch = /^\/api\/public\/shuls\/([^/]+)$/.exec(pathname);
    if (shulMatch) {
      let id = shulMatch[1];
      try {
        id = decodeURIComponent(id);
      } catch {
        /* keep raw id */
      }
      const payload = data.shuls[id];
      if (!payload) throw new RequestError('בית הכנסת לא נמצא', 404, 'not_found');
      return refreshShul(payload, nowMs) as T;
    }
    if (pathname.startsWith('/api/public/')) throw new RequestError('הנתיב המבוקש לא נמצא', 404, 'not_found');
  }

  if (method === 'POST' && pathname === '/api/public/assistant') {
    void body;
    throw new RequestError('העוזר החכם פועל באתר המלא של המערכת. גרסת GitHub Pages היא תצוגה ציבורית לקריאה בלבד.', 503, 'static_preview');
  }

  throw new RequestError('אזור הניהול והפעולות הדינמיות פועלים באתר המלא של המערכת. גרסת GitHub Pages היא תצוגה ציבורית לקריאה בלבד.', 503, 'static_preview');
}
