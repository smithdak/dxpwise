export interface ShellAccessInput {
  clerkConfigured: boolean;
  clerkSignedIn: boolean;
}

export function isSurfaceNavigationAvailable({
  clerkConfigured,
  clerkSignedIn,
}: ShellAccessInput): boolean {
  return clerkConfigured && clerkSignedIn;
}
