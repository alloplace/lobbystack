import type { Metadata } from "next";

import { profileRouteMetadata, renderProfileRoute } from "@/components/public-profile/profile-route";

// A receptionist's own page under the business page, answered by that
// receptionist. A paused or archived receptionist's page, or the default
// one's, sends visitors to the business page.
//
// A QR sign of a receptionist that runs a survey opens the page with the
// sign's code in the address, ?via=<code>, which the page checks before it
// lets a survey's response name the sign (docs/features/surveys.md).

type ReceptionistRouteProps = { params: Promise<{ slug: string; handle: string }>; searchParams?: Promise<{ [key: string]: string | string[] | undefined }> };

export async function generateMetadata({ params }: ReceptionistRouteProps): Promise<Metadata> {
  const { slug, handle } = await params;
  return profileRouteMetadata(slug, handle);
}

export default async function ReceptionistProfileRoute({ params, searchParams }: ReceptionistRouteProps) {
  const [{ slug, handle }, query] = await Promise.all([params, searchParams]);
  return renderProfileRoute(slug, handle, { via: typeof query?.via === "string" ? query.via : undefined });
}
