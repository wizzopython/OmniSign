import { createWorkspaceHandler } from '../server/workspace.ts';

export default { fetch: createWorkspaceHandler(process.env) };
