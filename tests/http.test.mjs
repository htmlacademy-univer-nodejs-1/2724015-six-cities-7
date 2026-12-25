import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { createRestContainer } from '../dist/shared/container/rest-container.js';
import { Component } from '../dist/shared/container/component.js';
import { Controller } from '../dist/shared/libs/rest/controller.js';
import { UserModel } from '../dist/shared/modules/user/user.entity.js';
import { FavoriteModel, OfferModel } from '../dist/shared/modules/offer/offer.entity.js';

class FailingController extends Controller {
  constructor() {
    super();
    this.addRoute({ path: '/', method: 'get', handler: async () => {
      await Promise.resolve();
      throw new Error('Private server details');
    } });
  }
}

test('Express handles resource routes and synchronous/asynchronous failures', { skip: !process.env.TEST_DB_URI }, async () => {
  const uri = new URL(process.env.TEST_DB_URI);
  uri.pathname = `/six_cities_http_test_${randomUUID()}`;
  const uploadDirectory = await mkdtemp(join(tmpdir(), 'six-cities-http-'));
  const config = { UPLOAD_DIRECTORY: uploadDirectory, PORT: 0, DB_URI: uri.toString(), SALT: 'integration-test-secret', JWT_SECRET: 'integration-test-jwt-secret-at-least-32' };
  const logs = [];
  const container = createRestContainer();
  container.rebind(Component.Config).toConstantValue({ get: (key) => config[key] });
  container.rebind(Component.Logger).toConstantValue({ info() {}, error: (message) => logs.push(message) });
  const application = container.get(Component.Application);
  application.app.use('/test-error', new FailingController().router);
  await application.init();
  try {
    await Promise.all([UserModel.init(), OfferModel.init(), FavoriteModel.init()]);
    const base = `http://127.0.0.1:${application.server.address().port}`;
    async function request(path, method = 'GET', body, token) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    }
    const unknown = await request('/missing');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.type, 'HTTP_ERROR');
    const failure = await request('/test-error');
    assert.equal(failure.status, 500);
    assert.deepEqual(failure.body, { type: 'SERVER_ERROR', message: 'Internal server error' });
    assert.ok(logs.some((line) => line.includes('Private server details')));
    const invalidJson = await fetch(`${base}/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    assert.equal(invalidJson.status, 400);
    assert.equal((await invalidJson.json()).type, 'HTTP_ERROR');

    const preflight = await fetch(`${base}/offers`, { method: 'OPTIONS', headers: {
      Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.ok(preflight.headers.get('access-control-allow-methods').includes('POST'));
    assert.equal((await request('/users', 'POST', { name: '', email: 'invalid' })).status, 400);
    assert.equal((await request('/auth/login', 'POST', {})).status, 400);
    for (const [path, method] of [
      ['/users/avatar', 'POST'], ['/offers', 'POST'], ['/offers/favorites', 'GET'],
      ['/offers/invalid', 'PATCH'], ['/offers/invalid', 'DELETE'],
      ['/offers/invalid/favorite', 'POST'], ['/offers/invalid/favorite', 'DELETE'],
      ['/offers/invalid/comments', 'POST'],
    ]) {
      assert.equal((await request(path, method)).status, 401, `${method} ${path}`);
    }
    for (const invalid of [null, [], {}, { name: 'A' }]) {
      assert.equal((await request('/users', 'POST', invalid)).status, 400);
    }
    const ownerData = { name: 'Owner', email: 'owner@example.com', password: 'secret123', type: 'pro' };
    const owner = await request('/users', 'POST', ownerData);
    assert.equal(owner.status, 201);
    assert.ok(owner.body.id);
    assert.equal(owner.body._id, undefined);
    assert.equal(owner.body.passwordHash, undefined);
    assert.equal(owner.body.password, undefined);
    assert.equal((await request('/users', 'POST', ownerData)).status, 409);
    assert.equal((await request('/auth/login', 'POST', { email: ownerData.email, password: 'wrong123' })).status, 401);
    const login = await request('/auth/login', 'POST', { email: ownerData.email, password: ownerData.password });
    assert.equal(login.status, 200);
    const token = login.body.token;
    assert.ok(token);
    assert.equal((await request('/auth/login', 'GET', undefined, token)).body.id, owner.body.id);
    assert.equal((await request('/auth/login')).status, 401);
    assert.equal((await request('/auth/login', 'GET', undefined, `${token}tampered`)).status, 401);
    assert.equal((await request('/users', 'POST', ownerData, token)).status, 403);

    const avatar = new FormData();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    avatar.set('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png');
    const upload = await fetch(`${base}/users/avatar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: avatar });
    assert.equal(upload.status, 200);
    const uploaded = await upload.json();
    assert.match(uploaded.avatar, /^\/uploads\/.*\.png$/);
    const image = await fetch(`${base}${uploaded.avatar}`);
    assert.equal(image.status, 200);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
    const oversized = new FormData();
    oversized.set('avatar', new Blob([Buffer.alloc(2 * 1024 * 1024 + 1)], { type: 'image/png' }), 'large.png');
    assert.equal((await fetch(`${base}/users/avatar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: oversized })).status, 413);
    const fake = new FormData();
    fake.set('avatar', new Blob(['not a PNG'], { type: 'image/png' }), 'fake.png');
    assert.equal((await fetch(`${base}/users/avatar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fake })).status, 400);
    assert.equal(owner.body.avatar, '/static/default-avatar.png');
    assert.equal((await fetch(`${base}${owner.body.avatar}`)).status, 200);
    const guestData = { name: 'Guest', email: 'guest@example.com', password: 'secret456', type: 'regular' };
    const guest = await request('/users', 'POST', guestData);
    const guestToken = (await request('/auth/login', 'POST', { email: guestData.email, password: guestData.password })).body.token;
    const data = {
      title: 'Apartment in Paris', description: 'Spacious apartment in the city center',
      date: '2026-01-01', city: 'Paris', previewImage: 'https://example.com/preview.jpg',
      images: Array(6).fill('https://example.com/photo.jpg'), isPremium: true, type: 'apartment',
      rooms: 2, guests: 3, price: 150, amenities: ['Breakfast'],
      latitude: 48.85661, longitude: 2.351499,
    };
    assert.equal((await request('/offers', 'POST', data)).status, 401);
    assert.equal((await request('/offers', 'POST', { ...data, author: guest.body.id }, token)).status, 400);
    const offer = await request('/offers', 'POST', data, token);
    assert.equal(offer.status, 201);
    const id = offer.body.id;
    assert.equal(offer.body.author.id, owner.body.id);
    assert.equal(offer.body.author.passwordHash, undefined);
    assert.equal((await request(`/offers/${id}`)).status, 200);
    const list = await request('/offers');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal((await request('/offers?count=1')).body.length, 1);
    assert.equal(list.body[0].description, undefined);
    assert.equal((await request('/offers/premium?city=Paris')).body.length, 1);
    assert.equal((await request('/offers/favorites')).status, 401);
    assert.equal((await request('/offers?count=-1')).status, 400);
    assert.equal((await request('/offers/invalid-id')).status, 400);
    assert.equal((await request('/offers/invalid-id/comments')).status, 400);
    assert.equal((await request('/offers/000000000000000000000000/comments')).status, 404);
    assert.equal((await request('/offers?count=1&count=2')).status, 400);
    assert.equal((await request('/offers/000000000000000000000000')).status, 404);
    assert.equal((await request(`/offers/${id}`, 'PATCH', { price: 200 }, guestToken)).status, 403);
    assert.equal((await request(`/offers/${id}`, 'PATCH', { price: 200 }, token)).body.price, 200);
    assert.equal((await request(`/offers/${id}/favorite`, 'POST', undefined, guestToken)).body.isFavorite, true);
    assert.equal((await request('/offers/favorites', 'GET', undefined, guestToken)).body.length, 1);
    assert.equal((await request('/offers/favorites', 'GET', undefined, token)).body.length, 0);
    assert.equal((await request('/offers')).body[0].isFavorite, false);
    assert.equal((await request('/offers', 'GET', undefined, guestToken)).body[0].isFavorite, true);
    assert.equal((await request('/offers', 'GET', undefined, token)).body[0].isFavorite, false);
    assert.equal((await request('/offers/premium?city=Paris', 'GET', undefined, guestToken)).body[0].isFavorite, true);
    assert.equal((await request(`/offers/${id}/comments`, 'POST', { text: 'Great apartment', rating: 5 })).status, 401);
    const comment = await request(`/offers/${id}/comments`, 'POST', {
      text: 'Great apartment', rating: 5,
    }, guestToken);
    assert.equal((await request(`/offers/${id}/comments`, 'POST', { text: 'Great apartment', rating: 5, author: owner.body.id }, guestToken)).status, 400);
    assert.equal(comment.status, 201);
    assert.equal(comment.body.author.id, guest.body.id);
    assert.equal(comment.body.author.passwordHash, undefined);
    assert.equal((await request(`/offers/${id}/comments`)).body.length, 1);
    assert.equal((await request(`/offers/${id}/favorite`, 'DELETE' , undefined, guestToken)).body.isFavorite, false);
    assert.equal((await request(`/offers/${id}`, 'DELETE', undefined, guestToken)).status, 403);
    for (const invalid of [ { title: 'short' }, { rooms: 0 }, { guests: 11 }, { price: '200' },
      { city: 'London' }, { images: [] }, { amenities: [] }, { latitude: 91 },
      { isPremium: 'true' }, { date: 'invalid' }, { previewImage: 'invalid' } ]) {
      assert.equal((await request('/offers', 'POST', { ...data, ...invalid }, token)).status, 400);
    }
    for (const invalid of [{ price: null }, { author: owner.body.id }, {}, { rating: 5 }]) {
      assert.equal((await request(`/offers/${id}`, 'PATCH', invalid, token)).status, 400);
    }
    for (const invalid of [{ text: 'bad' }, { rating: 6 }, { rating: 1.5 }, { date: '2020-01-01' }]) {
      assert.equal((await request(`/offers/${id}/comments`, 'POST', { text: 'Great apartment', rating: 5, ...invalid }, guestToken)).status, 400);
    }
    assert.equal((await request('/offers/invalid/comments', 'POST', { text: 'Great apartment', rating: 5 }, guestToken)).status, 400);
    assert.equal((await request('/offers/premium?city=London')).status, 400);
    assert.equal((await request('/offers/premium')).status, 400);
    const removed = await request(`/offers/${id}`, 'DELETE', undefined, token);
    assert.equal(removed.status, 204);
    assert.equal(removed.body, null);
    assert.equal((await request(`/offers/${id}`, 'DELETE', undefined, token)).status, 404);
    assert.equal((await request(`/offers/${id}/comments`)).status, 404);
  } finally {
    await mongoose.connection.dropDatabase();
    await application.close();
    await rm(uploadDirectory, { recursive: true, force: true });
  }
});
