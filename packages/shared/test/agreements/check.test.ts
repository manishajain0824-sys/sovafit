import { describe, expect, it } from 'vitest';
import { currentAgreements, stillToAgree } from '../../src/agreements/check';
import { CURRENT_AGREEMENT_VERSIONS, type AgreementKind } from '../../src/agreements/versions';

const now = (kind: AgreementKind) => ({ kind, version: CURRENT_AGREEMENT_VERSIONS[kind] });
const old = (kind: AgreementKind) => ({ kind, version: 'draft-2026-01-01' });
const WITHOUT_REFUNDS: AgreementKind[] = ['terms', 'privacy'];
const WITH_REFUNDS: AgreementKind[] = ['terms', 'privacy', 'refunds'];

describe('stillToAgree', () => {
  it('asks for every text when nothing is recorded', () => {
    expect(stillToAgree([], WITHOUT_REFUNDS)).toEqual(WITHOUT_REFUNDS);
    expect(stillToAgree([], WITH_REFUNDS)).toEqual(WITH_REFUNDS);
  });

  it('asks nothing once every listed text is recorded at its current version', () => {
    expect(stillToAgree([now('terms'), now('privacy')], WITHOUT_REFUNDS)).toEqual([]);
    expect(stillToAgree([now('refunds'), now('privacy'), now('terms')], WITH_REFUNDS)).toEqual([]);
  });

  it('a missing refunds row counts only while refunds is on the list', () => {
    const saved = [now('terms'), now('privacy')];
    expect(stillToAgree(saved, WITHOUT_REFUNDS)).toEqual([]);
    expect(stillToAgree(saved, WITH_REFUNDS)).toEqual(['refunds']);
  });

  it('an older version does not count, unless the current one is there too', () => {
    expect(stillToAgree([old('terms'), old('privacy')], WITHOUT_REFUNDS)).toEqual(WITHOUT_REFUNDS);
    expect(stillToAgree([now('terms'), old('privacy')], WITHOUT_REFUNDS)).toEqual(['privacy']);
    expect(stillToAgree([old('terms'), now('terms'), now('privacy')], WITHOUT_REFUNDS)).toEqual([]);
  });

  it('ignores rows for other texts', () => {
    expect(stillToAgree([now('health_data'), now('refunds')], WITHOUT_REFUNDS)).toEqual(WITHOUT_REFUNDS);
  });
});

describe('currentAgreements', () => {
  it('names only the texts asked for, at their current version', () => {
    expect(currentAgreements(WITHOUT_REFUNDS)).toEqual({ terms: CURRENT_AGREEMENT_VERSIONS.terms, privacy: CURRENT_AGREEMENT_VERSIONS.privacy });
    expect(Object.keys(currentAgreements(WITH_REFUNDS))).toEqual(WITH_REFUNDS);
  });
});
