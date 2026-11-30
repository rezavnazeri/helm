import { createCardStore } from '@/services/cardStore';
import type { NoteExtra } from '@/types/notes';

export const MAX_NOTE_LENGTH = 50_000;

const clip = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : '';

export const NoteStore = createCardStore<NoteExtra>({
  storageKey: 'noteSpace',
  readExtra: (raw) => ({ name: clip(raw.name, 200), text: clip(raw.text, MAX_NOTE_LENGTH) }),
});

let pendingFocusId: string | null = null;

export const consumeNoteFocus = (id: string): boolean => {
  if (pendingFocusId !== id) return false;
  pendingFocusId = null;
  return true;
};

export const createNote = async (
  nameFor: (number: number) => string,
): Promise<string | null> => {
  await NoteStore.ensureLoaded();

  const taken = new Set(NoteStore.getSnapshot().cells.map((cell) => cell?.name));
  let number = 0;
  while (taken.has(nameFor(number))) number += 1;

  const id = crypto.randomUUID();
  pendingFocusId = id;

  const added = await NoteStore.add({
    id,
    collapsed: false,
    name: nameFor(number),
    text: '',
  });

  if (!added) {
    if (pendingFocusId === id) pendingFocusId = null;
    return null;
  }

  return id;
};
