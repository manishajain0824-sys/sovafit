import { ANDROID_APP_SIGNING_SHA256, ANDROID_UPLOAD_SHA256 } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /.well-known/assetlinks.json', () => {
  it('names the Play app and both signing keys as JSON, straight (no redirect)', async () => {
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('location')).toBeNull();
    const body = (await res.json()) as {
      relation: string[];
      target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
    }[];
    expect(body).toHaveLength(1);
    expect(body[0]?.relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(body[0]?.target.namespace).toBe('android_app');
    expect(body[0]?.target.package_name).toBe('app.sovafit.client');
    // Never empty, and always the Play signing key: without it no Play install would verify.
    expect(body[0]?.target.sha256_cert_fingerprints).toEqual([ANDROID_APP_SIGNING_SHA256, ANDROID_UPLOAD_SHA256]);
  });
});
