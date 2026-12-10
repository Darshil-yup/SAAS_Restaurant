// A manager's PIN in front of reception's money decisions (§4.7). Reception-only (deviceAuth.requireReceptionFor) keeps a
// handset out; this decides whether the person AT the reception laptop may do it. The PIN comes in the X-Manager-Pin header,
// not the body, so it never lands in anything a route stores or forwards.
//
// A restaurant with no manager who has set a PIN is not asked: there is nobody who could answer, and that is how the first
// manager gets added. From then on the staff list is behind the same PIN, so nobody can add themselves as a manager.

export function requireManagerPin(what, { store, limiter }) {
  return (req, res, next) => {
    if (!store.hasManager()) return next();

    // Reception is always the same address (loopback), so this bucket is reception's own and separate from enrolment's.
    const key = `manager-pin:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
    if (limiter.isRateLimited(key)) {
      return res.status(429).json({ success: false, error: 'Too many wrong PINs. Wait a minute and try again.', code: 'RATE_LIMITED' });
    }

    const pin = req.get('x-manager-pin');
    if (!pin) {
      return res.status(403).json({ success: false, error: `${what} needs a manager's PIN.`, code: 'MANAGER_PIN_REQUIRED' });
    }
    const manager = store.managerWithPin(pin);
    if (!manager) {
      limiter.recordFailure(key);
      return res.status(403).json({ success: false, error: "That is not a manager's PIN.", code: 'MANAGER_PIN_WRONG' });
    }
    req.approvedBy = manager;
    next();
  };
}
