// The owner's reset of a manager's PIN, collected from the cloud (§4.7, migration 026). The owner view asks with a name and the hash
// of a code it showed the owner; this applies it to the staff list (waiterStore.resetByOwner) and tells the cloud how it went, in a
// sentence the owner view shows. The hash is wiped from the cloud as the request is settled.
//
// Safe to repeat: only requests still pending are collected, and a request is settled after it is applied. If the settling fails the
// request is collected again next time and applied again, which gives the same result (the same name, the same code).

const settle = (client, restaurantId, id, status, result, now) => client.from('manager_pin_resets')
  .update({ status, result: result.slice(0, 200), handled_at: now.toISOString(), code_hash: null })
  .eq('restaurant_id', restaurantId).eq('id', id);

export async function pullPinResets(client, restaurantId, store, { now = new Date() } = {}) {
  const read = await client.rpc('pending_manager_pin_resets');
  if (read.error) {
    console.warn('⚠️ Manager PIN resets: could not read the requests:', read.error.message);
    return { ok: false, code: 'CLOUD', error: 'The hub could not reach the cloud.' };
  }

  let applied = 0;
  for (const request of read.data || []) {
    const done = store.resetByOwner({ name: request.manager_name, codeHash: request.code_hash }, now);
    const name = done.waiter?.name ?? request.manager_name;
    const [status, result] = !done.ok
      ? ['failed', `Not applied: ${done.error}`]
      : done.added
        ? ['done', `${name} was added as a manager. They set a PIN with your code on a waiter handset.`]
        : ['done', `${name}'s old PIN no longer works. They set a new one with your code on a waiter handset.`];
    if (done.ok) {
      applied += 1;
      console.log(`🔑 Owner reset the manager PIN of ${name}${done.added ? ' (new manager)' : ''}`);
    }
    const settled = await settle(client, restaurantId, request.id, status, result, now);
    if (settled.error) console.warn('⚠️ Manager PIN resets: applied but could not tell the cloud:', settled.error.message);
  }
  return { ok: true, applied };
}
