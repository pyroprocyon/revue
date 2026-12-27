import { expect, it, vi } from 'vitest';
import { deferredPage } from './deferredPage';

it('loads a page again after a failed preload', async () => {
  const Reviewers = () => null;
  const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Reviewers);
  const { preload } = deferredPage(load);
  await expect(preload()).rejects.toThrow('offline');
  await expect(preload()).resolves.toEqual({ default: Reviewers });
  await preload();
  expect(load).toHaveBeenCalledTimes(2);
});
