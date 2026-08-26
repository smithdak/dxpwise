export interface ShellAccessInput {
  authRequired: boolean;
  clerkMode: boolean;
  clerkSignedIn: boolean;
  serverAuthenticated: boolean;
}

export function isSurfaceNavigationAvailable({
  authRequired,
  clerkMode,
  clerkSignedIn,
  serverAuthenticated,
}: ShellAccessInput): boolean {
  return !authRequired || (clerkMode ? clerkSignedIn : serverAuthenticated);
}
