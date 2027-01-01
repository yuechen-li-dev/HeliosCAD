import type { DrawingCoverage, ExportFile, ExportFormat } from '@aetheris/cad';

export function drawingCoverage(formats: readonly ExportFormat[], files: readonly ExportFile[]) {
  if (!formats.some(format => ['pdf', 'svg', 'pptx', 'dxf'].includes(format))) return undefined;
  const coverage = files.find(file => file.drawingCoverage)?.drawingCoverage;
  if (!coverage) throw new Error('The compiler did not report drawing coverage. Update the runtime and export again.');
  return coverage;
}

export function drawingSummary(c: DrawingCoverage) {
  const holes = c.scheduledHoles ? ' · ' + c.scheduledHoles + (c.scheduledHoles === 1 ? ' hole' : ' holes') : '';
  if (c.family === 'ModelDimensions')
    return 'Dimensioned from the model' + holes + (c.missingRequirements.length ? ' · Open requirements are listed on the sheets' : ' · Review required');
  if (!c.nominalGeometryComplete)
    return 'Reference only · Incomplete dimensions. Use an authored drawing before manufacturing.';
  return 'Nominal dimensions complete' + holes + (c.missingRequirements.length ? ' · Requirements missing' : ' · Review required');
}
