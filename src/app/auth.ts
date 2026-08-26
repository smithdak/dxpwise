import type { AppScope, Principal } from "./types.js";

export class AuthenticationError extends Error {
  constructor(message = "authenticated Clerk user is required") {
    super(message);
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends Error {
  constructor(message = "insufficient workspace permission") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export function assertPrincipal(value: Principal): Principal {
  if (!value.userId?.trim()) {
    throw new AuthenticationError();
  }
  return value;
}

export function isWorkspaceAdmin(
  scope: Pick<AppScope, "workspaceKind" | "orgRole" | "orgPermissions">,
): boolean {
  return (
    scope.workspaceKind === "personal" ||
    scope.orgRole === "org:admin" ||
    scope.orgPermissions.includes("org:sys_profile:manage") ||
    scope.orgPermissions.includes("org:sys_billing:manage")
  );
}

export function assertWorkspaceAdmin(
  scope: Pick<AppScope, "workspaceKind" | "orgRole" | "orgPermissions">,
): void {
  if (!isWorkspaceAdmin(scope)) throw new AuthorizationError();
}
