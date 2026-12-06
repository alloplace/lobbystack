import { followInfoPackageDownload } from "@lobbystack/domain";

import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { getStorageProvider } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One document of a package email's download page, /d/<token>/<item>: it
// counts the download and sends the browser to the file, by a storage address
// that works for five minutes, or to the link's own address. A link that no
// longer opens the item goes back to the page, which says why. A link checker
// that only looks (HEAD) is sent on without a count.

type Params = { params: Promise<{ token: string; itemId: string }> };

const FILE_URL_SECONDS = 5 * 60;
const NO_STORE = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" };

async function follow(token: string, itemId: string, count: boolean): Promise<Response> {
  let target;
  try {
    target = await followInfoPackageDownload(createWorkerDomainContext(), { token, itemId, count });
  } catch (error) {
    void reportServerError(error, { operation: "info_package.download", route: "/d/[token]/[itemId]" });
    return new Response("The document couldn't open. Try again in a moment.", { status: 503, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8", "retry-after": "5" } });
  }
  if (!target) return new Response(null, { status: 303, headers: { ...NO_STORE, location: `/d/${encodeURIComponent(token)}` } });
  const location = target.kind === "link" ? target.url : await getStorageProvider().createDownloadUrl({ key: target.objectKey, expiresInSeconds: FILE_URL_SECONDS });
  return new Response(null, { status: 303, headers: { ...NO_STORE, location } });
}

export async function GET(_request: Request, { params }: Params) {
  const { token, itemId } = await params;
  return await follow(token, itemId, true);
}

export async function HEAD(_request: Request, { params }: Params) {
  const { token, itemId } = await params;
  return await follow(token, itemId, false);
}
