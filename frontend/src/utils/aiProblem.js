/** The server names why an AI request failed with a fixed word; turn it into a sentence. */
export const aiReason = (reason, texts) => Object.hasOwn(texts, reason) ? texts[reason] : ''

export function aiProblem(error, texts, fallback) {
  const detail = error?.response?.data?.detail
  return aiReason(detail?.reason, texts) || (typeof detail === 'string' ? detail : fallback)
}
