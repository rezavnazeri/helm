import { createCardStore } from '@/services/cardStore';
import type { TaskItem, TaskListExtra } from '@/types/tasks';

const clip = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : '';

const readTasks = (value: unknown): TaskItem[] => {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  return value.slice(0, 500).flatMap((item): TaskItem[] => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) return [];
    seen.add(raw.id);

    return [{
      id: raw.id,
      title: clip(raw.title, 500),
      completed: raw.completed === true,
      description: clip(raw.description, 10_000),
      reminderAt: typeof raw.reminderAt === 'number' && Number.isFinite(raw.reminderAt)
        ? raw.reminderAt
        : null,
    }];
  });
};

export const TaskStore = createCardStore<TaskListExtra>({
  storageKey: 'taskSpace',
  readExtra: (raw) => ({
    name: clip(raw.name, 200),
    tasks: readTasks(raw.tasks),
  }),
});

export const createTaskList = async (name = 'New task list'): Promise<string | null> => {
  const id = crypto.randomUUID();
  const added = await TaskStore.add({
    id,
    collapsed: false,
    name,
    tasks: [],
  });
  return added ? id : null;
};

export const moveTask = async (
  taskId: string,
  sourceListId: string,
  targetListId: string,
  targetIndex: number,
): Promise<void> => {
  await TaskStore.ensureLoaded();
  const lists = TaskStore.getSnapshot().cells;
  const source = lists.find((list) => list?.id === sourceListId);
  const target = lists.find((list) => list?.id === targetListId);
  const task = source?.tasks.find((item) => item.id === taskId);
  if (!source || !target || !task) return;

  if (sourceListId === targetListId) {
    const sourceIndex = source.tasks.findIndex((item) => item.id === taskId);
    const next = source.tasks.filter((item) => item.id !== taskId);
    const adjustedIndex = targetIndex > sourceIndex ? targetIndex - 1 : targetIndex;
    next.splice(Math.max(0, Math.min(adjustedIndex, next.length)), 0, task);
    await TaskStore.patch(sourceListId, (list) => ({ ...list, tasks: next }));
    return;
  }

  const sourceTasks = source.tasks.filter((item) => item.id !== taskId);
  const targetTasks = target.tasks.filter((item) => item.id !== taskId);
  targetTasks.splice(Math.max(0, Math.min(targetIndex, targetTasks.length)), 0, task);

  await TaskStore.patch(sourceListId, (list) => ({ ...list, tasks: sourceTasks }));
  await TaskStore.patch(targetListId, (list) => ({ ...list, tasks: targetTasks }));
};
