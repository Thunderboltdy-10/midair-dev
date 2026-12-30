export interface Step { id: string; wait: 'none' | 'overlap' | 'quiet'; units: string[]; waitedMs: number; switchMs: number }
export type Event =
  | { type: 'ready'; from: string; to: string }
  | { type: 'updated'; from: string; to: string; steps: Step[]; /** Files that were loaded afresh: build again what they made. */ renewed?: string[]; at?: number; rollback?: boolean }
  | { type: 'waiting'; step: string; units: string[]; forMs: number }
  | { type: 'failed'; from: string; to: string; error: unknown }
  | { type: 'restart-required'; from: string; to: string }
  | { type: 'update-required'; side: 'old' | 'new'; error: unknown }
  | { type: 'error'; error: unknown };
export interface Live {
  /** The version running now. */
  readonly version: string | null;
  readonly status: { state: 'idle' | 'preparing' | 'switching'; history: { from: string; to: string; steps: Step[]; at: number }[] };
  /** Listen in. Returns a function that stops listening. */
  on(listener: (e: Event) => void): () => void;
  /** Undo the last update, when it changed code only. */
  rollback(): void;
}
export declare const live: Live;
export default live;
