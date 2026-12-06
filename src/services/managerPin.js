// A manager's PIN in front of reception's money decisions (§4.7). The hub decides what needs one: it answers 403
// MANAGER_PIN_REQUIRED (or MANAGER_PIN_WRONG), and this asks whoever registered an asker -- the ManagerPinPrompt mounted on
// reception's pages -- then sends the same request again with the PIN in X-Manager-Pin. A page with no prompt (a handset)
// never asks: it gets the refusal back as it always did.

let ask = null;

/** Called by ManagerPinPrompt. The asker gets `{ what, wrong }` and resolves with the PIN, or null if nobody gave one. */
export function setManagerPinAsker(fn) {
  ask = fn;
  return () => { if (ask === fn) ask = null; };
}

const ASKS_FOR_PIN = new Set(['MANAGER_PIN_REQUIRED', 'MANAGER_PIN_WRONG']);

/** fetch(), plus the PIN round-trip. `options` may be a function, for a caller whose options must be fresh each send (a timeout). */
export async function fetchWithManagerPin(url, options = {}) {
  const make = typeof options === 'function' ? options : () => options;
  let res = await fetch(url, make());
  let what = null;
  while (res.status === 403 && ask) {
    const body = await res.clone().json().catch(() => ({}));
    if (!ASKS_FOR_PIN.has(body.code)) break;
    what = what ?? body.error;
    const pin = await ask({ what, wrong: body.code === 'MANAGER_PIN_WRONG' ? body.error : null });
    if (!pin) break;
    const opts = make();
    res = await fetch(url, { ...opts, headers: { ...opts.headers, 'X-Manager-Pin': pin } });
  }
  return res;
}
