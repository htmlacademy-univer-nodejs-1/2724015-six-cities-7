import 'reflect-metadata';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { UserModel } from '../dist/shared/modules/user/user.entity.js';
import { UserService } from '../dist/shared/modules/user/user.service.js';
import { OfferService } from '../dist/shared/modules/offer/offer.service.js';

const run = promisify(execFile);
const cli = resolve('dist/main.cli.js');

test('CLI exposes help, package version and validates arguments', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
  assert.equal((await run(process.execPath, [cli, '--version'])).stdout.trim(), packageJson.version);
  assert.match((await run(process.execPath, [cli])).stdout, /--import <path>/);
  assert.match((await run(process.execPath, [cli, '--help'])).stdout, /--generate/);
  await assert.rejects(run(process.execPath, [cli, '--generate', '0', 'file.tsv', 'http://localhost']), { code: 1 });
});

test('Configuration accepts environment without an env file and rejects missing values', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'six-cities-config-'));
  const configUrl = new URL('../dist/shared/libs/config/rest-config.js', import.meta.url).href;
  const reflectUrl = new URL('../node_modules/reflect-metadata/Reflect.js', import.meta.url).href;
  const code = `import '${reflectUrl}'; import { RestConfig } from '${configUrl}'; console.log(new RestConfig().get('PORT'));`;
  const env = { ...process.env, PORT: '3456', DB_HOST: '127.0.0.1', DB_URI: 'mongodb://localhost/test', SALT: 'config-test-value', JWT_SECRET: 'configuration-test-secret-value-32-chars', UPLOAD_DIRECTORY: directory };
  try {
    assert.equal((await run(process.execPath, ['--input-type=module', '-e', code], { cwd: directory, env })).stdout.trim(), '3456');
    for (const key of ['PORT', 'DB_HOST', 'DB_URI', 'SALT', 'JWT_SECRET', 'UPLOAD_DIRECTORY']) {
      const incomplete = { ...env };
      delete incomplete[key];
      await assert.rejects(run(process.execPath, ['--input-type=module', '-e', code], { cwd: directory, env: incomplete }), { code: 1 });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('CLI imports records into the REST models using DB_URI', { skip: !process.env.TEST_DB_URI }, async () => {
  const uri = new URL(process.env.TEST_DB_URI);
  uri.pathname = `/six_cities_cli_test_${randomUUID()}`;
  const env = { ...process.env, DB_URI: uri.toString() };
  await mongoose.connect(uri.toString());
  try {
    await run(process.execPath, [cli, '--import', resolve('mocks/test.tsv')], { env });
    const user = await UserModel.findOne().select('+passwordHash');
    assert.ok(user);
    assert.match(user.passwordHash, /^[a-f\d]{32}:[a-f\d]{128}$/);
    assert.equal(user.avatar, '/static/default-avatar.png');
    const stored = await UserModel.collection.findOne({ _id: user._id });
    assert.equal(stored.password, undefined);
    const users = new UserService();
    assert.equal(await users.verifyCredentials(user.email, 'wrong123'), null);
    const offers = await new OfferService().find();
    assert.ok(offers.length > 0);
    const detail = await new OfferService().findById(offers[0]._id.toString());
    assert.equal(detail.author._id.toString(), user.id);
    assert.equal(detail.author.passwordHash, undefined);
    assert.equal(detail.rating, 1);
    const { stdout } = await run(process.execPath, [cli, '--version'], { env });
    assert.ok(stdout.trim());
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
