export interface ProjectSnapshot { root: string; documents: Record<string, string>; referenceIds?: string[] }
export const cloneProject = (project: ProjectSnapshot): ProjectSnapshot => ({ ...project, root: project.root, documents: Object.assign(Object.create(null), project.documents), ...(project.referenceIds ? { referenceIds: [...project.referenceIds] } : {}) });

export function sameProject(a: ProjectSnapshot, b: ProjectSnapshot) {
  return a.root === b.root && Object.keys(a.documents).length === Object.keys(b.documents).length
    && Object.entries(a.documents).every(([path, text]) => Object.hasOwn(b.documents, path) && b.documents[path] === text)
    && JSON.stringify(a.referenceIds ?? []) === JSON.stringify(b.referenceIds ?? []);
}

export interface EditableWorkspace {
  id: string;
  busy?: boolean;
  snapshot(): { project: ProjectSnapshot; revision: number };
  apply(project: ProjectSnapshot, expectedRevision: number, label: string): Promise<boolean>;
}
