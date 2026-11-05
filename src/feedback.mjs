export function mergeFeedback(current, next) {
  if (current?.id === next.id) {
    // A delayed progress event must not replace an already completed result.
    if (current.state !== 'running' && next.state === 'running') return current;
    return { ...current, ...next };
  }
  return next;
}

export function feedbackFromError(error) {
  if (error?.task) return error.task;
  return {
    id: `notice-${globalThis.crypto.randomUUID()}`,
    kind: 'notice', label: '', serial: '', state: 'error', percent: null,
    message: error?.message || '操作失败', detail: error?.detail || '',
  };
}
