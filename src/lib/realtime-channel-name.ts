let channelSequence = 0;

/**
 * Supabase reuses an existing channel when its topic matches. A unique topic
 * prevents a remount from receiving a channel that is still subscribed while
 * its previous cleanup is completing.
 */
export function createUniqueRealtimeChannelName(scope: string): string {
  channelSequence += 1;
  return `${scope}-${channelSequence}`;
}
