import type { CardBase } from '@/types/cards';

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  description: string;
  reminderAt: number | null;
}

export interface TaskListExtra {
  name: string;
  tasks: TaskItem[];
}

export type TaskListCard = CardBase & TaskListExtra;
