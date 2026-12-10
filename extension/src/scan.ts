// Finding the phone on the local network. Extensions can't use network
// discovery (mDNS) or even learn the computer's own address, so this knocks on
// the usual home network ranges. Pure logic: the network call is passed in.

/** Answer from a phone with Vaultly sync on. */
export interface Hello {
  name: string;
  phoneId: string;
}

/** A Hello; "alive" when something answered without being Vaultly; null when nothing did in time. */
export type ProbeResult = Hello | "alive" | null;
export type Probe = (address: string, timeoutMs: number) => Promise<ProbeResult>;

// Common home/office router ranges. shortcut: others aren't scanned; typing the address still works.
export const COMMON_PREFIXES = [
  "192.168.1", "192.168.0", "192.168.2", "192.168.3", "192.168.4", "192.168.8", "192.168.10",
  "192.168.31", "192.168.43", "192.168.50", "192.168.68", "192.168.86", "192.168.88",
  "192.168.100", "192.168.178", "10.0.0", "10.0.1", "10.1.1", "10.10.0", "172.16.0",
];

export const prefixOf = (address: string) => address.split(":")[0].split(".").slice(0, 3).join(".");

export interface Found extends Hello {
  address: string;
}

/**
 * Finds Vaultly phones. First checks which ranges exist (their router, usually
 * at .1, answers or refuses quickly; a range that isn't there just times out),
 * then asks every address in those ranges.
 */
export async function scan(
  probe: Probe,
  port: number,
  { prefixes = COMMON_PREFIXES, concurrency = 64 }: { prefixes?: string[]; concurrency?: number } = {},
): Promise<Found[]> {
  const checked = await Promise.all(prefixes.map(async (p) => [p, await probe(`${p}.1:${port}`, 800)] as const));
  let live = checked.filter(([, r]) => r !== null).map(([p]) => p);
  if (live.length === 0) live = prefixes.slice(0, 2); // a router that ignores us: try the two most common

  const found: Found[] = [];
  for (const [p, r] of checked) if (r && r !== "alive") found.push({ address: `${p}.1:${port}`, ...r });

  const queue = live.flatMap((p) => Array.from({ length: 253 }, (_, i) => `${p}.${i + 2}:${port}`));
  const worker = async () => {
    for (let address = queue.shift(); address; address = queue.shift()) {
      const r = await probe(address, 1500);
      if (r && r !== "alive") found.push({ address, ...r });
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return found;
}
