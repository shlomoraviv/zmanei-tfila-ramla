import { useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  Clock3,
  Info,
  MoonStar,
  Pencil,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sunrise,
  Sunset,
  Trash2,
} from 'lucide-react';
import {
  TEFILLAH_LABELS,
  TEFILLAH_ORDER,
  type Tefillah,
} from '../../../shared/constants';
import type { AdminMinyan, AdminShulDetail, GlobalPrayerDefaults } from '../../../shared/types';
import { describeTimeSpec } from '../../../shared/timeSpec';
import { api, errorMessage } from '../../lib/api';
import { cx, maskDays } from '../../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  Notice,
  useToast,
} from '../../components/ui';
import { MinyanModal } from './MinyanModal';
import { globalSummary, ruleLabel } from './scheduleText';

function TefillahGlyph({ tefillah }: { tefillah: Tefillah }) {
  if (tefillah === 'shacharit') return <Sunrise size={18} />;
  if (tefillah === 'mincha') return <Sunset size={18} />;
  return <MoonStar size={18} />;
}

interface ScheduleTabProps {
  shul: AdminShulDetail;
  defaults: GlobalPrayerDefaults;
  onChanged: () => Promise<void> | void;
}

export function ScheduleTab({ shul, defaults, onChanged }: ScheduleTabProps) {
  const toast = useToast();
  const canEdit = shul.permissions.can_edit_times;
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminMinyan | null>(null);
  const [defaultTefillah, setDefaultTefillah] = useState<Tefillah>('shacharit');
  const [deleteTarget, setDeleteTarget] = useState<AdminMinyan | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = (tefillah: Tefillah) => {
    setEditing(null);
    setDefaultTefillah(tefillah);
    setModalOpen(true);
  };

  const openEdit = (minyan: AdminMinyan) => {
    setEditing(minyan);
    setDefaultTefillah(minyan.tefillah);
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/minyanim/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`המניין ״${deleteTarget.label}״ נמחק`);
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const groups = TEFILLAH_ORDER.map((tefillah) => ({
    tefillah,
    items: shul.minyanim
      .filter((m) => m.tefillah === tefillah)
      .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label, 'he')),
  }));

  return (
    <div className="tab-panel">
      {!canEdit ? (
        <Notice tone="warning" icon={<ShieldAlert size={19} />} className="tab-notice">
          אין לך הרשאת עריכת זמני תפילות עבור בית הכנסת הזה. אפשר לצפות בלוח בלבד.
        </Notice>
      ) : null}

      <div className="tab-intro">
        <div>
          <h2 className="tab-title">מניינים ולוח זמנים</h2>
          <p className="tab-sub">
            כל מניין יכול לפעול לפי ברירת המחדל הכללית של המערכת או לפי הגדרה פרטנית משלו.
            שינוי כלל גלובלי לעולם אינו דורס הגדרה פרטנית.
          </p>
        </div>
        {canEdit ? (
          <Button icon={<Plus size={17} />} onClick={() => openCreate('shacharit')}>
            הוספת מניין
          </Button>
        ) : null}
      </div>

      <details className="global-defaults-card">
        <summary>
          <span className="global-defaults-summary-main">
            <SlidersHorizontal size={17} />
            ברירות המחדל הכלליות של המערכת
          </span>
          <ChevronDown size={18} className="details-chevron" />
        </summary>
        <div className="global-defaults-body">
          <div className="global-defaults-grid">
            {TEFILLAH_ORDER.map((t) => (
              <div key={t} className="global-defaults-col">
                <div className="global-defaults-col-title">{TEFILLAH_LABELS[t]}</div>
                {globalSummary(defaults, t).map((row) => (
                  <div key={row.dayType} className="global-defaults-row">
                    <span>{row.label}</span>
                    <strong>{row.value}</strong>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="global-defaults-note">
            <Info size={14} />
            מניינים המוגדרים ״לפי הכלל הכללי״ מתעדכנים אוטומטית מכאן. מניינים עם הגדרה פרטנית אינם מושפעים.
          </p>
        </div>
      </details>

      <div className="minyan-groups">
        {groups.map(({ tefillah, items }) => (
          <section key={tefillah} className={cx('minyan-group', `tone-${tefillah}`)}>
            <div className="minyan-group-head">
              <span className="minyan-group-icon" aria-hidden="true"><TefillahGlyph tefillah={tefillah} /></span>
              <h3 className="minyan-group-title">{TEFILLAH_LABELS[tefillah]}</h3>
              <span className="minyan-group-count">{items.length} {items.length === 1 ? 'מניין' : 'מניינים'}</span>
              <span className="minyan-group-line" aria-hidden="true" />
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Plus size={15} />}
                  onClick={() => openCreate(tefillah)}
                >
                  הוספת מניין
                </Button>
              ) : null}
            </div>

            {items.length === 0 ? (
              <div className="minyan-empty">
                <MoonStar size={19} />
                <span>אין עדיין מניינים ל{TEFILLAH_LABELS[tefillah]} בבית הכנסת הזה.</span>
                {canEdit ? (
                  <button type="button" className="link-btn" onClick={() => openCreate(tefillah)}>
                    הוספת מניין ראשון
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="minyan-list">
                {items.map((m) => {
                  const isGlobal = m.time_source === 'global';
                  return (
                    <article key={m.id} className={cx('minyan-card', !m.active && 'is-inactive')}>
                      <div className="minyan-card-main">
                        <div className="minyan-card-head">
                          <h4 className="minyan-card-label">{m.label}</h4>
                          <div className="minyan-card-badges">
                            {m.active ? (
                              <Badge tone="success" dot>פעיל</Badge>
                            ) : (
                              <Badge tone="neutral" dot>מושבת</Badge>
                            )}
                            {isGlobal ? (
                              <Badge tone="info" icon={<Info size={12} />}>לפי הכלל הכללי</Badge>
                            ) : (
                              <Badge tone="gold" icon={<SlidersHorizontal size={12} />}>הגדרה פרטנית</Badge>
                            )}
                            <span className="minyan-meta-chip">
                              <CalendarDays size={13} />
                              {maskDays(m.days_mask)}
                            </span>
                            <span className="minyan-meta-chip minyan-order">סדר {m.sort_order}</span>
                          </div>
                        </div>

                        <div className="minyan-schedule">
                          {isGlobal ? (
                            globalSummary(defaults, m.tefillah).map((row) => (
                              <div key={row.dayType} className="minyan-schedule-row">
                                <span className="minyan-schedule-day">{row.label}</span>
                                <span className="minyan-schedule-time">
                                  <Clock3 size={14} />
                                  {row.value}
                                </span>
                              </div>
                            ))
                          ) : (
                            m.rules.map((rule, idx) => (
                              <div key={idx} className="minyan-schedule-row">
                                <span className="minyan-schedule-day">{ruleLabel(rule)}</span>
                                <span className="minyan-schedule-time">
                                  <Clock3 size={14} />
                                  {describeTimeSpec(rule)}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      {canEdit ? (
                        <div className="minyan-card-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<Pencil size={15} />}
                            onClick={() => openEdit(m)}
                          >
                            עריכה
                          </Button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            onClick={() => setDeleteTarget(m)}
                            title="מחיקת מניין"
                            aria-label={`מחיקת ${m.label}`}
                          >
                            <Trash2 size={17} />
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>

      <MinyanModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        shulId={shul.id}
        minyan={editing}
        defaultTefillah={defaultTefillah}
        defaults={defaults}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title="מחיקת מניין"
        message={
          <>
            למחוק את המניין <strong>״{deleteTarget?.label}״</strong>?
            <br />
            כללי הזמן והחריגים החד־פעמיים המשויכים אליו יימחקו גם הם. הפעולה אינה ניתנת לביטול.
          </>
        }
        confirmLabel="מחיקת המניין"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (!deleting ? setDeleteTarget(null) : undefined)}
      />
    </div>
  );
}
