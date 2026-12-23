import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { computeEtaMinutes, type Clock } from '@twiggy/core';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/context.js';
import { createDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { createDrizzleRepository, type DrizzleAppRepository } from '../src/db/repository.js';
import { seedDatabase } from '../src/db/seed.js';

function createMutableClock(iso: string): Clock & { set(iso: string): void; advanceMs(ms: number): void } {
  let currentMs = Date.parse(iso);
  return {
    now: () => new Date(currentMs),
    set: (nextIso: string) => {
      currentMs = Date.parse(nextIso);
    },
    advanceMs: (ms: number) => {
      currentMs += ms;
    },
  };
}

const TEST_CONFIG: AppConfig = {
  evalTokenTtlSeconds: 3600,
  evalTokenRateLimitMax: 25,
  evalTokenRateLimitWindowMs: 60_000,
  sessionTokenTtlSeconds: 3600,
  lifecycleTimings: {
    acceptedAfterMs: 15_000,
    preparingAfterMs: 45_000,
    outForDeliveryAfterMs: 120_000,
    deliveredAfterMs: 240_000,
  },
};

describe('Phase 1: Data & Commerce API', () => {
  let dbHandle: DatabaseHandle;
  let repo: DrizzleAppRepository;
  let clock: ReturnType<typeof createMutableClock>;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    // 19:30 IST (14:00 UTC) => both 10:00-23:00 and 18:00-02:00 restaurants are open
    clock = createMutableClock('2026-12-23T14:00:00.000Z');
    dbHandle = await createDatabase({ pgliteDir: ':memory:' });
    await runMigrations(dbHandle);
    await seedDatabase(dbHandle);
    repo = createDrizzleRepository(dbHandle.db);
    app = createApp({ repo, clock, config: TEST_CONFIG });
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('seed is idempotent and preserves exact IDs and integer paise prices', async () => {
    const secondRun = await seedDatabase(dbHandle);
    expect(secondRun.restaurantsCount).toBe(120);
    expect(secondRun.dishesCount).toBe(3000);

    const restaurants = await repo.listRestaurants();
    const dishes = await repo.listAllDishes();
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);

    const d0001 = await repo.getDishById('D0001');
    expect(d0001).not.toBeNull();
    expect(d0001!.restaurantId).toBe('R001');
    expect(d0001!.pricePaise).toBe(34300); // ₹343 -> 34300 paise
  });

  it('signup/login hashes passwords, supports profile updates with eggetarian, and logout revokes token', async () => {
    const signupRes = await request(app).post('/api/auth/signup').send({
      email: 'alice@example.com',
      password: 'StrongPassword123!',
      name: 'Alice',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanuts'],
    });
    expect(signupRes.status).toBe(201);
    const token = signupRes.body.token as string;
    expect(token).toBeTruthy();
    expect(signupRes.body.profile.allergens).toEqual(['peanut']);

    const storedUser = await repo.getUserByEmail('alice@example.com');
    expect(storedUser).not.toBeNull();
    expect(storedUser!.passwordHash).not.toContain('StrongPassword123!');
    expect(storedUser!.passwordHash).toContain(':');

    // Update profile to eggetarian & custom coords
    const profRes = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        diet: 'eggetarian',
        addressLine: 'Indiranagar, Bengaluru',
        lat: 12.9784,
        lng: 77.6408,
        defaultBudget: 500,
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.profile.diet).toBe('eggetarian');
    expect(profRes.body.profile.defaultBudgetPaise).toBe(50000);

    // Wrong password rejected
    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    // Correct login works
    const okLogin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.token).toBeTruthy();

    // Logout revokes token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it('POST /api/eval/token always creates a fresh isolated user and enforces rate limiting', async () => {
    const r1 = await request(app).post('/api/eval/token').send({
      city: 'Bengaluru',
      diet: 'eggetarian',
      allergens: ['peanut'],
      budget: 350,
    });
    const r2 = await request(app).post('/api/eval/token').send({
      city: 'Bengaluru',
      diet: 'eggetarian',
      allergens: ['peanut'],
      budget: 350,
    });
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r1.body.userId).not.toBe(r2.body.userId);
    expect(r1.body.token).not.toBe(r2.body.token);
    expect(r1.body.profile.diet).toBe('eggetarian');
    expect(r1.body.profile.defaultBudgetPaise).toBe(35000);

    // Dedicated mini-app with tight rate limit to verify 429 cleanly
    const tightApp = createApp({
      repo,
      clock,
      config: { ...TEST_CONFIG, evalTokenRateLimitMax: 2, evalTokenRateLimitWindowMs: 60_000 },
    });
    expect((await request(tightApp).post('/api/eval/token').send({})).status).toBe(201);
    expect((await request(tightApp).post('/api/eval/token').send({})).status).toBe(201);
    const limited = await request(tightApp).post('/api/eval/token').send({});
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
  });

  it('filters restaurants by city, diet, allergens, spice, price, ETA, and computes accurate ETA', async () => {
    const evalRes = await request(app).post('/api/eval/token').send({
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
    });
    const token = evalRes.body.token as string;
    const userCoords = { lat: evalRes.body.profile.lat, lng: evalRes.body.profile.lng };

    // Filter spicy veg peanut-free under ₹300 within 45 min in Bengaluru
    const searchRes = await request(app)
      .get('/api/restaurants')
      .set('Authorization', `Bearer ${token}`)
      .query({
        city: 'Bengaluru',
        diet: 'veg',
        excludeAllergens: 'peanut',
        minSpice: 4,
        maxPrice: 300,
        maxEta: 45,
        sortBy: 'eta',
      });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.restaurants.length).toBeGreaterThan(0);

    // Every returned restaurant must be in Bengaluru, open, and have matching dishes
    for (const r of searchRes.body.restaurants) {
      expect(r.city).toBe('Bengaluru');
      expect(r.isOpenNow).toBe(true);
      expect(r.matchingDishCount).toBeGreaterThan(0);
      expect(r.minMatchingPricePaise).toBeLessThanOrEqual(30000);
    }

    // Check R001 menu + ETA math
    const menuRes = await request(app)
      .get('/api/restaurants/R001/menu')
      .set('Authorization', `Bearer ${token}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.restaurant.id).toBe('R001');
    const r001 = await repo.getRestaurantById('R001');
    const d0001 = menuRes.body.dishes.find((d: any) => d.id === 'D0001');
    expect(d0001).toBeTruthy();
    const expectedEta = computeEtaMinutes(d0001.prepMinutes, r001!, userCoords, 1);
    expect(d0001.etaMinutes).toBe(expectedEta.etaMinutes);

    // Check closed restaurant R013 excluded by openOnly=true, visible when openOnly=false
    const openSearch = await request(app)
      .get('/api/restaurants')
      .set('Authorization', `Bearer ${token}`)
      .query({ city: 'Bengaluru', query: 'Spice Junction 13', openOnly: true });
    expect(openSearch.body.restaurants).toHaveLength(0);

    const allSearch = await request(app)
      .get('/api/restaurants')
      .set('Authorization', `Bearer ${token}`)
      .query({ city: 'Bengaluru', query: 'Spice Junction 13', openOnly: false });
    expect(allSearch.body.restaurants).toHaveLength(1);
    expect(allSearch.body.restaurants[0].id).toBe('R013');
    expect(allSearch.body.restaurants[0].isOpenNow).toBe(false);
  });

  it('enforces closed restaurants (static flag and overnight Asia/Kolkata hours)', async () => {
    try {
      const evalRes = await request(app).post('/api/eval/token').send({
        city: 'Bengaluru',
        diet: 'nonveg',
        allergens: [],
      });
      const token = evalRes.body.token as string;

      // R013 has is_open: false -> cannot add dish from R013
      const r013Dishes = await repo.listDishesByRestaurant('R013');
      const addClosedRes = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${token}`)
        .send({ dishId: r013Dishes[0]!.id, quantity: 1 });
      expect(addClosedRes.status).toBe(422);
      expect(addClosedRes.body.code).toBe('RESTAURANT_CLOSED');

      // Overnight restaurant R010 (18:00-02:00 IST, is_open: true)
      const r010Dishes = await repo.listDishesByRestaurant('R010');
      const dishR010 = r010Dishes[0]!;

      // 01:00 IST (19:30 UTC previous day) => OPEN; mint fresh token valid at this time
      clock.set('2026-12-23T19:30:00.000Z'); // 2026-12-24 01:00 IST
      const overnightEval = await request(app).post('/api/eval/token').send({
        city: 'Hyderabad',
        diet: 'nonveg',
        allergens: [],
      });
      const overnightToken = overnightEval.body.token as string;
      const openAt1am = await request(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${overnightToken}`)
        .send({ dishId: dishR010.id, quantity: 1 });
      expect(openAt1am.status).toBe(200);

      // 03:00 IST (21:30 UTC previous day) => CLOSED -> preview must refuse (use valid token minted at 03:00 IST)
      clock.set('2026-12-23T21:30:00.000Z'); // 2026-12-24 03:00 IST
      // Re-mint won't carry cart; instead advance 1h59m within token TTL from 01:00 IST -> 02:59 IST? No, just use a dedicated 4h TTL app over same repo!
      const longTtlApp = createApp({
        repo,
        clock,
        config: { ...TEST_CONFIG, evalTokenTtlSeconds: 24 * 3600 },
      });
      clock.set('2026-12-23T19:30:00.000Z'); // 01:00 IST
      const overnightEval2 = await request(longTtlApp).post('/api/eval/token').send({
        city: 'Hyderabad',
        diet: 'nonveg',
        allergens: [],
      });
      const overnightToken2 = overnightEval2.body.token as string;
      expect(
        (
          await request(longTtlApp)
            .post('/api/cart/items')
            .set('Authorization', `Bearer ${overnightToken2}`)
            .send({ dishId: dishR010.id, quantity: 1 })
        ).status,
      ).toBe(200);

      clock.set('2026-12-23T21:30:00.000Z'); // 03:00 IST (closed)
      const closedAt3am = await request(longTtlApp)
        .post('/api/orders/preview')
        .set('Authorization', `Bearer ${overnightToken2}`)
        .send({});
      expect(closedAt3am.status).toBe(422);
      expect(closedAt3am.body.code).toBe('RESTAURANT_CLOSED');
    } finally {
      // Restore daytime/evening IST (19:30 IST)
      clock.set('2026-12-23T14:00:00.000Z');
    }
  });

  it('derives order lifecycle from timestamps (surviving server restart) and enforces cancellation rules', async () => {
    const evalRes = await request(app).post('/api/eval/token').send({
      city: 'Bengaluru',
      diet: 'veg',
      allergens: [],
    });
    const token = evalRes.body.token as string;

    // Add D0001 from R001
    expect(
      (
        await request(app)
          .post('/api/cart/items')
          .set('Authorization', `Bearer ${token}`)
          .send({ dishId: 'D0001', quantity: 1 })
      ).status,
    ).toBe(200);

    // Preview & place
    const prev = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(prev.status).toBe(200);
    const confirmationId = prev.body.confirmationId as string;

    const placed = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId });
    expect(placed.status).toBe(201);
    const orderId = placed.body.order.id as string;
    expect(placed.body.order.status).toBe('PLACED');

    // Simulate server restart: brand-new repo + Express app over same dbHandle
    const restartedRepo = createDrizzleRepository(dbHandle.db);
    const restartedApp = createApp({ repo: restartedRepo, clock, config: TEST_CONFIG });

    // +20s => ACCEPTED
    clock.advanceMs(20_000);
    const sAccepted = await request(restartedApp)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(sAccepted.body.order.status).toBe('ACCEPTED');
    expect(sAccepted.body.order.canCancel).toBe(true);

    // +30s (total 50s) => PREPARING (cancel blocked!)
    clock.advanceMs(30_000);
    const sPreparing = await request(restartedApp)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(sPreparing.body.order.status).toBe('PREPARING');
    expect(sPreparing.body.order.canCancel).toBe(false);

    const cancelLate = await request(restartedApp)
      .post(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Changed my mind' });
    expect(cancelLate.status).toBe(409);
    expect(cancelLate.body.code).toBe('CANNOT_CANCEL');

    // +80s (total 130s) => OUT_FOR_DELIVERY
    clock.advanceMs(80_000);
    const sOut = await request(restartedApp)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(sOut.body.order.status).toBe('OUT_FOR_DELIVERY');

    // +120s (total 250s) => DELIVERED
    clock.advanceMs(120_000);
    const sDelivered = await request(restartedApp)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(sDelivered.body.order.status).toBe('DELIVERED');

    // Verify early cancel works on a new order in PLACED state
    await request(restartedApp)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ dishId: 'D0001', quantity: 1 });
    const prev2 = await request(restartedApp)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    const placed2 = await request(restartedApp)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmationId: prev2.body.confirmationId });
    const cancelOk = await request(restartedApp)
      .post(`/api/orders/${placed2.body.order.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Ordered by mistake' });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.order.status).toBe('CANCELLED');

    // Double-cancel rejected
    const cancelAgain = await request(restartedApp)
      .post(`/api/orders/${placed2.body.order.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(cancelAgain.status).toBe(409);

    // "Your usual" lists D0001 from delivered non-cancelled order
    const usual = await request(restartedApp)
      .get('/api/orders/usual')
      .set('Authorization', `Bearer ${token}`);
    expect(usual.status).toBe(200);
    expect(usual.body.suggestions[0].dishId).toBe('D0001');
  });

  it('prevents user A from reading or changing user B cart, preview confirmation, or orders', async () => {
    clock.set('2026-12-23T14:00:00.000Z');
    const aRes = await request(app).post('/api/eval/token').send({ city: 'Bengaluru', diet: 'veg' });
    const bRes = await request(app).post('/api/eval/token').send({ city: 'Bengaluru', diet: 'veg' });
    const tokenA = aRes.body.token as string;
    const tokenB = bRes.body.token as string;

    // User B adds D0001 & previews
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ dishId: 'D0001', quantity: 2 });
    const prevB = await request(app)
      .post('/api/orders/preview')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({});
    const confB = prevB.body.confirmationId as string;

    // User A sees empty cart (cannot read B's cart)
    const cartA = await request(app).get('/api/cart').set('Authorization', `Bearer ${tokenA}`);
    expect(cartA.body.cart.items).toHaveLength(0);

    // User A cannot update/delete B's cart item
    const patchA = await request(app)
      .patch('/api/cart/items/D0001')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ quantity: 5 });
    expect(patchA.status).toBe(404);

    // User A cannot consume B's confirmationId
    const hijackPlace = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ confirmationId: confB });
    expect(hijackPlace.status).toBe(403);
    expect(hijackPlace.body.code).toBe('CONFIRMATION_INVALID');

    // User B places order normally
    const orderB = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ confirmationId: confB });
    expect(orderB.status).toBe(201);
    const orderBId = orderB.body.order.id as string;

    // User A cannot list, read, or cancel B's order
    const listA = await request(app).get('/api/orders').set('Authorization', `Bearer ${tokenA}`);
    expect(listA.body.orders).toHaveLength(0);

    const readA = await request(app)
      .get(`/api/orders/${orderBId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(readA.status).toBe(404);

    const cancelA = await request(app)
      .post(`/api/orders/${orderBId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({});
    expect(cancelA.status).toBe(404);
  });
});
