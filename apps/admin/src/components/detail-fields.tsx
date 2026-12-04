"use client";

import { useState, type ComponentProps } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Copy } from "lucide-react";

import { cn } from "@/lib/utils";

export function truncateId(value: string, maxLength = 16): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

/** Copies text and remembers which field was copied for 1.5 seconds. */
export function useCopiedField() {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  function copy(text: string, field: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1_500);
    });
  }
  return { copiedField, copy };
}

// On phones the page has no top padding (layout/main.tsx), so the link keeps a little space below the sidebar button.
// onNavigate runs before the link leaves the page and can keep it there, as an editor with unsaved changes does.
export function BackLink({ href, label, onNavigate }: { href: string; label: string; onNavigate?: ComponentProps<typeof Link>["onNavigate"] | undefined }) {
  return <Link className="type-body-muted mt-2 inline-flex w-fit items-center gap-1.5 transition-colors hover:text-foreground md:mt-0" href={href} {...(onNavigate ? { onNavigate } : {})}><ArrowLeft className="size-4" />{label}</Link>;
}

export function DetailSection({ children, className, title }: { children: React.ReactNode; className?: string; title: string }) {
  return <section className={cn("flex flex-col gap-4 px-4 py-4", className)}><h3 className="font-heading text-base font-medium">{title}</h3>{children}</section>;
}

export function MetadataField({ copied, copyLabel, label, maskValue, onCopy, value }: { copied?: boolean; copyLabel?: string; label: string; maskValue?: boolean; onCopy?: () => void; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="type-meta">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className={cn("type-body truncate", maskValue && "ph-mask")}>{value}</span>
        {onCopy ? <button aria-label={copyLabel} className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/60 transition-colors hover:text-foreground", copied && "text-emerald-500")} onClick={onCopy} type="button">{copied ? <CheckCircle2 className="size-3" /> : <Copy className="size-3" />}</button> : null}
      </div>
    </div>
  );
}
