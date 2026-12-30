/** Offline recovery may restore a composition, but must never publish it. */
export function shouldRestoreOfflineDraftOnReconnect(online: boolean, publishWhenOnline?: boolean): boolean {
  return online && publishWhenOnline === true;
}
