interface Env {
  CARD_STATS?: KVNamespace;
}

type Step = "opened" | "finished";
type Usage = Partial<Record<Step, number>>;

const STEPS: readonly Step[] = ["opened", "finished"];
const YEAR_PATTERN = /^\d{4}$/;
const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/;

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const body = (await request.json().catch(() => null)) as {
    year?: unknown;
    player?: unknown;
    step?: unknown;
  } | null;
  const year = String(body?.year ?? "");
  const slug = String(body?.player ?? "");
  const step = STEPS.find((candidate) => candidate === body?.step);
  if (!YEAR_PATTERN.test(year) || !SLUG_PATTERN.test(slug) || !step) {
    return new Response("Bad request", { status: 400 });
  }
  const kv = env.CARD_STATS;
  if (!kv) {
    return new Response(null, { status: 204 });
  }
  const key = `wrapped-usage:${year}:${slug}`;
  const { metadata } = await kv.getWithMetadata<Usage>(key);
  const usage = metadata ?? {};
  if (!usage[step]) {
    await kv.put(key, "", { metadata: { ...usage, [step]: Date.now() } });
  }
  return new Response(null, { status: 204 });
};
