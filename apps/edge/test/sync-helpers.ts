// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- operations must be committed in order */

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { workspaceStub } from "../src/auth/stub";
import type { TCommitResult } from "../src/workspace/sync/engine";
import type { TEntity, TOperation, TOpType } from "../src/workspace/sync/types";
import { ROLE } from "../src/workspace/permissions";
import type { WorkspaceDO } from "../src/workspace/workspace-do";
import { addMember, createWorkspace, signup, type TTestUser } from "./helpers";

export const uuid = () => crypto.randomUUID();

export const op = (
  entity: TEntity,
  type: TOpType,
  entityId: string,
  fields: Record<string, unknown> = {},
  clientId = "test-client-0001"
): TOperation => ({ id: uuid(), clientId, type, entity, entityId, fields, ts: Date.now() });

export const expectCommitted = (result: TCommitResult) => {
  if (result.kind !== "committed") throw new Error(`expected commit, got ${JSON.stringify(result)}`);
  return result;
};

export const expectRejected = (result: TCommitResult, status: number, code: string) => {
  expect(result).toMatchObject({ kind: "rejected", status, code });
};

/**
 * A workspace with: admin (workspace admin, not in the project), member (workspace member and project
 * admin, created the project), member2 (project member), guest (workspace and project guest) and
 * outsider (workspace member, not in the project).
 */
export const setupProject = async () => {
  const admin = await signup("wsadmin");
  const member = await signup("owner");
  const member2 = await signup("member2");
  const guest = await signup("guest");
  const outsider = await signup("outsider");
  const workspace = await createWorkspace(admin);
  await addMember(workspace.slug, admin, member, ROLE.MEMBER);
  await addMember(workspace.slug, admin, member2, ROLE.MEMBER);
  await addMember(workspace.slug, admin, guest, ROLE.GUEST);
  await addMember(workspace.slug, admin, outsider, ROLE.MEMBER);
  const stub = workspaceStub(env, workspace.id);
  await stub.setProFeatures(await env.PRO!.features(workspace.id));

  const run = (actor: TTestUser, operation: TOperation) =>
    runInDurableObject(stub, (instance: WorkspaceDO) => instance.submit(actor.id, operation));
  const sql = (query: string, ...bindings: unknown[]) =>
    runInDurableObject(stub, (_instance, state) => state.storage.sql.exec(query, ...bindings).toArray());
  const snapshot = (actor: TTestUser) =>
    runInDurableObject(stub, (instance: WorkspaceDO) => instance.snapshot(actor.id));

  const projectId = uuid();
  expectCommitted(await run(member, op("project", "create", projectId, { name: "Alpha", identifier: "ALP" })));
  for (const [user, role] of [
    [member2, ROLE.MEMBER],
    [guest, ROLE.GUEST],
  ] as const) {
    expectCommitted(
      await run(member, op("project_member", "create", uuid(), { project_id: projectId, user_id: user.id, role }))
    );
  }
  const [defaultState] = await sql("SELECT id FROM states WHERE project_id = ? AND is_default = 1", projectId);

  const createItem = async (actor: TTestUser, fields: Record<string, unknown> = {}) => {
    const itemId = uuid();
    const result = await run(
      actor,
      op("work_item", "create", itemId, { project_id: projectId, name: "Item", ...fields })
    );
    return { itemId, result };
  };

  return {
    admin,
    member,
    member2,
    guest,
    outsider,
    workspace,
    stub,
    run,
    sql,
    snapshot,
    projectId,
    defaultStateId: String(defaultState!.id),
    createItem,
  };
};
