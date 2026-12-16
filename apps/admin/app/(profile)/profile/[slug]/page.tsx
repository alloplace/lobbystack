import type { Metadata } from "next";

import { profileRouteMetadata, renderProfileRoute } from "@/components/public-profile/profile-route";

// A business's public page, answered by its default receptionist. Where
// receptionists are listings, a paused or archived listing's QR sign opens it
// with the sign's code, ?via=<code>, and the listing's old address with its
// handle, ?from=<handle>: the page checks either, and its chat and calls say
// that listing isn't taking questions.

type ProfileRouteProps = { params: Promise<{ slug: string }>; searchParams?: Promise<{ [key: string]: string | string[] | undefined }> };

export async function generateMetadata({ params }: ProfileRouteProps): Promise<Metadata> {
  const { slug } = await params;
  return profileRouteMetadata(slug, null);
}

export default async function PublicProfileRoute({ params, searchParams }: ProfileRouteProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  return renderProfileRoute(slug, null, { via: typeof query?.via === "string" ? query.via : undefined, from: typeof query?.from === "string" ? query.from : undefined });
}
