import { randomUUID } from 'node:crypto';
import { getGenerationSession } from './generationSessionHub.js';

const MAX_FINAL_PROMPT_LENGTH = 1016001;

export function requestGenerationReview(requestId, prompts, { negativeAvailable, signal, onEvent, timeoutMs = 300000 } = {}) {
  const session = getGenerationSession(requestId);
  if (!session || session.finished || session.pendingReview) throw new Error('Generation review is unavailable.');
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reviewId = randomUUID();
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      session.pendingReview = null;
      onEvent({ type: 'image_review_closed', reviewId });
    };
    const abort = () => { cleanup(); reject(new DOMException('Generation review cancelled', 'AbortError')); };
    const timer = setTimeout(() => { cleanup(); resolve(null); }, timeoutMs);
    session.pendingReview = { reviewId, negativeAvailable, settle: (value) => { cleanup(); resolve(value); } };
    signal?.addEventListener('abort', abort, { once: true });
    onEvent({ type: 'image_review', reviewId, prompts: structuredClone(prompts), negativeAvailable });
  });
}

export function settleGenerationReview({ requestId, reviewId, action, prompts }) {
  const session = getGenerationSession(requestId);
  const review = session?.pendingReview;
  if (!session || session.finished || !review || review.reviewId !== reviewId) throw new Error('This image review is no longer pending.');
  if (!['confirm', 'cancel'].includes(action)) throw new Error('Invalid image review action.');
  if (action === 'cancel') { review.settle(null); return; }
  if (!prompts || typeof prompts !== 'object' || Array.isArray(prompts)
    || Object.keys(prompts).some((key) => !['positive', 'negative'].includes(key))) throw new Error('Invalid reviewed image prompts.');
  for (const role of ['positive', 'negative']) {
    if (typeof prompts[role] !== 'string' || prompts[role].length > MAX_FINAL_PROMPT_LENGTH) throw new Error('Invalid reviewed image prompt.');
  }
  if (!prompts.positive.trim()) throw new Error('The positive prompt must not be empty.');
  review.settle({ positive: prompts.positive, negative: review.negativeAvailable ? prompts.negative : '' });
}