import { error, guarded, json } from "@/server/http";
import { getSession, sessionView } from "@/server/store";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  return guarded(async () => {
    const session = await getSession(id);
    return session ? json(sessionView(session)) : error(404, "no such session");
  });
}
