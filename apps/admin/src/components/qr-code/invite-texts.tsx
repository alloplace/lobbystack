import { useTranslation } from "react-i18next";

import { phoneDisplay } from "@/lib/public-profile-page";

import type { PublicProfileSettingsResponse } from "../live-public-profile-settings-surface";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "../ui/field";
import type { EntryLinkView } from "./qr-links";

// The sign card's Invite texts box (docs/features/public-profile-and-qr.md):
// the sign prints the number the receptionist answers texts at, under the
// call to scan, with the link's code when it is a link's sign. Off until the
// owner ticks it, so a sign printed before looks the same; like the rest of
// the sign, the choice isn't saved.

/**
 * The number a sign may invite texts to, as it prints it: none where the
 * receptionist doesn't answer texts, or on an external link's sign, which no
 * receptionist answers. The number is always a Canadian local one, so a
 * business with no country on its address writes it as Canadians do.
 */
export function signTextNumber(view: Pick<PublicProfileSettingsResponse, "textNumber" | "settings">, link: Pick<EntryLinkView, "externalUrl"> | null): string | null {
  if (!view.textNumber || link?.externalUrl) return null;
  return phoneDisplay(view.textNumber, view.settings.address.countryCode ?? "CA");
}

/** Invite texts: `number` as the sign prints it, `withCode` when the sign is a link's. */
export function InviteTexts({ id, checked, onChange, number, withCode }: { id: string; checked: boolean; onChange: (checked: boolean) => void; number: string; withCode: boolean }) {
  const { t } = useTranslation("settings");
  return (
    <Field orientation="horizontal">
      <Checkbox aria-describedby={`${id}-hint`} checked={checked} id={id} onCheckedChange={(next) => onChange(next === true)} />
      <FieldContent>
        <FieldLabel htmlFor={id}>{t("qrCode.text.label")}</FieldLabel>
        <FieldDescription id={`${id}-hint`}>{t(withCode ? "qrCode.text.hintCode" : "qrCode.text.hint", { number })}</FieldDescription>
      </FieldContent>
    </Field>
  );
}
