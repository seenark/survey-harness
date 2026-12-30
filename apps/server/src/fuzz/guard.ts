const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Throws unless the database is a local one whose name ends in `_test` and every storage endpoint is
 * local: the fuzzer empties the database and writes objects.
 */
export function assertTestTarget(databaseUrl: string, ...storageEndpoints: string[]): void {
  const db = new URL(databaseUrl);
  // A query parameter such as `?host=` overrides the address in front of it.
  if (!LOCAL_HOSTS.has(db.hostname) || !db.pathname.endsWith("_test") || db.search !== "") {
    throw new Error(`fuzz: refusing the database ${db.host}${db.pathname}${db.search}`);
  }
  for (const endpoint of storageEndpoints) {
    const { hostname, host } = new URL(endpoint);
    if (!LOCAL_HOSTS.has(hostname)) throw new Error(`fuzz: refusing the storage at ${host}`);
  }
}
