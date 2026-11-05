export type Task = {
  id: string; kind: string; label: string; serial: string; state: string;
  message: string; detail?: string; warning?: string; time?: string;
  duration?: number; file?: string; size?: number; percent: number | null;
};
export function mergeFeedback(current: Task | null, next: Task): Task;
export function feedbackFromError(error: unknown): Task;
