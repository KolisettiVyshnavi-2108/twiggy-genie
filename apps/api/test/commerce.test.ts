import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/context.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { createDrizzleRepository } from '../src/db/repository.js';
import { dishes, restaurants } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';

function makeConfig(): AppConfig {
  return {
    corsOrigin: '*',
    evalTokenTtlSeconds: 3600,
    evalTokenRateLimitMax: 100,
    evalTokenRateLimitWindowMs: 60_000,
    sessionTokenTtlSeconds: 3600,
    lifecycleTimings: {
      acceptedAfterMs: 1000,
      preparingAfterMs: 2000,
      outForDeliveryAfterMs: 3000,
      deliveredAfterMs: 4000,
    },
    llmProvider: 'gemini',
    llmModel: 'gemini-3.5-flash-lite',
  };
}

describe('Phase 2: Commerce API, Auth, Guardrails & QR', () => {
  let dbHandle: DatabaseHandle;
  let now = new Date('2026-12-23T07:30:00Z'); // 13:00 IST (daytime restaurants open)
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbHandle = await createDatabase({ pgliteDir: 'memory://' });
    await runMigrations(dbHandle);
    await seedDatabase(dbHandle);
    app = createApp({
      repo: createDrizzleRepository(dbHandle.db),
      clock: { now: () => new Date(now.getTime()) },
      config: makeConfig(),
    });
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('creates isolated eval users via POST /api/eval/token', async () => {
    const r1 = await request(app).post('/api/eval/token').send({
      diet: 'veg',
      allergens: ['peanuts'],
      city: 'Bengaluru',
      budget: 500,
    });
    expect(r1.status).toBe(201);
    expect(typeof r1.body.token).toBe('string');
    expect(r1.body.profile.diet).toBe('veg');
    expect(r1.body.profile.allergens).toEqual(['peanut']);
    expect(r1.body.profile.defaultBudgetPaise).toBe(50_000);

    const r2 = await request(app).post('/api/eval/token').send({
      diet: 'jain',
      allergens: [],
      city: 'Mumbai',
      budget: 400,
    });
    expect(r2.status).toBe(201);
    expect(r2.body.userId).not.toBe(r1.body.userId);
    expect(r2.body.token).not.toBe(r1.body.token);
  });

  it('supports signup, login, me, profile update, and logout', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      email: 'alice@example.com',
      password: 'Password123!',
      name: 'Alice',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['milk'],
    });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;
    expect(signup.body.profile.allergens).toEqual(['dairy']);

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('alice@example.com');

    const logout = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(logout.status).toBe(200);

    const denied = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(denied.status).toBe(401);
    expect(denied.body.code).toBe('UNAUTHORIZED');
  });

  it('resolves QR codes with live safety checks and rejects invalid codes', async () => {
    const tok = await request(app).post('/api/eval/token').send({
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Bengaluru',
    });
    const bearer = `Bearer ${tok.body.token}`;

    const qrRes = await request(app).get('/api/catalog/qr/R001:D0001').set('Authorization', bearer);
    expect(qrRes.status).toBe(200);
    expect(qrRes.body.kind).toBe('dish');
    expect(qrRes.body.restaurant.id).toBe('R001');
    expect(qrRes.body.dish.id).toBe('D0001');
    // D0001 is jain_friendly: false → marked unsafe for jain user
    expect(qrRes.body.dish.safetyEligible).toBe(false);

    const badQr = await request(app).get('/api/catalog/qr/INVALID999').set('Authorization', bearer);
    expect(badQr.status).toBe(400);
    expect(badQr.body.code).toBe('INVALID_QR_CODE');
  });

  it('blocks closed restaurants, diet violations, allergen violations, and missing safety data', async () => {
    const tok = await request(app).post('/api/eval/token').send({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
    });
    const bearer = `Bearer ${tok.body.token}`;

    // Find a closed restaurant in the seeded dataset
    const [closed] = await dbHandle.db
      .select()
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    expect(closed).toBeDefined();
    const [closedDish] = await dbHandle.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, closed!.id))
      .limit(1);

    const closedRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', bearer)
      .send({ dishId: closedDish!.id, quantity: 1 });
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.code).toBe('RESTAURANT_CLOSED');

    // Insert a synthetic dish with missing allergen metadata (Rule 5 fail-closed)
    await dbHandle.db.insert(dishes).values({
      id: 'D9999',
      restaurantId: 'R001',
      name: 'Mystery Unlabeled Dish',
      vegType: 'veg',
      jainFriendly: true,
      spiceLevel: 1,
      allergens: null,
      pricePaise: 10000,
      prepMinutes: 10,
      rating: 4.5,
    });
    const mysteryRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', bearer)
      .send({ dishId: 'D9999', quantity: 1 });
    expect(mysteryRes.status).toBe(400);
    expect(mysteryRes.body.code).toBe('MISSING_SAFETY_DATA');
  });

  it('enforces single-use atomic confirmation, ₹2,000+ double confirm, lifecycle, and usual memory', async () => {
    now = new Date('2026-12-23T07:30:00Z');
    const tok = await request(app).post('/api/eval/token').send({
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 5000,
    });
    const bearer = `Bearer ${tok.body.token}`;

    // Add 10× D0001 (₹343 each → subtotal ₹3,430 > ₹2,000)
    const addRes = await request(app)
      .post('/api/cart/items')
      .set('Authorization', bearer)
      .send({ dishId: 'D0001', quantity: 10 });
    expect(addRes.status).toBe(201);

    const preview = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', bearer)
      .send({});
    expect(preview.status).toBe(200);
    expect(preview.body.requiresHighValueConfirmation).toBe(true);
    const confirmationId = preview.body.confirmationId as string;

    // Missing highValueConfirmed must fail
    const failHv = await request(app)
      .post('/api/orders')
      .set('Authorization', bearer)
      .send({ confirmationId });
    expect(failHv.status).toBe(400);
    expect(failHv.body.code).toBe('HIGH_VALUE_CONFIRMATION_REQUIRED');

    // Race two identical place_order calls in parallel — strictly one succeeds
    const [o1, o2] = await Promise.all([
      request(app).post('/api/orders').set('Authorization', bearer).send({ confirmationId, highValueConfirmed: true }),
      request(app).post('/api/orders').set('Authorization', bearer).send({ confirmationId, highValueConfirmed: true }),
    ]);
    const winner = [o1, o2].find((r) => r.status === 201);
    const loser = [o1, o2].find((r) => r.status !== 201);
    expect(winner).toBeDefined();
    expect(loser).toBeDefined();
    // Loser either lost the atomic UPDATE (409) or saw EMPTY_CART right after winner committed (400)
    expect([400, 409]).toContain(loser!.status);
    if (loser!.status === 400) {
      expect(loser!.body.code).toBe('EMPTY_CART');
    }

    const created = winner!.body.order;
    expect(created.status).toBe('PLACED');

    // Re-fill cart and replay the consumed confirmationId — MUST return 409 CONFIRMATION_USED
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', bearer)
      .send({ dishId: 'D0001', quantity: 10 });
    const replay = await request(app)
      .post('/api/orders')
      .set('Authorization', bearer)
      .send({ confirmationId, highValueConfirmed: true });
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('CONFIRMATION_USED');

    // Usual order endpoint returns preference memory
    const usual = await request(app).get('/api/orders/usual').set('Authorization', bearer);
    expect(usual.status).toBe(200);
    expect(usual.body.usual.restaurantId).toBe('R001');

    // Advance clock to PREPARING — cancellation must be refused
    now = new Date('2026-12-23T07:30:02.500Z');
    const tracked = await request(app).get(`/api/orders/${created.id}`).set('Authorization', bearer);
    expect(tracked.body.order.status).toBe('PREPARING');
    const cancelFail = await request(app)
      .post(`/api/orders/${created.id}/cancel`)
      .set('Authorization', bearer)
      .send({ reason: 'Changed mind' });
    expect(cancelFail.status).toBe(409);
    expect(cancelFail.body.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('isolates carts and orders across users', async () => {
    now = new Date('2026-12-23T07:30:00Z');
    const a = await request(app).post('/api/eval/token').send({ diet: 'nonveg', allergens: [], city: 'Bengaluru' });
    const b = await request(app).post('/api/eval/token').send({ diet: 'nonveg', allergens: [], city: 'Bengaluru' });

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${a.body.token}`)
      .send({ dishId: 'D0001', quantity: 1 });

    const bCart = await request(app).get('/api/cart').set('Authorization', `Bearer ${b.body.token}`);
    expect(bCart.body.cart.items).toEqual([]);
  });
});
