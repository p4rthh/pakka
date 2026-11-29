// A minimal Upstash Redis REST server for tests: enough of GET, SET (EX/PX/NX), INCR, RPUSH,
// EXPIRE, LRANGE and the lock-release EVAL to back the store as a stubbed fetch.

export function fakeUpstash(token = "tok") {
  const data = new Map<string, string | string[]>();
  const requests: Array<{ url: string; body: unknown }> = [];
  const run = (cmd: string[]): unknown => {
    const [op, key, ...args] = cmd;
    switch (op.toUpperCase()) {
      case "GET":
        return typeof data.get(key) === "string" ? data.get(key) : null;
      case "SET": {
        if (args.map((a) => a.toUpperCase()).includes("NX") && data.has(key)) return null;
        data.set(key, args[0]);
        return "OK";
      }
      case "INCR": {
        const n = Number(data.get(key) ?? 0) + 1;
        data.set(key, String(n));
        return n;
      }
      case "RPUSH": {
        const list = (data.get(key) as string[] | undefined) ?? [];
        list.push(...args);
        data.set(key, list);
        return list.length;
      }
      case "EXPIRE":
        return 1;
      case "LRANGE":
        return [...((data.get(key) as string[] | undefined) ?? [])];
      case "EVAL": {
        // ["EVAL", script, "1", key, value]: compare-and-delete
        const [, k, v] = args;
        if (data.get(k) === v) {
          data.delete(k);
          return 1;
        }
        return 0;
      }
      default:
        return { error: `unsupported ${op}` };
    }
  };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    requests.push({ url, body });
    if ((init.headers as Record<string, string>).authorization !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
    const wrap = (cmd: string[]) => {
      if (!cmd.every((x) => typeof x === "string")) return { error: "args must be strings" };
      const result = run(cmd);
      return result && typeof result === "object" && "error" in result ? result : { result };
    };
    if (url.endsWith("/pipeline")) return Response.json((body as string[][]).map(wrap));
    return Response.json(wrap(body as string[]));
  }) as unknown as typeof fetch;
  return { data, requests, fetchImpl };
}
