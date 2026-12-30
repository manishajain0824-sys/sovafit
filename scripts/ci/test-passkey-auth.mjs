// Tests for passkey-auth.mjs (ci.yml runs it): node scripts/ci/test-passkey-auth.mjs
import assert from 'node:assert/strict';
import console from 'node:console';
import { IMAGE, passkeyEnv, retry, runArgs, withoutValues } from './passkey-auth.mjs';

const old = {
  HostConfig: { NetworkMode: 'supabase_network_x' },
  Config: { Cmd: ['gotrue'], Labels: { 'com.supabase.cli.project': 'x' }, Env: ['PATH=/bin', 'GOTRUE_JWT_SECRET=a=b', 'GOTRUE_PASSKEY_ENABLED=false', 'GOTRUE_WEBAUTHN_RP_ID=other'] },
};
const env = passkeyEnv(old.Config.Env, 'http://localhost:3300/');
assert.deepEqual(env, [
  'GOTRUE_JWT_SECRET=a=b',
  'GOTRUE_PASSKEY_ENABLED=true',
  'GOTRUE_WEBAUTHN_RP_ID=localhost',
  'GOTRUE_WEBAUTHN_RP_DISPLAY_NAME=Sovafit',
  'GOTRUE_WEBAUTHN_RP_ORIGINS=http://localhost:3300',
]);
assert.throws(() => passkeyEnv([], 'https://coach.sovafit.app'), /only for a local site/);

const args = runArgs('supabase_auth_x', old, env);
// ghcr.io, like the rest of the stack (setup-cli points the CLI there): public.ecr.aws refuses anonymous CI pulls.
assert.match(IMAGE, /^ghcr\.io\/supabase\/gotrue:v[\d.]+@sha256:[0-9a-f]{64}$/, 'the image is pinned to its content, on ghcr.io');
assert.deepEqual(args.slice(-2), [IMAGE, 'gotrue']);
assert.ok(args.includes('com.supabase.cli.project=x'), 'keeps the labels, so `supabase stop` finds it');
assert.ok(!args.some((a) => a.includes('a=b')), 'no setting value on the command line');
assert.equal(args[args.indexOf('GOTRUE_JWT_SECRET') - 1], '-e');

const waits = [];
const wait = async (ms) => void waits.push(ms);
let calls = 0;
const failing = (times) => () => {
  if (++calls <= times) throw new Error(`no ${calls}`);
  return 'pulled';
};
assert.equal(await retry(failing(2), { wait }), 'pulled', 'the third try counts');
assert.deepEqual(waits, [5000, 10000]);
calls = 0;
await assert.rejects(retry(failing(3), { wait }), /no 3/, 'gives up after three');
assert.equal(calls, 3);

assert.equal(
  withoutValues('dial postgres://u:secret@db failed, port 9999', ['DB=postgres://u:secret@db', 'KEY=secret', 'PORT=9999', 'EMPTY=']),
  'dial *** failed, port 9999',
  'no setting value in the public log',
);
console.log('ok   passkey-auth');
