import { beforeEach, describe, expect, it, vi } from 'vitest';

let rpcError: Record<string, unknown> | null = null;
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: () => Promise.resolve(null), setItem: () => Promise.resolve(undefined), removeItem: () => Promise.resolve(undefined) } }));
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./access-check', () => ({ confirmPaused: () => Promise.resolve(false) }));
vi.mock('./coach-meals-api', () => ({ fetchCoachMeals: () => Promise.resolve([]) }));
vi.mock('./outbox-files', () => ({ photoUri: () => '' }));
vi.mock('./outbox', () => ({ OutboxSendError: class extends Error {} }));
vi.mock('./food-send', () => ({ sendFoodOpWith: () => Promise.resolve(undefined) }));
vi.mock('./supabase', () => ({ supabase: { rpc: () => Promise.resolve({ error: rpcError }) } }));
const { saveMyGoal } = await import('./food-api');

const goal = { calories: 2000, protein: 150, carbs: 200, fat: 60 };
beforeEach(() => {
  rpcError = null;
});

describe('saveMyGoal wording (false No signal)', () => {
  it('a dropped connection says No connection', async () => {
    rpcError = { message: 'TypeError: Network request failed', details: '', hint: '', code: '' };
    await expect(saveMyGoal('w', goal, '')).rejects.toThrow(/No connection/);
  });
  it('a timeout or held request says Couldn\'t save your goals', async () => {
    rpcError = { message: 'TypeError: Network request failed', details: '', hint: 'Request was aborted (timeout or manual cancellation)', code: '' };
    await expect(saveMyGoal('w', goal, '')).rejects.toThrow("Couldn't save your goals. Please try again.");
  });
});
