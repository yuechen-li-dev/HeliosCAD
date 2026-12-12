import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthorPanel } from './AuthorPanel';
import { request } from '../cloud/api';
import { capability } from '../platform/claude';

vi.mock('../cloud/api', async importOriginal => ({ ...await importOriginal<typeof import('../cloud/api')>(), request: vi.fn() }));
vi.mock('../platform/claude', async importOriginal => ({ ...await importOriginal<typeof import('../platform/claude')>(), capability: vi.fn() }));
const props = { workspace: { id: 'nightly', snapshot: vi.fn(), apply: vi.fn() }, requirements: '', onRequirementsChange: vi.fn(),
  onCheckpoint: vi.fn(), restoredRevision: 0, onBusyChange: vi.fn() };

describe('AI Author on the viewer’s Claude (Helios Nightly)', () => {
  it('uses the viewer’s Claude with no provider, key or Helios server', async () => {
    const sample = Object.assign(vi.fn(), { limits: vi.fn().mockResolvedValue({ tools: { maxCount: 20 } }) });
    vi.mocked(capability).mockResolvedValue(sample);
    render(<AuthorPanel {...props} claude />);
    await screen.findByText('Claude · your account');
    expect(screen.queryByLabelText('AI provider')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/API key/i)).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Engineering intent'), { target: { value: 'Add a 6 mm hole' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('says where Claude cannot be used, and leaves Send off', async () => {
    vi.mocked(capability).mockResolvedValue(null);
    render(<AuthorPanel {...props} claude />);
    await screen.findByText('Claude unavailable here');
    expect(screen.getByText(/The editor, examples and exports work without it/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Engineering intent'), { target: { value: 'Anything' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('treats a view that cannot run page tools as unavailable', async () => {
    const sample = Object.assign(vi.fn(), { limits: vi.fn().mockResolvedValue({}) });
    vi.mocked(capability).mockResolvedValue(sample);
    render(<AuthorPanel {...props} claude />);
    await screen.findByText('Claude unavailable here');
  });
});
