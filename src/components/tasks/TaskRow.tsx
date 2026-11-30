import React from 'react';
import Icon from '@/components/Icon';
import InlineRename from '@/components/InlineRename';
import type { TaskItem } from '@/types/tasks';

interface TaskRowProps {
  task: TaskItem;
  renaming: boolean;
  insertionTarget: boolean;
  renameLabel: string;
  optionsLabel: string;
  completeLabel: string;
  incompleteLabel: string;
  onToggle: () => void;
  onOpenDetails: (row: HTMLDivElement) => void;
  onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => void;
  onOpenOptions: (button: HTMLButtonElement) => void;
  onCommitRename: (title: string) => void;
  onCancelRename: () => void;
  onDragStart: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

const TaskRow: React.FC<TaskRowProps> = ({
  task,
  renaming,
  insertionTarget,
  renameLabel,
  optionsLabel,
  completeLabel,
  incompleteLabel,
  onToggle,
  onOpenDetails,
  onContextMenu,
  onOpenOptions,
  onCommitRename,
  onCancelRename,
  onDragStart,
  onDragOver,
  onDragEnd,
}) => (
  <div
    className={`task-row${task.completed ? ' is-completed' : ''}${renaming ? ' is-renaming' : ''}${insertionTarget ? ' is-insertion-target' : ''}`}
    data-task-id={task.id}
    onContextMenu={onContextMenu}
    draggable={!renaming}
    tabIndex={renaming ? -1 : 0}
    onClick={(event) => {
      if (renaming || (event.target instanceof Element && event.target.closest('button, input, textarea'))) return;
      onOpenDetails(event.currentTarget);
    }}
    onKeyDown={(event) => {
      if (!renaming && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        onOpenDetails(event.currentTarget);
      }
    }}
    onDragStart={onDragStart}
    onDragOver={onDragOver}
    onDragEnd={onDragEnd}
  >
    <button
      type="button"
      className={`task-checkbox${task.completed ? ' is-checked' : ''}`}
      aria-label={task.completed ? incompleteLabel : completeLabel}
      aria-pressed={task.completed}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
    >
      {task.completed && <Icon name="check" size={13} />}
    </button>

    {renaming ? (
      <InlineRename
        className="task-title"
        value={task.title}
        label={renameLabel}
        onCommit={onCommitRename}
        onCancel={onCancelRename}
      />
    ) : (
      <span className="task-title" title={task.title}>{task.title}</span>
    )}

    <button
      type="button"
      className="card-icon-button task-options"
      aria-label={optionsLabel}
      data-menu-owner={`row:${task.id}`}
      onClick={(event) => {
        event.stopPropagation();
        onOpenOptions(event.currentTarget);
      }}
      onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
    >
      <Icon name="more-menu" size={16} />
    </button>
  </div>
);

export default TaskRow;
