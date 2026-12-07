import { getInfoPackageEmailForApi, getInfoPackageForApi, listInfoPackageEmailsForApi, listInfoPackagesForApi, PublicApiError, readInfoPackageEmailsApiFilter, readInfoPackagesApiQuery, sendInfoPackageForApi } from "@lobbystack/domain";
import { apiInfoPackageSendSchema } from "@lobbystack/shared";

import { packagesEnabled } from "../packages-setting";
import { data, handleApiRequest, pageQuery, readApiBody, uuidParam } from "./http";

// The v1 info package operations (docs/features/info-packages.md#the-api),
// which routes.ts binds into `v1` with every other operation. They read a
// business's packages and its package emails under packages:read, and send a
// package as the team does under packages:write. While PACKAGES_ENABLED is
// off, each answers 404 not_found after the key's own checks, as the
// dashboard's package pages do.

type Params<T extends string> = { params: Promise<Record<T, string>> };

const queryOf = (request: Request) => new URL(request.url).searchParams;

function requireOn(): void {
  if (!packagesEnabled()) throw new PublicApiError(404, "not_found", "Info packages are off on this deployment.");
}

export const packageRoutes = {
  listPackages: (request: Request) => handleApiRequest(request, "listPackages", async ({ context, caller }) => {
    requireOn();
    return { body: { data: await listInfoPackagesForApi(context, caller, readInfoPackagesApiQuery(queryOf(request))), next_cursor: null, has_more: false } };
  }),
  getPackage: (request: Request, { params }: Params<"package_id">) => handleApiRequest(request, "getPackage", async ({ context, caller }) => {
    requireOn();
    return { body: data(await getInfoPackageForApi(context, caller, uuidParam((await params).package_id, "package_id"))) };
  }),
  sendPackage: (request: Request, { params }: Params<"package_id">) => handleApiRequest(request, "sendPackage", async ({ context, caller }) => {
    requireOn();
    const packageId = uuidParam((await params).package_id, "package_id");
    return { status: 202, body: data(await sendInfoPackageForApi(context, caller, packageId, await readApiBody(request, apiInfoPackageSendSchema))) };
  }),
  listPackageEmails: (request: Request) => handleApiRequest(request, "listPackageEmails", async ({ context, caller }) => {
    requireOn();
    return { body: await listInfoPackageEmailsForApi(context, caller, { ...pageQuery(request), filter: readInfoPackageEmailsApiFilter(queryOf(request)) }) };
  }),
  getPackageEmail: (request: Request, { params }: Params<"email_id">) => handleApiRequest(request, "getPackageEmail", async ({ context, caller }) => {
    requireOn();
    return { body: data(await getInfoPackageEmailForApi(context, caller, uuidParam((await params).email_id, "email_id"))) };
  }),
};
