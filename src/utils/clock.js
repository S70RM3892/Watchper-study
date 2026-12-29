// Estimate of the server's clock, so that shared playback can allow for the network delay
let offset = 0;
let synced = false;

export const isClockSynced = () => synced;
export const serverNow = () => Date.now() + offset;

// The quickest of a few round trips gives the best estimate
export async function syncClock(socket) {
  let best = Infinity;
  for (let i = 0; i < 5; i += 1) {
    const sentAt = Date.now();
    try {
      const now = await socket.timeout(3000).emitWithAck('time:now', {});
      const roundTrip = Date.now() - sentAt;
      if (roundTrip < best) {
        best = roundTrip;
        offset = now + roundTrip / 2 - Date.now();
        synced = true;
      }
    } catch {
      return; // Offline: the next connect tries again
    }
  }
}
