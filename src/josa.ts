// Korean particles that depend on whether the word ends in a consonant (받침).

function hasFinal(word: string): boolean {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return false;
  return code % 28 !== 0;
}

/** 을/를 */
export const eul = (w: string) => w + (hasFinal(w) ? '을' : '를');
/** 은/는 */
export const eun = (w: string) => w + (hasFinal(w) ? '은' : '는');
