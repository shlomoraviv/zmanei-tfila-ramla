import type {
  Anchor,
  AnnouncementStatus,
  AnnouncementType,
  ApprovalMode,
  DayType,
  OverrideKind,
  Role,
  Tefillah,
  TimeSource,
} from './constants';

export interface FbUser {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export interface TimeSpec {
  kind: 'fixed' | 'halachic';
  fixed_time: string | null;
  anchor: Anchor | null;
  offset_min: number;
}

export interface GlobalPrayerDefaults {
  shacharit: Record<DayType, TimeSpec>;
  mincha: Record<DayType, TimeSpec>;
  maariv: Record<DayType, TimeSpec>;
}

export interface PublicationPolicy {
  gabai_manager: Record<AnnouncementType, ApprovalMode>;
  gabai_regional: Record<AnnouncementType, ApprovalMode>;
}

export interface AssistantSettings {
  enabled: boolean;
  model: string;
  greeting: string;
  instructions: string;
  suggested_questions: string[];
  daily_per_ip: number;
  daily_global: number;
  monthly_global: number;
  max_output_tokens: number;
  temperature: number;
  fallback_enabled: boolean;
}

export interface HalachicSettings {
  city_name: string;
  city_lat: number;
  city_lon: number;
  tzeit_method: 'degrees_8_5' | 'degrees_7_083' | 'minutes_72';
  candle_minutes: number;
}

export interface AppSettings {
  prayer_defaults: GlobalPrayerDefaults;
  publication_policy: PublicationPolicy;
  assistant: AssistantSettings;
  halachic: HalachicSettings;
}

export interface DbUser {
  id: string;
  auth_sub: string | null;
  username: string | null;
  password_hash: string | null;
  email: string | null;
  name: string;
  role: Role;
  active: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  auth_sub: string | null;
  username?: string | null;
}

export interface ShulRow {
  id: string;
  name: string;
  neighborhood: string;
  address: string;
  description: string;
  nusach: string;
  phone: string;
  contact_name: string;
  image_key: string | null;
  image_alt: string;
  latitude: number;
  longitude: number;
  cover_seed: number;
  sort_order: number;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface MinyanRow {
  id: string;
  shul_id: string;
  tefillah: Tefillah;
  label: string;
  sort_order: number;
  active: number;
  time_source: TimeSource;
  days_mask: number;
  created_at: string;
  updated_at: string;
}

export interface RuleRow extends TimeSpec {
  id: string;
  minyan_id: string;
  day_type: DayType;
  weekdays: string;
  created_at: string;
  updated_at: string;
}

export interface MinyanRuleInput extends TimeSpec {
  day_type: DayType;
  weekdays: number[];
}

export interface OverrideRow {
  id: string;
  shul_id: string;
  target_minyan_id: string | null;
  kind: OverrideKind;
  start_date: string;
  end_date: string;
  tefillah: Tefillah | null;
  label: string | null;
  time_kind: 'fixed' | 'halachic';
  fixed_time: string | null;
  anchor: Anchor | null;
  offset_min: number;
  note: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OverrideInput {
  target_minyan_id: string | null;
  kind: OverrideKind;
  start_date: string;
  end_date: string;
  tefillah: Tefillah | null;
  label: string | null;
  time_kind: 'fixed' | 'halachic';
  fixed_time: string | null;
  anchor: Anchor | null;
  offset_min: number;
  note: string;
}

export interface AssignmentRow {
  user_id: string;
  shul_id: string;
  can_edit_details: number;
  can_edit_times: number;
  can_manage_announcements: number;
}

export interface ShulPermissions {
  can_edit_details: boolean;
  can_edit_times: boolean;
  can_manage_announcements: boolean;
  can_manage_shul: boolean;
}

export interface AdminUserDto {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  active: boolean;
  linked: boolean;
  has_password: boolean;
  created_at: string;
  last_login_at: string | null;
  assignments: Array<{
    shul_id: string;
    shul_name: string;
    can_edit_details: boolean;
    can_edit_times: boolean;
    can_manage_announcements: boolean;
  }>;
  invite_pending: boolean;
  invite_expires_at: string | null;
}

export interface AnnouncementRow {
  id: string;
  title: string;
  body_html: string;
  excerpt: string;
  scope: 'city' | 'shul';
  shul_id: string | null;
  shul_name: string | null;
  type: AnnouncementType;
  status: AnnouncementStatus;
  rejection_reason: string | null;
  pinned: number;
  publish_at: string;
  expires_at: string | null;
  author_id: string | null;
  author_name: string;
  author_role: Role | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnouncementDto extends Omit<AnnouncementRow, 'pinned'> {
  pinned: boolean;
  effective_status: 'pending' | 'scheduled' | 'published' | 'expired' | 'rejected';
  can_edit: boolean;
  can_delete: boolean;
  can_approve: boolean;
}

export interface PublicAnnouncement {
  id: string;
  title: string;
  body_html: string;
  excerpt: string;
  scope: 'city' | 'shul';
  shul_id: string | null;
  shul_name: string | null;
  type: AnnouncementType;
  pinned: boolean;
  publish_at: string;
  expires_at: string | null;
}

export interface ShabbatInfo {
  friday_date: string;
  saturday_date: string;
  candle_ms: number;
  havdalah_ms: number;
  parsha: string | null;
  holiday: string | null;
}

export interface ZmanimDay {
  date: string;
  alot_ms: number;
  sunrise_ms: number;
  chatzot_ms: number;
  sunset_ms: number;
  tzeit_ms: number;
  alot_label: string;
  sunrise_label: string;
  chatzot_label: string;
  sunset_label: string;
  tzeit_label: string;
}

export interface Occurrence {
  key: string;
  shul_id: string;
  shul_name: string;
  neighborhood: string;
  address: string;
  nusach: string;
  tefillah: Tefillah;
  minyan_label: string;
  time_label: string;
  actual_ms: number;
  date: string;
  is_override: boolean;
  override_kind: OverrideKind | 'regular';
  note: string | null;
  time_source: TimeSource | 'override';
  distance_km: number | null;
  relative: string;
}

export interface ShulSummary {
  id: string;
  name: string;
  neighborhood: string;
  address: string;
  nusach: string;
  description: string;
  phone: string;
  contact_name: string;
  image_url: string | null;
  image_alt: string;
  latitude: number;
  longitude: number;
  cover_seed: number;
  next_prayer: Occurrence | null;
  prayers_today: number;
  distance_km: number | null;
}

export interface DaySchedule {
  date: string;
  weekday: number;
  weekday_name: string;
  hebrew_date: string;
  label: string;
  holiday_name: string | null;
  parsha: string | null;
  day_type: DayType;
  is_shabbat: boolean;
  occurrences: Occurrence[];
  zmanim: ZmanimDay;
}

export interface ShulDetail extends Omit<ShulSummary, 'next_prayer' | 'prayers_today' | 'distance_km'> {
  active: boolean;
}

export interface PublicMeta {
  app_name: string;
  city_name: string;
  neighborhoods: string[];
  nusachim: string[];
  assistant: {
    enabled: boolean;
    configured: boolean;
    greeting: string;
    suggested_questions: string[];
  };
}

export interface HomePayload {
  server_now: number;
  today: string;
  hebrew_date: string;
  holiday_name: string | null;
  day_type: DayType;
  zmanim: ZmanimDay;
  meta: PublicMeta;
  shuls: ShulSummary[];
  upcoming: Occurrence[];
  all_upcoming_count: number;
  announcements: PublicAnnouncement[];
  stats: { shuls: number; prayers_today: number; active_announcements: number; neighborhoods: number };
}

export interface UpcomingPayload {
  server_now: number;
  location: { mode: 'geo' | 'neighborhood' | 'all'; label: string; neighborhood: string | null; lat: number | null; lon: number | null };
  upcoming: Occurrence[];
  neighborhoods: string[];
}

export interface ShulPagePayload {
  server_now: number;
  today: string;
  meta: PublicMeta;
  shul: ShulDetail;
  days: DaySchedule[];
  zmanim_today: ZmanimDay;
  shabbat: ShabbatInfo | null;
  announcements: PublicAnnouncement[];
}

export interface AdminShulSummary {
  id: string;
  name: string;
  neighborhood: string;
  address: string;
  nusach: string;
  image_url: string | null;
  cover_seed: number;
  active: boolean;
  minyan_count: number;
  global_count: number;
  custom_count: number;
  override_count: number;
  pending_announcements: number;
  permissions: ShulPermissions;
  updated_at: string;
}

export interface AdminMinyan extends MinyanRow {
  rules: MinyanRuleInput[];
}

export interface AdminOverride extends Omit<OverrideRow, 'created_by'> {
  target_label: string | null;
  created_by_name: string | null;
  active_today: boolean;
}

export interface AdminShulDetail extends ShulRow {
  image_url: string | null;
  permissions: ShulPermissions;
  minyanim: AdminMinyan[];
  overrides: AdminOverride[];
  today_zmanim: ZmanimDay;
  today_occurrences: Occurrence[];
}

export interface AdminOverview {
  server_now: number;
  user: { name: string; role: Role; role_label: string };
  stats: {
    shuls: number;
    minyanim: number;
    prayers_today_remaining: number;
    active_announcements: number;
    pending_approvals: number;
    users: number | null;
    ai_today: number;
    ai_month: number;
  };
  upcoming_today: Occurrence[];
  recent_activity: Array<{ id: string; user_name: string; action: string; entity_type: string; summary: string; created_at: string }>;
  pending_announcements: AnnouncementDto[];
  assistant: { enabled: boolean; configured: boolean; model: string; keys: number; active_keys: number };
}

export interface AdminSettingsPayload {
  settings: AppSettings;
  users: {
    inherited_by_tefillah: Record<Tefillah, number>;
    custom_by_tefillah: Record<Tefillah, number>;
  };
  assistant_usage: AssistantUsageStats;
}

export interface AiKeyDto {
  id: string;
  label: string;
  masked: string;
  active: boolean;
  usage_count: number;
  success_count: number;
  failure_count: number;
  last_used_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface AssistantUsageStats {
  today_requests: number;
  today_tokens: number;
  month_requests: number;
  month_tokens: number;
  today_global_limit: number;
  monthly_global_limit: number;
  daily_per_ip_limit: number;
}

export interface AssistantRequest {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  neighborhood?: string | null;
  lat?: number | null;
  lon?: number | null;
}

export interface AssistantResponse {
  answer: string;
  mode: 'ai' | 'fallback';
  model: string | null;
  sources: Array<{ id: string; name: string; neighborhood: string }>;
  suggestions: string[];
  notice?: string | null;
}

export interface MePayload {
  authenticated: boolean;
  authorized: boolean;
  profile: { name: string | null; email: string | null } | null;
  user: { id: string; name: string; email: string | null; role: Role; role_label: string } | null;
  needs_setup: boolean;
  setup_configured: boolean;
}

export interface ApiError {
  error: string;
  code?: string;
  fields?: Record<string, string>;
}
