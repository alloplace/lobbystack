import { followInfoPackageDownload } from "@lobbystack/domain";

import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { getStorageProvider } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One document of a package email's download page, /d/<token>/<item>: it
// sends the browser to the file, by a storage address that works for five
// minutes, or to the link's own address, and counts the download once there is
// one to send it to. A link that no longer opens the item goes back to the
// page, which says why. A link checker that only looks (HEAD) is sent on
// without a count.

type Params = { params: Promise<{ token: string; itemId: string }> };

const FILE_URL_SECONDS = 5 * 60;
const NO_STORE = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" };
const route = "/d/[token]/[itemId]";

async function follow(token: string, itemId: string, count: boolean): Promise<Response> {
  const domain = createWorkerDomainContext();
  let location: string | null;
  try {
    const target = await followInfoPackageDownload(domain, { token, itemId, count: false });
    location = !target ? null : target.kind === "link" ? target.url : await getStorageProvider().createDownloadUrl({ key: target.objectKey, expiresInSeconds: FILE_URL_SECONDS });
  } catch (error) {
    void reportServerError(error, { operation: "info_package.download", route });
    return new Response("The document couldn't open. Try again in a moment.", { status: 503, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8", "retry-after": "5" } });
  }
  if (!location) return new Response(null, { status: 303, headers: { ...NO_STORE, location: `/d/${encodeURIComponent(token)}` } });
  // The person still gets the document when only the count fails.
  if (count) await followInfoPackageDownload(domain, { token, itemId, count: true }).catch((error: unknown) => void reportServerError(error, { operation: "info_package.download_count", route }));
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
