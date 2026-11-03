import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ currentUser: vi.fn(), policy: vi.fn() }));
vi.mock("@/services/user.service", () => ({
  UserService: class {
    currentUser = mocks.currentUser;
    projectPagePolicy = mocks.policy;
  },
}));
vi.mock("@plane/logger", () => ({ logger: { error: vi.fn() } }));
import { beforeHandleMessage, onAuthenticate } from "@/lib/auth";
import type { HocusPocusServerContext } from "@/types";

function request() {
  return {
    requestHeaders: {},
    requestParameters: new URLSearchParams({
      documentType: "project_page",
      projectId: "project",
      workspaceSlug: "workspace",
    }),
    context: {} as HocusPocusServerContext,
    token: JSON.stringify({ id: "user", cookie: "test-session" }),
    documentName: "page",
    connection: { readOnly: false },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentUser.mockResolvedValue({ id: "user", display_name: "Member" });
});
describe("project wiki collaboration permissions", () => {
  it("rejects edits from an already connected member after permissions are revoked", async () => {
    mocks.policy.mockResolvedValueOnce({ can_edit_wiki: true }).mockResolvedValueOnce({ can_edit_wiki: false });
    const input = request();
    await onAuthenticate(input);
    await expect(beforeHandleMessage(input)).rejects.toThrow("Editing access changed");
  });
  it("makes restricted or guest connections read-only before editing starts", async () => {
    mocks.policy.mockResolvedValue({ can_edit_wiki: false });
    const input = request();
    await onAuthenticate(input);
    expect(input.connection.readOnly).toBe(true);
    expect(mocks.policy).toHaveBeenCalledWith("test-session", "workspace", "project", "page");
  });
  it("allows an authorized editor without raising an existing read-only connection", async () => {
    mocks.policy.mockResolvedValue({ can_edit_wiki: true });
    const input = request();
    await onAuthenticate(input);
    expect(input.connection.readOnly).toBe(false);
    input.connection.readOnly = true;
    await onAuthenticate(input);
    expect(input.connection.readOnly).toBe(true);
  });
  it("rejects a connection when the page permission check fails", async () => {
    mocks.policy.mockRejectedValue(new Error("Forbidden"));
    await expect(onAuthenticate(request())).rejects.toThrow("Forbidden");
  });
  it("rejects a mismatched user before requesting project permissions", async () => {
    mocks.currentUser.mockResolvedValue({ id: "another-user" });
    await expect(onAuthenticate(request())).rejects.toThrow("Authentication unsuccessful");
    expect(mocks.policy).not.toHaveBeenCalled();
  });
});
