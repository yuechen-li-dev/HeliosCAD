import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DxfImport } from './DxfImport';
import { readDesign, sourceFiles, unpackProject, packProject } from './localProject';

const read = (over = {}) => vi.fn().mockResolvedValue({ source: 'Model P {}', layers: ['CUT', 'DIM'], millimetresPerUnit: 1, problems: [], findings: [{ kind: 'LeftOut', message: 'A block is not read.' }], ...over });
const file = { name: 'base plate.dxf', text: '0\nEOF' };

it('asks for what a plan view cannot show, then opens the part with what the drawing left open', async () => {
  const reader = read(), onOpen = vi.fn(); render(<DxfImport file={file} read={reader} onOpen={onOpen} onClose={vi.fn()} />);
  const layer = await screen.findByLabelText('Layer');
  expect(screen.queryByText(/does not state its unit/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Open', hidden: true })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Thickness (mm)'), { target: { value: '14' } });
  fireEvent.change(layer, { target: { value: 'CUT' } }); fireEvent.change(screen.getByLabelText('General tolerance'), { target: { value: 'm' } });
  fireEvent.change(screen.getByLabelText(/back face/), { target: { value: 'a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Open', hidden: true }));
  await waitFor(() => expect(onOpen).toHaveBeenCalled());
  expect(reader).toHaveBeenLastCalledWith(file.text, 'base plate', 14, { layer: 'CUT', millimetresPerUnit: undefined, generalTolerance: 'm', backDatum: 'A' });
  expect(onOpen).toHaveBeenCalledWith({ root: 'base plate.firmament', documents: { 'base plate.firmament': 'Model P {}' } }, ['A block is not read.']);
});

it('keeps the file beside a source that reads it, with the unit the author gave', async () => {
  const onOpen = vi.fn(); render(<DxfImport file={file} read={read({ source: null, layers: ['0'], millimetresPerUnit: null })} onOpen={onOpen} onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(/does not state its unit/), { target: { value: 'inch' } });
  fireEvent.change(screen.getByLabelText('Thickness (mm)'), { target: { value: '3.5' } });
  fireEvent.click(screen.getByLabelText(/An outline at its drawn size/)); fireEvent.click(screen.getByRole('button', { name: 'Open', hidden: true }));
  await waitFor(() => expect(onOpen).toHaveBeenCalled());
  const project = onOpen.mock.calls[0][0];
  expect(project.documents[project.root]).toContain('Profile Outline = Dxf { file: "base plate.dxf"; units: inch }'); expect(project.documents[project.root]).toContain('to: 3.5mm');
  expect(sourceFiles(project.documents)).toEqual([project.root]);
  expect(unpackProject(packProject(project))).toEqual(project);
});

it('says why a drawing is not a part and stays open', async () => {
  const onOpen = vi.fn(); render(<DxfImport file={file} read={read({ source: null, problems: ['The outline is open at (0, 0).'] })} onOpen={onOpen} onClose={vi.fn()} />);
  await screen.findByLabelText('Layer');
  fireEvent.change(screen.getByLabelText('Thickness (mm)'), { target: { value: '2' } }); fireEvent.click(screen.getByRole('button', { name: 'Open', hidden: true }));
  expect(await screen.findByText('The outline is open at (0, 0).')).toBeInTheDocument(); expect(onOpen).not.toHaveBeenCalled();
});

it('does not take several drawings for a design', async () => {
  await expect(readDesign([new File(['0'], 'a.dxf'), new File(['0'], 'b.dxf')])).rejects.toThrow('one DXF at a time');
});
