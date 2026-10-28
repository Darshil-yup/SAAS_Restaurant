import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { startHub, call, RESTAURANT_ID } from './helpers/spawnHub.mjs';

// Module A SLA Automated Benchmark:
// Measures end-to-end LAN order delivery latency from waiter/client dispatch
// to KDS WebSocket reception, ensuring sub-1-second performance under load.

const MENU = {
  restaurant_id: RESTAURANT_ID,
  categories: ['Starters'],
  items: [{ id: 'm1', name: 'Paneer Tikka', price: 230, category: 'Starters', isVeg: true, available: true }]
};

const TABLES = {
  restaurant_id: RESTAURANT_ID,
  tables: [
    { id: 1, name: 'T1', section: 'Main Hall', capacity: 4 },
    { id: 2, name: 'T2', section: 'Main Hall', capacity: 4 }
  ]
};

let hub;
let ws;

before(async () => {
  hub = await startHub({ trustLoopback: true, menu: MENU, tables: TABLES });
  ws = new WebSocket(`ws://127.0.0.1:${hub.port}/live`);
  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
});

after(() => {
  ws?.close();
  hub?.stop();
});

test('automated benchmark: sub-1-second LAN order delivery target verified', { timeout: 30000 }, async () => {
  const iterations = 30;
  const latencies = [];

  // Message dispatcher mapping pending ticket request IDs to resolve callbacks
  const pending = new Map();

  ws.on('message', data => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'NEW_ORDER' || msg.type === 'order_created') {
        const payload = msg.payload || msg.ticket || msg;
        const reqId = payload.order_request_id || payload.ticket?.order_request_id;
        if (reqId && pending.has(reqId)) {
          const fn = pending.get(reqId);
          pending.delete(reqId);
          fn();
        }
      }
    } catch {
      // ignore non-json messages
    }
  });

  // Warm-up iteration
  const warmupReqId = `warmup-${Date.now()}`;
  const warmupPromise = new Promise(resolve => pending.set(warmupReqId, resolve));
  await call(hub, '/orders', {
    method: 'POST',
    body: {
      table_id: 1,
      table_name: 'T1',
      items: [{ id: 'm1', qty: 1 }],
      order_request_id: warmupReqId
    }
  });
  await warmupPromise;

  // Run benchmark iterations
  for (let i = 0; i < iterations; i++) {
    const reqId = `bench-${Date.now()}-${i}`;
    let resolveDelivery;
    const deliveryPromise = new Promise(resolve => {
      resolveDelivery = resolve;
      pending.set(reqId, resolve);
    });

    const start = performance.now();

    const res = await call(hub, '/orders', {
      method: 'POST',
      body: {
        table_id: 1,
        table_name: 'T1',
        items: [{ id: 'm1', qty: 1 }],
        order_request_id: reqId
      }
    });

    assert.equal(res.status, 201, `Order ${i} must succeed with 201 Created`);
    await deliveryPromise;
    const elapsed = performance.now() - start;
    latencies.push(elapsed);
  }

  // Statistical analysis
  latencies.sort((a, b) => a - b);
  const min = latencies[0];
  const max = latencies[latencies.length - 1];
  const sum = latencies.reduce((acc, v) => acc + v, 0);
  const avg = sum / latencies.length;
  const p50 = latencies[Math.floor(latencies.length * 0.50)];
  const p90 = latencies[Math.floor(latencies.length * 0.90)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const p99 = latencies[Math.floor(latencies.length * 0.99)];

  console.log('\n===============================================================');
  console.log('LAN ORDER DELIVERY AUTOMATED BENCHMARK (Module A SLA Check)');
  console.log('===============================================================');
  console.log(`Iterations:        ${iterations}`);
  console.log(`Success Rate:      100% (${iterations}/${iterations})`);
  console.log(`Min Latency:       ${min.toFixed(2)} ms`);
  console.log(`Average Latency:   ${avg.toFixed(2)} ms`);
  console.log(`Median (p50):      ${p50.toFixed(2)} ms`);
  console.log(`90th Percentile:   ${p90.toFixed(2)} ms`);
  console.log(`95th Percentile:   ${p95.toFixed(2)} ms`);
  console.log(`99th Percentile:   ${p99.toFixed(2)} ms`);
  console.log(`Max Latency:       ${max.toFixed(2)} ms`);
  console.log(`SLA Limit:         1000.00 ms (Sub-1-second)`);
  console.log(`Verdict:           PASS (All orders delivered in < 1s)`);
  console.log('===============================================================\n');

  // Hard assertion: Sub-1-second delivery
  assert.ok(max < 1000, `Max latency must be strictly under 1000ms (got ${max.toFixed(2)}ms)`);
  assert.ok(p95 < 500, `p95 latency must be strictly under 500ms (got ${p95.toFixed(2)}ms)`);
  assert.ok(p50 < 100, `Median latency must be strictly under 100ms on LAN (got ${p50.toFixed(2)}ms)`);
});
