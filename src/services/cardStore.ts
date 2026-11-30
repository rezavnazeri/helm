import { StorageService } from '@/services/storage';
import type { CardBase, Cells } from '@/types/cards';

const MAX_CELLS = 400;
const MAX_TRACKED_REVISIONS = 50;

export interface CardSnapshot<Card extends CardBase> {
  loaded: boolean;
  cells: Cells<Card>;
}

export interface CardStore<Card extends CardBase> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => CardSnapshot<Card>;
  ensureLoaded: () => Promise<void>;
  add: (card: Card) => Promise<boolean>;
  patch: (id: string, change: (card: Card) => Card) => Promise<void>;
  remove: (id: string) => Promise<void>;
  toggleCollapsed: (id: string) => Promise<void>;
  move: (id: string, toIndex: number) => Promise<void>;
  keepOnly: (ids: ReadonlySet<string>) => Promise<void>;
}

interface CardStoreOptions<Extra extends object> {
  storageKey: string;
  readExtra?: (raw: Record<string, unknown>) => Extra;
}

const sameCells = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export const createCardStore = <Extra extends object = object>({
  storageKey,
  readExtra,
}: CardStoreOptions<Extra>): CardStore<CardBase & Extra> => {
  type Card = CardBase & Extra;

  const normalizeCells = (input: unknown): Cells<Card> => {
    const source = Array.isArray(input) ? input.slice(0, MAX_CELLS) : [];
    const seen = new Set<string>();
    const cells: Cells<Card> = [];

    for (const item of source) {
      const raw = item as Record<string, unknown> | null;

      if (
        raw &&
        typeof raw === 'object' &&
        typeof raw.id === 'string' &&
        raw.id !== '' &&
        !seen.has(raw.id)
      ) {
        seen.add(raw.id);
        cells.push({
          ...(readExtra ? readExtra(raw) : {}),
          id: raw.id,
          collapsed: raw.collapsed === true,
        } as Card);
      } else {
        cells.push(null);
      }
    }

    while (cells.length > 0 && cells[cells.length - 1] === null) cells.pop();
    return cells;
  };

  let snapshot: CardSnapshot<Card> = { loaded: false, cells: [] };
  const listeners = new Set<() => void>();
  const ownRevisions: string[] = [];
  let loading: Promise<void> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const emit = (next: CardSnapshot<Card>): void => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const persist = (rev: string, cells: Cells<Card>): Promise<void> => {
    writeChain = writeChain
      .then(() => StorageService.set(storageKey, { version: 1, rev, cells }))
      .catch((error) => {
        console.error(`[${storageKey}] Failed to save:`, error);
      });
    return writeChain;
  };

  const watchOtherTabs = (): void => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[storageKey]) return;

      const value = changes[storageKey].newValue as
        | { rev?: unknown; cells?: unknown }
        | undefined;

      // Echo of a write this page made itself.
      if (typeof value?.rev === 'string') {
        const index = ownRevisions.indexOf(value.rev);
        if (index !== -1) {
          ownRevisions.splice(index, 1);
          return;
        }
      }

      const cells = normalizeCells(value?.cells);
      if (!sameCells(cells, snapshot.cells)) emit({ loaded: true, cells });
    });
  };

  const ensureLoaded = (): Promise<void> => {
    if (!loading) {
      loading = (async () => {
        let stored: { cells?: unknown } | undefined;

        try {
          stored = await StorageService.get<{ cells?: unknown }>(storageKey);
        } catch (error) {
          console.error(`[${storageKey}] Failed to load:`, error);
        }

        emit({ loaded: true, cells: normalizeCells(stored?.cells) });
        watchOtherTabs();
      })();
    }

    return loading;
  };

  const update = async (
    mutate: (cells: Cells<Card>) => Cells<Card> | undefined,
  ): Promise<void> => {
    await ensureLoaded();

    const proposed = mutate(snapshot.cells);
    if (!proposed) return;

    const cells = normalizeCells(proposed);
    if (sameCells(cells, snapshot.cells)) return;

    const rev = crypto.randomUUID();
    ownRevisions.push(rev);
    if (ownRevisions.length > MAX_TRACKED_REVISIONS) ownRevisions.shift();

    emit({ loaded: true, cells });
    await persist(rev, cells);
  };

  const patch = (id: string, change: (card: Card) => Card): Promise<void> =>
    update((cells) => cells.map((cell) => (cell?.id === id ? change(cell) : cell)));

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot: () => snapshot,

    ensureLoaded,

    add: async (card) => {
      let added = false;

      await update((cells) => {
        if (cells.some((cell) => cell?.id === card.id)) return undefined;

        const next = [...cells];
        let index = next.findIndex((cell) => cell === null);
        if (index === -1) index = next.length;
        if (index >= MAX_CELLS) return undefined;

        next[index] = card;
        added = true;
        return next;
      });

      return added;
    },

    patch,

    remove: (id) =>
      update((cells) => cells.map((cell) => (cell?.id === id ? null : cell))),

    toggleCollapsed: (id) =>
      patch(id, (card) => ({ ...card, collapsed: !card.collapsed })),

    move: (id, toIndex) =>
      update((cells) => {
        const from = cells.findIndex((cell) => cell?.id === id);
        if (from === -1 || from === toIndex || toIndex < 0 || toIndex >= MAX_CELLS) {
          return undefined;
        }

        const next = [...cells];
        while (next.length <= toIndex) next.push(null);

        [next[from], next[toIndex]] = [next[toIndex], next[from]];
        return next;
      }),

    keepOnly: (ids) =>
      update((cells) =>
        cells.some((cell) => cell && !ids.has(cell.id))
          ? cells.map((cell) => (cell && ids.has(cell.id) ? cell : null))
          : undefined,
      ),
  };
};