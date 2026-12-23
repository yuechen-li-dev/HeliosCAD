/**
 * The build target. `artifact` is Helios served as a claude.ai artifact: one fixed page in a
 * sandboxed frame, no Helios server (no accounts, projects, publications or AI Author), routes
 * on a plain `#name`, and files saved through the viewer's download prompt.
 */
export const artifactBuild = import.meta.env.VITE_HELIOS_TARGET === 'artifact';
export const sitesBuild = import.meta.env.VITE_HELIOS_TARGET === 'sites';
/**
 * Helios Nightly, the Claude edition of the artifact build: the AI Author answers with the viewer's
 * own Claude (no key, no server) and each viewer's checkpoints are kept with the artifact.
 */
export const claudeEdition = artifactBuild && import.meta.env.VITE_HELIOS_EDITION === 'claude';
/** Editor support for Partdown parts. ShapeKit runs where Claude does, so only the Claude edition offers it. */
export const partdownTools = claudeEdition || import.meta.env.DEV;
/** What this build was made from, shown in the Claude edition: `Aetheris <sha> · Helios <sha> · <date>`. */
export const buildStamp: string = import.meta.env.VITE_HELIOS_BUILD_STAMP ?? '';
