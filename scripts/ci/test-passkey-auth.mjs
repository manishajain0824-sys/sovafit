// Tests for passkey-auth.mjs (ci.yml runs it): node scripts/ci/test-passkey-auth.mjs
import assert from 'node:assert/strict';
import console from 'node:console';
import { IMAGE, passkeyEnv, runArgs } from './passkey-auth.mjs';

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
assert.match(IMAGE, /^public\.ecr\.aws\/supabase\/gotrue:v[\d.]+@sha256:[0-9a-f]{64}$/, 'the image is pinned to its content');
assert.deepEqual(args.slice(-2), [IMAGE, 'gotrue']);
assert.ok(args.includes('com.supabase.cli.project=x'), 'keeps the labels, so `supabase stop` finds it');
assert.ok(!args.some((a) => a.includes('a=b')), 'no setting value on the command line');
assert.equal(args[args.indexOf('GOTRUE_JWT_SECRET') - 1], '-e');
console.log('ok   passkey-auth');
