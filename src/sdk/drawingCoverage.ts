import type { DrawingCoverage, ExportFile, ExportFormat } from '@aetheris/cad';

export function drawingCoverage(formats: readonly ExportFormat[], files: readonly ExportFile[]) {
  if (!formats.some(format => ['pdf', 'svg', 'pptx'].includes(format))) return undefined;
  const coverage = files.find(file => file.drawingCoverage)?.drawingCoverage;
  if (!coverage) throw new Error('The compiler did not report drawing coverage. Update the runtime and export again.');
  return coverage;
}

export function drawingSummary(c: DrawingCoverage) {
  if (!c.nominalGeometryComplete)
    return 'Reference only · Incomplete dimensions. Use an authored drawing before manufacturing.';
  const holes = c.scheduledHoles ? ' · ' + c.scheduledHoles + (c.scheduledHoles === 1 ? ' hole' : ' holes') : '';
  return 'Nominal dimensions complete' + holes + (c.missingRequirements.length ? ' · Requirements missing' : ' · Review required');
}
