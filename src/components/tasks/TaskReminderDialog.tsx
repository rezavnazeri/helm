import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '@/components/Icon';
import { useI18n } from '@/i18n/useI18n';
import type { TaskItem } from '@/types/tasks';

interface TaskReminderDialogProps {
  task: TaskItem;
  onSave: (reminderAt: number) => Promise<void> | void;
  onRemove: () => Promise<void> | void;
  onClose: () => void;
}

const pad = (value: number) => String(value).padStart(2, '0');
const dateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const TaskReminderDialog: React.FC<TaskReminderDialogProps> = ({ task, onSave, onRemove, onClose }) => {
  const { t, locale } = useI18n();
  const today = useMemo(() => new Date(), []);
  const maxDate = useMemo(() => new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()), [today]);
  const initialDate = task.reminderAt ? new Date(task.reminderAt) : today;
  const initialMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const initialMaxMonth = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
  const safeInitialDate = initialDate < initialMonth ? today : initialDate > maxDate ? maxDate : initialDate;
  const [selectedDate, setSelectedDate] = useState(safeInitialDate);
  const [hours, setHours] = useState(task.reminderAt ? pad(initialDate.getHours()) : pad(today.getHours()));
  const [minutes, setMinutes] = useState(task.reminderAt ? pad(initialDate.getMinutes()) : pad(today.getMinutes()));
  const [timeError, setTimeError] = useState(false);
  const [permissionError, setPermissionError] = useState(false);
  const [saving, setSaving] = useState(false);

  const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  const firstDayOffset = (monthStart.getDay() + 6) % 7;
  const daysInMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-US', {
    month: 'long', year: 'numeric',
  }).format(selectedDate);
  const weekdayLabels = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(2024, 0, 1 + index);
    return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', { weekday: 'short' }).format(date);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const changeMonth = (amount: number) => {
    const next = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + amount, 1);
    if (next < initialMonth || next > initialMaxMonth) return;
    const day = Math.min(selectedDate.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate());
    setSelectedDate(new Date(next.getFullYear(), next.getMonth(), day));
  };

  const requestNotificationPermission = async (): Promise<boolean> => {
    if (typeof chrome === 'undefined' || !chrome.permissions) return true;
    try {
      return await chrome.permissions.request({ permissions: ['notifications'] });
    } catch {
      return false;
    }
  };

  const save = async () => {
    const normalizedHours = hours.length === 1 ? `0${hours}` : hours;
    const normalizedMinutes = minutes.length === 1 ? `0${minutes}` : minutes;
    const time = `${normalizedHours}:${normalizedMinutes}`;
    if (!TIME_PATTERN.test(time)) {
      setTimeError(true);
      return;
    }

    setSaving(true);
    const granted = await requestNotificationPermission();
    if (!granted) {
      setPermissionError(true);
      setSaving(false);
      return;
    }

    setHours(normalizedHours);
    setMinutes(normalizedMinutes);
    const [hour, minute] = time.split(':').map(Number);
    const reminderAt = new Date(
      selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate(), hour, minute,
    ).getTime();
    try {
      await onSave(reminderAt);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    await onRemove();
    onClose();
  };

  return createPortal(
    <div className="task-reminder-backdrop" onPointerDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="task-reminder-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('tasks.setReminder')}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="task-calendar-header">
          <button type="button" className="card-icon-button" aria-label={t('tasks.previousMonth')}
            disabled={selectedDate.getFullYear() === today.getFullYear() && selectedDate.getMonth() === today.getMonth()}
            onClick={() => changeMonth(-1)}>
            <Icon name="chevron-down" size={15} className="task-calendar-previous" />
          </button>
          <strong>{monthLabel}</strong>
          <button type="button" className="card-icon-button" aria-label={t('tasks.nextMonth')}
            disabled={selectedDate.getFullYear() === maxDate.getFullYear() && selectedDate.getMonth() === maxDate.getMonth()}
            onClick={() => changeMonth(1)}>
            <Icon name="chevron-down" size={15} className="task-calendar-next" />
          </button>
        </div>

        <div className="task-calendar-grid task-calendar-weekdays">
          {weekdayLabels.map((label, index) => <span key={index}>{label}</span>)}
        </div>
        <div className="task-calendar-grid">
          {Array.from({ length: 42 }, (_, index) => {
            const day = index - firstDayOffset + 1;
            const inMonth = day >= 1 && day <= daysInMonth;
            const date = inMonth ? new Date(selectedDate.getFullYear(), selectedDate.getMonth(), day) : null;
            const disabled = !date || date > maxDate;
            const selected = date ? dateKey(date) === dateKey(selectedDate) : false;
            const isToday = date ? dateKey(date) === dateKey(today) : false;
            return (
              <button
                key={index}
                type="button"
                className={`task-calendar-day${selected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                disabled={disabled}
                onClick={() => date && setSelectedDate(date)}
              >
                {inMonth ? new Intl.NumberFormat(locale === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-US').format(day) : ''}
              </button>
            );
          })}
        </div>

        <label className="task-time-field">
          <span>{t('tasks.time')} <small>{t('tasks.timeFormatHint')}</small></span>
          <div className="task-time-inputs">
            <input type="text" inputMode="numeric" aria-label={t('tasks.hours')} placeholder="HH" maxLength={2}
              value={hours} aria-invalid={timeError}
              onChange={(event) => { setHours(event.target.value.replace(/\D/g, '').slice(0, 2)); setTimeError(false); }}
              onBlur={() => { if (hours.length === 1) setHours(`0${hours}`); }} />
            <span>:</span>
            <input type="text" inputMode="numeric" aria-label={t('tasks.minutes')} placeholder="MM" maxLength={2}
              value={minutes} aria-invalid={timeError}
              onChange={(event) => { setMinutes(event.target.value.replace(/\D/g, '').slice(0, 2)); setTimeError(false); }}
              onBlur={() => { if (minutes.length === 1) setMinutes(`0${minutes}`); }} />
          </div>
        </label>
        {timeError && <p className="task-picker-error">{t('tasks.invalidTime')}</p>}
        {permissionError && <p className="task-picker-error">{t('tasks.notificationPermission')}</p>}
        <div className="task-picker-actions">
          {task.reminderAt !== null && (
            <button type="button" className="task-picker-remove" onClick={() => void remove()}>{t('tasks.removeReminder')}</button>
          )}
          <button type="button" className="task-picker-cancel" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="task-picker-save" disabled={saving} onClick={() => void save()}>{t('common.save')}</button>
        </div>
      </section>
    </div>,
    document.body,
  );
};

export default TaskReminderDialog;
