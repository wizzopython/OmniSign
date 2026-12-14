import type {
  AuditLogItem, DeploymentLog, DeviceScreen, LayoutCanvas, MediaAsset, Playlist, ScheduleEvent,
} from '../types/signage.ts';

export interface Workspace {
  screens: DeviceScreen[];
  assets: MediaAsset[];
  layouts: LayoutCanvas[];
  playlists: Playlist[];
  schedules: ScheduleEvent[];
  deployments: DeploymentLog[];
  auditLogs: AuditLogItem[];
}

export const emptyWorkspace: Workspace = {
  screens: [], assets: [], layouts: [], playlists: [], schedules: [], deployments: [], auditLogs: [],
};

export const collections = Object.keys(emptyWorkspace) as (keyof Workspace)[];

export type WorkspaceChange = {
  [K in keyof Workspace]: {
    collection: K;
    id: string;
    before: Workspace[K][number] | null;
    after: Workspace[K][number] | null;
  }
}[keyof Workspace];

export function sameRecord(left: unknown, right: unknown) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

export function workspaceChanges(before: Workspace, after: Workspace): WorkspaceChange[] {
  return collections.flatMap(collection => {
    if (before[collection] === after[collection]) return [];
    const previous = new Map(before[collection].map(record => [record.id, record] as const));
    const current = new Map(after[collection].map(record => [record.id, record] as const));
    // Apply new records back to front because each insert prepends.
    return [...new Set([...current.keys()].reverse().concat([...previous.keys()]))].flatMap(id => {
      const oldRecord = previous.get(id) ?? null;
      const newRecord = current.get(id) ?? null;
      return sameRecord(oldRecord, newRecord) ? [] : [{
        collection, id, before: oldRecord, after: newRecord,
      } as WorkspaceChange];
    });
  });
}

export function applyWorkspaceChanges(workspace: Workspace, changes: WorkspaceChange[]) {
  const next = { ...workspace };
  for (const { collection, id, after } of changes) {
    const records = next[collection];
    const index = records.findIndex(record => record.id === id);
    const updated = [...records];
    if (index < 0) {
      if (after) updated.unshift(after);
    } else if (after) {
      updated[index] = after;
    } else {
      updated.splice(index, 1);
    }
    Object.assign(next, { [collection]: updated });
  }
  return next;
}

export function canApplyWorkspaceChanges(workspace: Workspace, changes: WorkspaceChange[]) {
  return changes.every(({ collection, id, before, after }) => {
    const existing = workspace[collection].find(record => record.id === id) ?? null;
    return sameRecord(existing, before) || sameRecord(existing, after);
  });
}
