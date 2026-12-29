// Opus defaults to 20 ms packets. Browsers take the packet length they send from the description
// of the other side, so apply this to every remote description. With 10 ms packets the voice arrived
// about 3 ms sooner (63 against 66 ms, median, same machine), for about twice the packet overhead.
export function lowLatencyAudio({ type, sdp }) {
  const tuned = sdp.replace(
    /^m=audio [^\r\n]*\r\n(?:(?!m=)[^\r\n]+\r\n)*/gm,
    (section) => `${section.replace(/a=(?:max)?ptime:\d+\r\n/g, '')}a=ptime:10\r\na=maxptime:10\r\n`
  );
  return { type, sdp: tuned };
}
