import type { MouseEvent } from 'react';

export interface MenuRequest {
  key: string;
  kind: 'card' | 'row';
  id: string;
  x: number;
  y: number;
  alignEnd: boolean;
  toggle: boolean;
}

const isRtl = (): boolean => document.documentElement.dir === 'rtl';

export const menuRequestFromButton = (
  button: Element,
  kind: MenuRequest['kind'],
  id: string,
): MenuRequest => {
  const rect = button.getBoundingClientRect();
  const rtl = isRtl();

  return {
    key: `${kind}:${id}`,
    kind,
    id,
    x: rtl ? rect.left : rect.right,
    y: rect.bottom + 4,
    alignEnd: !rtl,
    toggle: true,
  };
};

export const menuRequestFromContextEvent = (
  event: MouseEvent<HTMLElement>,
  kind: MenuRequest['kind'],
  id: string,
): MenuRequest => {
  let { clientX: x, clientY: y } = event;

  if (x === 0 && y === 0) {
    const rect = event.currentTarget.getBoundingClientRect();
    x = rect.left + 24;
    y = rect.top + rect.height / 2;
  }

  return { key: `${kind}:${id}`, kind, id, x, y, alignEnd: false, toggle: false };
};