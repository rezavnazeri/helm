import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '@/components/Icon';
import { useI18n } from '@/i18n/useI18n';
import type { TaskItem } from '@/types/tasks';
import TaskReminderDialog from '@/components/tasks/TaskReminderDialog';

interface TaskDetailsPopoverProps {
  task: TaskItem;
  anchor: HTMLElement;
  onUpdate: (patch: Partial<TaskItem>) => Promise<void> | void;
  onToggle: () => void;
  onClose: () => void;
}

const TaskDetailsPopover: React.FC<TaskDetailsPopoverProps> = ({ task, anchor, onUpdate, onToggle, onClose }) => {
  const { t, locale } = useI18n();
  const popoverRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [position, setPosition] = useState({ left: 12, top: 12, ready: false });

  useLayoutEffect(() => {
    const title = titleRef.current;
    if (title) {
      title.style.height = 'auto';
      title.style.height = `${title.scrollHeight}px`;
    }
  }, [task.title]);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const rect = anchor.getBoundingClientRect();
      const popover = popoverRef.current;
      if (!popover) return;
      const { width, height } = popover.getBoundingClientRect();
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const top = rect.bottom + height + 12 <= window.innerHeight
        ? rect.bottom + 8
        : Math.max(12, rect.top - height - 8);
      setPosition({ left, top, ready: true });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchor]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) || anchor.contains(target)) return;
      if (target instanceof Element && target.closest('.task-reminder-backdrop')) return;
      onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !reminderOpen) onClose();
    };
    window.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [anchor, onClose, reminderOpen]);

  const reminderLabel = task.reminderAt
    ? new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
      dateStyle: 'medium', timeStyle: 'short', hour12: false,
    }).format(task.reminderAt)
    : t('tasks.setReminder');

  return (
    <>
      {createPortal(
        <div
          ref={popoverRef}
          className="task-details-popover"
          style={{ left: position.left, top: position.top, visibility: position.ready ? 'visible' : 'hidden' }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="task-details-heading">
            <button
              type="button"
              className={`task-checkbox${task.completed ? ' is-checked' : ''}`}
              aria-label={task.completed ? t('tasks.markIncomplete') : t('tasks.markComplete')}
              aria-pressed={task.completed}
              onClick={onToggle}
            >
              {task.completed && <Icon name="check" size={13} />}
            </button>
            <textarea
              ref={titleRef}
              className={`task-details-title${task.completed ? ' is-completed' : ''}`}
              aria-label={t('tasks.newTaskTitle')}
              rows={2}
              value={task.title}
              onChange={(event) => void onUpdate({ title: event.target.value })}
            />
          </div>

          <div className="task-reminder-wrap">
            <button type="button" className={`task-reminder-button${task.reminderAt ? ' has-reminder' : ''}`}
              onClick={() => setReminderOpen(true)}>
              <Icon name="clock" size={15} />
              <span>{reminderLabel}</span>
            </button>
          </div>

          <div className="task-description-section">
            <label htmlFor={`task-description-${task.id}`}>{t('tasks.description')}</label>
            <textarea
              id={`task-description-${task.id}`}
              rows={3}
              placeholder={t('tasks.descriptionPlaceholder')}
              value={task.description}
              onChange={(event) => void onUpdate({ description: event.target.value })}
            />
          </div>
        </div>,
        document.body,
      )}

      {reminderOpen && (
        <TaskReminderDialog
          task={task}
          onSave={(reminderAt) => onUpdate({ reminderAt })}
          onRemove={() => onUpdate({ reminderAt: null })}
          onClose={() => setReminderOpen(false)}
        />
      )}
    </>
  );
};

export default TaskDetailsPopover;
