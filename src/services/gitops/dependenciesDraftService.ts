import { DependenciesDraftRecord } from '../../types/appDependencies';

const STORAGE_KEY = 'devforge.cd.dependencies-draft.v1';

export function createDependenciesDraftId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `draft-${Date.now().toString(36)}-${rand}`;
}

export function saveDependenciesDraft(
  draft: Omit<DependenciesDraftRecord, 'savedAt'>
): DependenciesDraftRecord {
  const record: DependenciesDraftRecord = {
    ...draft,
    draftId: draft.draftId || createDependenciesDraftId(),
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore quota/privacy storage errors.
  }
  return record;
}

export function loadDependenciesDraft(): DependenciesDraftRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DependenciesDraftRecord;
    if (!parsed || typeof parsed !== 'object' || !parsed.draftId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDependenciesDraft(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors.
  }
}
