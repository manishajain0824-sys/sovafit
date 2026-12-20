import { describe, expect, it } from 'vitest';
import { LEGAL_IDENTITY, LEGAL_IDENTITY_IS_PLACEHOLDER } from './legal-identity';

describe('legal identity (owner decision, 14 Dec 2026)', () => {
  it('names the business, city only, and a named grievance officer', () => {
    expect(LEGAL_IDENTITY.name).toBe('Sovafit Technologies');
    expect(LEGAL_IDENTITY.address).toBe('New Delhi, India');
    expect(LEGAL_IDENTITY.supportEmail).toBe('support@sovafit.app');
    expect(LEGAL_IDENTITY.grievanceOfficer).toBe('Manisha Jain, Grievance Officer (Proprietor), Sovafit Technologies');
    expect(LEGAL_IDENTITY.grievanceEmail).toBe('support@sovafit.app');
    expect(LEGAL_IDENTITY.courtsCity).toBe('New Delhi');
  });
  it('is no longer a placeholder: the owner filled the identity (20 Dec 2026)', () => {
    expect(LEGAL_IDENTITY_IS_PLACEHOLDER).toBe(false);
  });
});
