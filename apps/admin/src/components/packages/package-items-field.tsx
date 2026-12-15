"use client";

import { ArrowDown, ArrowUp, FileText, Link2, Plus, Trash2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { INFO_PACKAGE_ITEM_NAME_MAX_LENGTH, INFO_PACKAGE_MAX_ITEMS } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadPackageFile } from "@/lib/storage-upload";
import { cn } from "@/lib/utils";
import { packageErrorMessage } from "./package-errors";
import { itemNameMissing } from "./package-issues";
import { formatBytes } from "./package-queries";

// A package's files and links in the editor, in the order the email and the
// download page list them: upload a file, add a link, rename, move and remove
// (docs/features/info-packages.md#know-what-a-package-is). Files are PDF, Word, PNG
// and JPEG, 25 MB each; links are https addresses.

export type DraftItem = { key: string; id?: string; storageObjectId?: string; url?: string; displayName: string; kind: "file" | "link"; fileName?: string; sizeBytes?: number | null };

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const ACCEPT = ".pdf,.docx,.png,.jpg,.jpeg";
const MAX_BYTES = 25 * 1024 * 1024;

/** The type a file is uploaded as: what the browser says, else what its extension says; null for a type packages don't take. */
export function packageFileContentType(file: { name: string; type: string }): string | null {
  const allowed = new Set(Object.values(CONTENT_TYPES));
  if (allowed.has(file.type)) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return CONTENT_TYPES[extension] ?? null;
}

let nextKey = 0;
export const newItemKey = () => `new-${(nextKey += 1)}`;

// onChange takes an update of the items as they are when it applies, so an
// upload that finishes after other changes adds its file to them. When the
// editor marks the list (after a click of Save, Switch on or Send a test finds
// no items or an item without a name, or a save refused for one), it is drawn
// in red, and describedBy names the message the editor shows under it; an item
// without a name is then marked on its own.
type Props = { businessId: string; items: DraftItem[]; onChange: (update: (items: DraftItem[]) => DraftItem[]) => void; disabled: boolean; invalid?: boolean; describedBy?: string | undefined };

export function PackageItemsField({ businessId, items, onChange, disabled, invalid = false, describedBy }: Props) {
  const { i18n, t } = useTranslation("packages");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [link, setLink] = useState({ name: "", url: "" });
  const full = items.length >= INFO_PACKAGE_MAX_ITEMS;

  const move = (key: string, by: -1 | 1) => onChange((current) => {
    const index = current.findIndex((item) => item.key === key);
    if (index < 0 || index + by < 0 || index + by >= current.length) return current;
    const next = [...current];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    return next;
  });

  const upload = async (file: File) => {
    const contentType = packageFileContentType(file);
    if (!contentType) { toast.error(t("editor.fileType")); return; }
    if (file.size > MAX_BYTES) { toast.error(t("editor.fileTooLarge")); return; }
    setUploading(true);
    try {
      const objectId = await uploadPackageFile({ businessId, file, contentType }, t("editor.uploadFailed"));
      const added: DraftItem = { key: newItemKey(), storageObjectId: objectId, kind: "file", displayName: file.name.replace(/\.[^.]+$/, "").slice(0, INFO_PACKAGE_ITEM_NAME_MAX_LENGTH) || file.name.slice(0, INFO_PACKAGE_ITEM_NAME_MAX_LENGTH), fileName: file.name, sizeBytes: file.size };
      onChange((current) => [...current, added]);
    } catch (error) {
      toast.error(error instanceof Error && error.message === t("editor.uploadFailed") ? error.message : packageErrorMessage(error, t, "editor.uploadFailed"));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const addLink = () => {
    const url = link.url.trim();
    if (!/^https:\/\/\S+$/.test(url)) { toast.error(t("errors.url")); return; }
    const added: DraftItem = { key: newItemKey(), url, kind: "link", displayName: (link.name.trim() || url).slice(0, INFO_PACKAGE_ITEM_NAME_MAX_LENGTH) };
    onChange((current) => [...current, added]);
    setLink({ name: "", url: "" });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="package-items">
      {items.length ? (
        <ol className={cn("flex flex-col divide-y rounded-lg border", invalid && "border-destructive")}>
          {items.map((item, index) => (
            <li className="flex flex-wrap items-center gap-2 p-3" key={item.key}>
              {item.kind === "file" ? <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : <Link2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
              <Input aria-describedby={invalid && itemNameMissing(item) ? describedBy : undefined} aria-invalid={(invalid && itemNameMissing(item)) || undefined} aria-label={t("editor.itemName", { position: index + 1 })} className="min-w-40 flex-1" disabled={disabled} maxLength={INFO_PACKAGE_ITEM_NAME_MAX_LENGTH} onChange={(event) => { const displayName = event.target.value; onChange((current) => current.map((other) => (other.key === item.key ? { ...other, displayName } : other))); }} value={item.displayName} />
              <span className="min-w-0 max-w-64 truncate text-xs text-muted-foreground" title={item.url ?? item.fileName}>
                {item.kind === "link" ? item.url : [item.fileName, item.sizeBytes ? formatBytes(item.sizeBytes, locale) : null].filter(Boolean).join(" · ")}
              </span>
              <div className="ml-auto flex items-center gap-1">
                <Button aria-label={t("editor.moveUp", { name: item.displayName })} disabled={disabled || index === 0} onClick={() => move(item.key, -1)} size="icon-sm" type="button" variant="ghost"><ArrowUp /></Button>
                <Button aria-label={t("editor.moveDown", { name: item.displayName })} disabled={disabled || index === items.length - 1} onClick={() => move(item.key, 1)} size="icon-sm" type="button" variant="ghost"><ArrowDown /></Button>
                <Button aria-label={t("editor.remove", { name: item.displayName })} disabled={disabled} onClick={() => onChange((current) => current.filter((other) => other.key !== item.key))} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>
              </div>
            </li>
          ))}
        </ol>
      ) : <p className={cn("rounded-lg border border-dashed p-4 text-sm", invalid ? "border-destructive text-destructive" : "text-muted-foreground")}>{t("editor.noItems")}</p>}
      {disabled ? null : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <input accept={ACCEPT} className="sr-only" id={`${id}-file`} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); }} ref={fileInput} type="file" />
          <Button aria-describedby={items.length ? undefined : describedBy} disabled={uploading || full} onClick={() => fileInput.current?.click()} type="button" variant="outline"><Upload data-icon="inline-start" />{t(uploading ? "editor.uploading" : "editor.upload")}</Button>
          <div className="flex flex-1 flex-col gap-2 sm:flex-row">
            <Input aria-label={t("editor.linkName")} disabled={full} maxLength={INFO_PACKAGE_ITEM_NAME_MAX_LENGTH} onChange={(event) => setLink({ ...link, name: event.target.value })} placeholder={t("editor.linkName")} value={link.name} />
            <Input aria-label={t("editor.linkUrl")} disabled={full} onChange={(event) => setLink({ ...link, url: event.target.value })} placeholder="https://" type="url" value={link.url} />
            <Button disabled={full || !link.url.trim()} onClick={addLink} type="button" variant="outline"><Plus data-icon="inline-start" />{t("editor.addLink")}</Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("editor.filesHint", { count: INFO_PACKAGE_MAX_ITEMS })}</p>
    </div>
  );
}
