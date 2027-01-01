import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/app/(admin)/coaches/actions', () => ({ setSova: vi.fn() }));

const { SovaSwitch } = await import('./sova-switch');
const html = (on: boolean, blocked: boolean) =>
  renderToStaticMarkup(createElement(SovaSwitch, { workspaceId: 'w', coachId: 'c', coachName: 'Maya Ortiz', on, blocked }));

describe('SovaSwitch', () => {
  it('is a named switch with its state in words, and asks before turning on', () => {
    const out = html(false, false);
    expect(out).toContain('role="switch"');
    expect(out).toContain('aria-checked="false"');
    expect(out).toContain('aria-label="Sova for Maya Ortiz"');
    expect(out).toContain('>Off<');
    expect(out).toContain('Turn Sova on for Maya Ortiz?');
    expect(out).toContain('This goes in the audit log.');
    expect(out).toContain('>Turn on<');
  });

  it('asks before turning off', () => {
    const out = html(true, false);
    expect(out).toContain('aria-checked="true"');
    expect(out).toContain('>On<');
    expect(out).toContain('Turn Sova off for Maya Ortiz?');
    expect(out).toContain('>Turn off<');
  });

  it('greyed: can still be tapped, says why, and offers only Close', () => {
    const out = html(false, true);
    expect(out).toContain('aria-disabled="true"');
    expect(out).not.toContain(' disabled=""');
    expect(out).toContain('Sova can’t be turned on yet');
    expect(out).toContain('Clients can’t turn Sova off yet');
    expect(out).toContain('>Close<');
    expect(out).not.toContain('Turn on');
    expect(out).not.toContain('audit log');
  });
});
