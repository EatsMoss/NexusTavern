/** Server-reported status only; the browser does not schedule generation retries. */
export function formatStreamingStatus(status) {
  if (!status) return '';
  if (status.reason === 'rpm') {
    if (status.phase === 'retry_wait') {
      return `Rate limit (429). Retry in ${status.remainingSeconds}s…`;
    }
    if (status.phase === 'retrying') return 'Retrying request…';
    if (status.phase === 'waiting') return 'Waiting for response…';
  }
  if (status.phase === 'retry_countdown') {
    return `No output yet. Cancel request in ${status.remainingSeconds}s before retry ${status.retryNumber}/${status.maxRetries}…`;
  }
  if (status.phase === 'retry_cancelling') return 'Cancelling stalled request before retry…';
  if (status.phase === 'retry_wait') {
    return `Waiting for proxy to release previous request. Retry ${status.retryNumber}/${status.maxRetries} in ${status.remainingSeconds}s…`;
  }
  if (status.phase === 'retrying') return `Retrying request (${status.retriesUsed}/${status.maxRetries})…`;
  if (status.phase === 'tool_execution') return 'Waiting for tool or confirmation…';
  if (status.phase === 'waiting' && status.retriesUsed) {
    return `Waiting for response (retry ${status.retriesUsed}/${status.maxRetries})…`;
  }
  return '';
}