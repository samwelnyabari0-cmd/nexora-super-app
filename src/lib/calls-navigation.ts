export function isCallsHubActiveNavItem(path: string, destination: string): boolean {
  if (path === "/calls") return destination === "/profile";
  return destination === "/" ? path === "/" : path.startsWith(destination);
}
