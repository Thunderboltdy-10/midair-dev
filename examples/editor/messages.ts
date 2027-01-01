export interface Save { kind: 'save'; id: number; title: string; text: string }
export interface Saved { kind: 'saved'; id: number; count: number }
export interface Failed { kind: 'failed'; id: number; why: string }
export interface Link { kind: 'link'; up: boolean }
export type FromBackground = Saved | Failed | Link;
/** One process of the application, as another one sees it. */
export interface Other<Out, In> { postMessage(m: Out): void; addEventListener(type: 'message', f: (e: { data: In }) => void): void }
declare global { const midair: { connect(role: string): Other<any, any> } }
