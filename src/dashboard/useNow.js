import { useEffect, useState } from 'react';

/** Current time in ms, refreshed every `intervalMs` so ages and "updated Ns ago" stay honest. */
export function useNow(intervalMs = 10000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
