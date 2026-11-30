import React, { useCallback, useEffect, useRef, useState } from 'react';
import Card from '@/components/cards/Card';
import CardGrid from '@/components/cards/CardGrid';
import ContextMenu, { type ContextMenuItem } from '@/components/ContextMenu';
import Icon from '@/components/Icon';
import TaskRow from '@/components/tasks/TaskRow';
import TaskDetailsPopover from '@/components/tasks/TaskDetailsPopover';
import { menuRequestFromButton, menuRequestFromContextEvent, type MenuRequest } from '@/components/cards/types';
import { SECTION_ICONS } from '@/constants/sections';
import { useCardStore } from '@/hooks/useCardStore';
import { useCardUi } from '@/hooks/useCardUi';
import { useI18n } from '@/i18n/useI18n';
import { moveTask, TaskStore } from '@/services/taskSpace';
import type { TaskItem } from '@/types/tasks';
import { lastOccupiedIndex } from '@/utils/cardGrid';

const TASK_DRAG_TYPE = 'application/x-helm-task';

interface DraftTask {
  listId: string;
  value: string;
}

interface TasksProps { onAddList: () => void; }

const Tasks: React.FC<TasksProps> = ({ onAddList }) => {
  const { t } = useI18n();
  const { loaded, cells } = useCardStore(TaskStore);
  const { menu, openMenu, closeMenu, renamingId, setRenamingId, cancelRename } = useCardUi();
  const [draft, setDraft] = useState<DraftTask | null>(null);
  const [dragOverList, setDragOverList] = useState<string | null>(null);
  const [insertionTarget, setInsertionTarget] = useState<{ listId: string; taskId: string | null } | null>(null);
  const [activeTask, setActiveTask] = useState<{ listId: string; taskId: string; anchor: HTMLElement } | null>(null);
  const draftRef = useRef<HTMLInputElement>(null);
  const draftFinishedRef = useRef(false);

  useEffect(() => {
    if (draft) draftRef.current?.focus();
  }, [draft]);

  const findTask = (id: string): { listId: string; task: TaskItem } | null => {
    for (const list of cells) {
      const task = list?.tasks.find((item) => item.id === id);
      if (list && task) return { listId: list.id, task };
    }
    return null;
  };

  const commitDraft = useCallback(() => {
    if (!draft || draftFinishedRef.current) return;
    draftFinishedRef.current = true;
    const title = draft.value.trim();
    if (title) {
      const task: TaskItem = {
        id: crypto.randomUUID(),
        title,
        completed: false,
        description: '',
        reminderAt: null,
      };
      void TaskStore.patch(draft.listId, (list) => ({ ...list, tasks: [...list.tasks, task] }));
    }
    setDraft(null);
  }, [draft]);

  useEffect(() => {
    const handleNewList = (event: Event) => {
      const listId = (event as CustomEvent<{ listId?: string }>).detail?.listId;
      if (!listId) return;
      commitDraft();
      draftFinishedRef.current = false;
      void TaskStore.patch(listId, (list) => ({ ...list, collapsed: false })).then(() => {
        setDraft({ listId, value: '' });
      });
    };
    window.addEventListener('helm:new-task-list', handleNewList);
    return () => window.removeEventListener('helm:new-task-list', handleNewList);
  }, [commitDraft]);

  const menuItems = (request: MenuRequest): ContextMenuItem[] | null => {
    if (request.kind === 'card') {
      const list = cells.find((item) => item?.id === request.id);
      if (!list) return null;
      return [
        {
          id: 'rename',
          label: t('tasks.renameList'),
          icon: 'edit',
          onSelect: () => setRenamingId(list.id),
        },
        {
          id: 'delete',
          label: t('tasks.deleteList'),
          icon: 'delete',
          danger: true,
          onSelect: () => void TaskStore.remove(list.id),
        },
      ];
    }

    const found = findTask(request.id);
    if (!found) return null;
    return [
      {
        id: 'rename',
        label: t('tasks.renameTask'),
        icon: 'edit',
        onSelect: () => setRenamingId(found.task.id),
      },
      {
        id: 'delete',
        label: t('tasks.deleteTask'),
        icon: 'delete',
        danger: true,
        onSelect: () => void TaskStore.patch(found.listId, (list) => ({
          ...list,
          tasks: list.tasks.filter((task) => task.id !== found.task.id),
        })),
      },
    ];
  };

  const menuOptions = menu ? menuItems(menu) : null;

  const toggleCompleted = (listId: string, taskId: string) => {
    void TaskStore.patch(listId, (list) => ({
      ...list,
      tasks: list.tasks.map((task) => task.id === taskId
        ? { ...task, completed: !task.completed }
        : task),
    }));
  };

  const handleTaskDragStart = (event: React.DragEvent<HTMLDivElement>, listId: string, taskId: string) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(TASK_DRAG_TYPE, JSON.stringify({ listId, taskId }));
  };

  const handleListDragOver = (event: React.DragEvent<HTMLDivElement>, listId: string) => {
    if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverList(listId);
    const target = event.target instanceof Element ? event.target.closest('[data-task-id]') : null;
    if (!target) setInsertionTarget({ listId, taskId: null });
  };

  const handleTaskDragOver = (event: React.DragEvent<HTMLDivElement>, listId: string) => {
    if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverList(listId);
    const rows = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[data-task-id]') ?? []);
    const currentIndex = rows.indexOf(event.currentTarget);
    const rect = event.currentTarget.getBoundingClientRect();
    const targetRow = event.clientY >= rect.top + rect.height / 2 ? rows[currentIndex + 1] : event.currentTarget;
    setInsertionTarget({ listId, taskId: targetRow?.dataset.taskId ?? null });
  };

  const handleListDrop = (event: React.DragEvent<HTMLDivElement>, listId: string) => {
    if (!event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragOverList(null);
    setInsertionTarget(null);

    try {
      const payload = JSON.parse(event.dataTransfer.getData(TASK_DRAG_TYPE)) as {
        listId: string;
        taskId: string;
      };
      const target = cells.find((list) => list?.id === listId);
      if (!target) return;

      const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-task-id]'));
      const pointerRow = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return event.clientY < rect.top + rect.height / 2;
      });
      if (pointerRow?.dataset.taskId === payload.taskId && payload.listId === listId) return;
      let index = pointerRow
        ? target.tasks.findIndex((task) => task.id === pointerRow.dataset.taskId)
        : target.tasks.length;
      if (index < 0) index = target.tasks.length;
      void moveTask(payload.taskId, payload.listId, listId, index);
    } catch {
      // Ignore malformed drag payloads.
    }
  };

  const activeTaskItem = activeTask ? findTask(activeTask.taskId) : null;

  const notice = loaded && lastOccupiedIndex(cells) < 0 ? (
    <div className="card-empty">
      <p>{t('tasks.emptyTitle')}</p>
      <span>{t('tasks.emptyHint')}</span>
      <button type="button" className="primary-button" onClick={onAddList}>
        {t('navigation.newTaskList')}
      </button>
    </div>
  ) : null;

  return (
    <>
      <CardGrid
        store={TaskStore}
        cells={cells}
        ready={loaded}
        notice={notice}
        renderCard={(list, host) => (
          <Card
            id={list.id}
            icon={SECTION_ICONS.tasks}
            title={list.name}
            count={list.tasks.length}
            collapsed={list.collapsed}
            canRename
            renaming={renamingId === list.id}
            host={host}
            optionsLabel={t('tasks.listOptions')}
            renameLabel={t('tasks.renameList')}
            extraActions={
              <button
                type="button"
                className="card-icon-button"
                aria-label={t('tasks.addTask')}
                title={t('tasks.addTask')}
                onClick={() => {
                  commitDraft();
                  draftFinishedRef.current = false;
                  void TaskStore.patch(list.id, (card) => ({ ...card, collapsed: false })).then(() => {
                    setDraft({ listId: list.id, value: '' });
                  });
                }}
              >
                <Icon name="plus" size={18} />
              </button>
            }
            onOpenMenu={openMenu}
            onStartRename={() => setRenamingId(list.id)}
            onCommitRename={(name) => {
              void TaskStore.patch(list.id, (card) => ({ ...card, name }));
              cancelRename(list.id);
            }}
            onCancelRename={() => cancelRename(list.id)}
          >
            <div
              className={`task-list${dragOverList === list.id ? ' is-drop-target' : ''}${insertionTarget?.listId === list.id && insertionTarget.taskId === null ? ' is-drop-end' : ''}`}
              onDragOver={(event) => handleListDragOver(event, list.id)}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDragOverList(null);
                  setInsertionTarget(null);
                }
              }}
              onDrop={(event) => handleListDrop(event, list.id)}
            >
              {list.tasks.length === 0 && (!draft || draft.listId !== list.id) ? (
                <p className="card-empty-list">{t('tasks.emptyList')}</p>
              ) : null}

              {list.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  renaming={renamingId === task.id}
                  insertionTarget={insertionTarget?.listId === list.id && insertionTarget.taskId === task.id}
                  renameLabel={t('tasks.renameTask')}
                  optionsLabel={t('tasks.taskOptions')}
                  completeLabel={t('tasks.markComplete')}
                  incompleteLabel={t('tasks.markIncomplete')}
                  onToggle={() => toggleCompleted(list.id, task.id)}
                  onOpenDetails={(anchor) => setActiveTask({ listId: list.id, taskId: task.id, anchor })}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openMenu(menuRequestFromContextEvent(event, 'row', task.id));
                  }}
                  onOpenOptions={(button) => openMenu(menuRequestFromButton(button, 'row', task.id))}
                  onCommitRename={(title) => {
                    void TaskStore.patch(list.id, (card) => ({
                      ...card,
                      tasks: card.tasks.map((item) => item.id === task.id ? { ...item, title } : item),
                    }));
                    cancelRename(task.id);
                  }}
                  onCancelRename={() => cancelRename(task.id)}
                  onDragStart={(event) => handleTaskDragStart(event, list.id, task.id)}
                  onDragOver={(event) => handleTaskDragOver(event, list.id)}
                  onDragEnd={() => { setDragOverList(null); setInsertionTarget(null); }}
                />
              ))}

              {draft?.listId === list.id && (
                <div className="task-row is-renaming">
                  <span className="task-checkbox" aria-hidden="true" />
                  <input
                    ref={draftRef}
                    className="rename-input task-title"
                    value={draft.value}
                    aria-label={t('tasks.newTaskTitle')}
                    placeholder={t('tasks.newTaskTitle')}
                    onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                    onBlur={commitDraft}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        commitDraft();
                      } else if (event.key === 'Escape') {
                        draftFinishedRef.current = true;
                        setDraft(null);
                      }
                    }}
                  />
                </div>
              )}
            </div>
          </Card>
        )}
      />

      {activeTask && activeTaskItem && (
        <TaskDetailsPopover
          task={activeTaskItem.task}
          anchor={activeTask.anchor}
          onUpdate={async (patch) => {
            await TaskStore.patch(activeTask.listId, (list) => ({
              ...list,
              tasks: list.tasks.map((task) => task.id === activeTask.taskId ? { ...task, ...patch } : task),
            }));
            if ('reminderAt' in patch && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
              try {
                await chrome.runtime.sendMessage({ type: 'HELM_SYNC_TASK_REMINDERS' });
              } catch {
                // The storage-change listener remains the fallback when the worker is asleep.
              }
            }
          }}
          onToggle={() => toggleCompleted(activeTask.listId, activeTask.taskId)}
          onClose={() => setActiveTask(null)}
        />
      )}

      {menu && menuOptions && (
        <ContextMenu
          ownerKey={menu.key}
          x={menu.x}
          y={menu.y}
          alignEnd={menu.alignEnd}
          label={menu.kind === 'card' ? t('tasks.listOptions') : t('tasks.taskOptions')}
          items={menuOptions}
          onClose={closeMenu}
        />
      )}
    </>
  );
};

export default Tasks;
