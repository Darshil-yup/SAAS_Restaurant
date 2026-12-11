// How the alert worker speaks to the database: as the dedicated role `kullina_alerts` (migration 032), through four functions and nothing else.

export const ROLE = 'kullina_alerts';

/** Wraps a node-postgres Pool (or PGlite, which has the same `query`) as the `db` that runPass wants. */
export function makeWorkerDb(pool) {
  const q = (sql, params) => pool.query(sql, params);
  return {
    fleet: async () => (await q('SELECT public.alert_worker_fleet() AS t')).rows.map(r => r.t),
    unresolved: async () => (await q('SELECT public.alert_worker_unresolved() AS k')).rows.map(r => r.k),
    open: (restaurantId, a) => q('SELECT public.alert_worker_open($1, $2, $3, $4, $5, $6, $7::jsonb)',
      [restaurantId, a.rule, a.severity, a.dedupeKey, a.title, a.message, JSON.stringify(a.details ?? {})]),
    resolve: async key => (await q('SELECT public.alert_worker_resolve($1) AS r', [key])).rows[0].r
  };
}

/** Refuses to start on a connection that is not the dedicated role, or that could do more than the role can. */
export async function assertWorkerRole(query) {
  const { rows } = await query('SELECT current_user AS who, r.rolsuper AS super, r.rolbypassrls AS bypass FROM pg_roles r WHERE r.rolname = current_user');
  const me = rows[0];
  if (!me || me.who !== ROLE) throw new Error(`The worker must connect to the database as ${ROLE}, not as ${me?.who ?? 'an unknown role'}.`);
  if (me.super) throw new Error(`${ROLE} is a superuser; it must not be.`);
  if (me.bypass) throw new Error(`${ROLE} bypasses row level security; it must not.`);
}
