"use client";

import { X } from "lucide-react";
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { WidgetPosition } from "@lobbystack/shared";

import { cn } from "@/lib/utils";
import { EntryPointReceptionist } from "../receptionists/entry-point-receptionist";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { Button } from "../ui/button";
import { ButtonGroup } from "../ui/button-group";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "../ui/field";
import { Input } from "../ui/input";
import { NativeSelect, NativeSelectOption } from "../ui/native-select";
import { Surface } from "../ui/surface";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { COLOR_PRESETS, DEFAULT_COLOR, GREETING_MAX, NAME_MAX, SUBTITLE_MAX, TITLE_MAX, WIDGET_LOCALE_OPTIONS, displayWebsite, longColor, nameFromWebsites, parseColor, parseWebsite, type WidgetDraft } from "./widget-model";

// The fields of a widget's dialogs: General (name, websites, receptionist),
// Look (colour, position and the chat's words) and Chat options.

export type DraftChange = (change: Partial<WidgetDraft>) => void;

/** Buttons that pick one of a few choices, the chosen one filled. */
export function SegmentedChoice<T extends string>({ labelledBy, value, options, onChange, disabled = false }: { labelledBy: string; value: T; options: Array<{ value: T; label: string; icon?: ReactNode }>; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <ButtonGroup aria-labelledby={labelledBy}>
      {options.map((option) => (
        <Button aria-pressed={option.value === value} disabled={disabled} key={option.value} onClick={() => onChange(option.value)} size="sm" type="button" variant={option.value === value ? "default" : "outline"}>
          {option.icon}{option.label}
        </Button>
      ))}
    </ButtonGroup>
  );
}

/** What a websites field says about itself to the dialog around it: what's typed in it and not added yet, and its input. */
export type WebsitesTyping = { onTextChange: (text: string) => void; inputRef: RefObject<HTMLInputElement | null> };

/**
 * The websites a widget runs on, one chip each. A website is added on Enter,
 * a comma, a paste or leaving the field, checked first; Backspace in the
 * empty field takes the last one off. `requireOne` warns while the list is
 * empty, since the chat then shows nowhere. `typing` tells the dialog what's
 * typed and not added yet, which it saves or refuses with the rest.
 */
export function WebsitesField({ websites, onChange, typing, disabled = false, requireOne = true, compact = false }: { websites: string[]; onChange: (websites: string[]) => void; typing?: WebsitesTyping | undefined; disabled?: boolean; requireOne?: boolean; compact?: boolean }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const ownInput = useRef<HTMLInputElement>(null);
  const input = typing?.inputRef ?? ownInput;
  const [text, setTypedText] = useState("");
  const setText = (next: string) => { setTypedText(next); typing?.onTextChange(next); };
  const [problem, setProblem] = useState<string | null>(null);
  const commit = (raw: string) => {
    const parts = raw.split(/[\s,]+/).filter(Boolean);
    const added: string[] = [];
    const rejected: string[] = [];
    let repeated: string | null = null;
    for (const part of parts) {
      const origin = parseWebsite(part);
      if (!origin) rejected.push(part);
      else if (websites.includes(origin) || added.includes(origin)) repeated = origin;
      else added.push(origin);
    }
    if (added.length) onChange([...websites, ...added]);
    setText(rejected.join(" "));
    setProblem(rejected[0] ? t("widget.fields.invalidWebsite", { value: rejected[0] }) : repeated ? t("widget.fields.duplicateWebsite", { website: displayWebsite(repeated) }) : null);
  };
  const empty = requireOne && websites.length === 0;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t("widget.fields.websites")}</FieldLabel>
      <div className={cn("flex min-h-9 flex-wrap items-center gap-1.5 rounded-2xl border border-input bg-input/30 px-2 py-1.5 transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", disabled && "opacity-50", (problem || empty) && "border-destructive")}>
        {websites.length ? (
          <ul aria-label={t("widget.fields.websites")} className="contents">
            {websites.map((website) => (
              <li className="inline-flex max-w-full items-center gap-1 rounded-full bg-muted py-0.5 ps-2.5 pe-1 text-sm" key={website}>
                <span className="truncate" dir="ltr">{displayWebsite(website)}</span>
                {disabled ? null : (
                  <button aria-label={t("widget.fields.removeWebsite", { website: displayWebsite(website) })} className="flex size-5 flex-none items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => { onChange(websites.filter((item) => item !== website)); input.current?.focus(); }} type="button">
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {disabled ? null : (
          <input
            aria-describedby={[compact ? "" : `${id}-hint`, problem || empty ? `${id}-problem` : ""].filter(Boolean).join(" ") || undefined}
            aria-invalid={problem ? true : undefined}
            autoCapitalize="none"
            autoComplete="off"
            className="h-6 min-w-40 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            dir="ltr"
            id={id}
            inputMode="url"
            ref={input}
            onBlur={() => { if (text.trim()) commit(text); }}
            onChange={(event) => { setText(event.target.value); setProblem(null); }}
            onKeyDown={(event) => {
              if ((event.key === "Enter" || event.key === ",") && text.trim()) { event.preventDefault(); commit(text); }
              else if (event.key === "Enter") event.preventDefault();
              else if (event.key === "Backspace" && !text && websites.length) onChange(websites.slice(0, -1));
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text");
              if (/[\s,]/.test(pasted.trim())) { event.preventDefault(); commit(`${text} ${pasted}`); }
            }}
            placeholder={websites.length ? t("widget.fields.websitesMore") : t("widget.fields.websitesPlaceholder")}
            spellCheck={false}
            value={text}
          />
        )}
      </div>
      {problem || empty ? <p className="text-sm text-destructive" id={`${id}-problem`} role="alert">{problem ?? t("widget.fields.noWebsites")}</p> : null}
      {compact ? null : <FieldDescription id={`${id}-hint`}>{t("widget.fields.websitesHint")}</FieldDescription>}
    </Field>
  );
}

/** The accent colour: a picker, its code to type, and a few colours to pick at once. */
export function ColorField({ value, onChange, disabled = false, invalid = false }: { value: string; onChange: (color: string) => void; disabled?: boolean; invalid?: boolean }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const parsed = parseColor(value);
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t("widget.fields.color")}</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label={t("widget.fields.colorPicker")} className="size-9 flex-none cursor-pointer rounded-full border-0 bg-transparent p-0 disabled:cursor-not-allowed [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-black/10 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-black/10 [&::-webkit-color-swatch-wrapper]:p-0" disabled={disabled} onChange={(event) => onChange(event.target.value)} type="color" value={longColor(parsed ?? DEFAULT_COLOR)} />
        <Input aria-describedby={invalid ? `${id}-problem` : undefined} aria-invalid={invalid || undefined} autoComplete="off" className="w-28 font-mono" disabled={disabled} id={id} maxLength={7} onChange={(event) => onChange(event.target.value)} spellCheck={false} value={value} />
        <div className="flex flex-wrap items-center gap-1.5">
          {COLOR_PRESETS.map((preset) => {
            const chosen = parsed?.toLowerCase() === preset;
            return <button aria-label={t("widget.fields.colorPreset", { color: preset })} aria-pressed={chosen} className={cn("size-6 rounded-full ring-1 ring-black/10 transition-shadow disabled:cursor-not-allowed disabled:opacity-50", chosen && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} disabled={disabled} key={preset} onClick={() => onChange(preset)} style={{ background: preset }} type="button" />;
          })}
        </div>
      </div>
      {invalid ? <p className="text-sm text-destructive" id={`${id}-problem`} role="alert">{t("widget.fields.invalidColor")}</p> : null}
    </Field>
  );
}

export function PositionField({ value, onChange, disabled = false }: { value: WidgetPosition; onChange: (position: WidgetPosition) => void; disabled?: boolean }) {
  const { t } = useTranslation("settings");
  const id = useId();
  return (
    <Field>
      <FieldTitle id={id}>{t("widget.fields.position")}</FieldTitle>
      <SegmentedChoice disabled={disabled} labelledBy={id} onChange={onChange} options={[
        { value: "bottom-left", label: t("widget.positions.bottomLeft") },
        { value: "bottom-center", label: t("widget.positions.bottomCenter") },
        { value: "bottom-right", label: t("widget.positions.bottomRight") },
      ]} value={value} />
    </Field>
  );
}

/** General: the widget's name, its websites and who answers. */
export function GeneralFields({ draft, onChange, receptionists, websitesTyping, ownOrigin = "", readOnly = false }: { draft: WidgetDraft; onChange: DraftChange; receptionists: ReceptionistOption[]; websitesTyping?: WebsitesTyping | undefined; ownOrigin?: string; readOnly?: boolean }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const defaultName = receptionists.find((receptionist) => receptionist.isDefault)?.name ?? "";
  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={id}>{t("widget.fields.name")}</FieldLabel>
        <Input disabled={readOnly} id={id} maxLength={NAME_MAX} onChange={(event) => onChange({ name: event.target.value })} placeholder={nameFromWebsites(draft.websites, ownOrigin) || t("widget.fields.namePlaceholder")} value={draft.name} />
        <FieldDescription>{t("widget.fields.nameHint")}</FieldDescription>
      </Field>
      <WebsitesField disabled={readOnly} onChange={(websites) => onChange({ websites })} typing={websitesTyping} websites={draft.websites} />
      <EntryPointReceptionist hint={t("widget.fields.receptionistHint", { name: defaultName })} label={t("widget.fields.receptionist")} onChange={(receptionistId) => onChange({ receptionistId })} readOnly={readOnly} receptionists={receptionists} value={draft.receptionistId} />
    </FieldGroup>
  );
}

/** Look: the colour and corner of the bubble, and the words at the top of the chat. */
export function LookFields({ draft, onChange, businessName, readOnly = false, colorInvalid = false }: { draft: WidgetDraft; onChange: DraftChange; businessName: string; readOnly?: boolean; colorInvalid?: boolean }) {
  const { t } = useTranslation("settings");
  const id = useId();
  return (
    <FieldGroup>
      <ColorField disabled={readOnly} invalid={colorInvalid} onChange={(color) => onChange({ color })} value={draft.color} />
      <PositionField disabled={readOnly} onChange={(position) => onChange({ position })} value={draft.position} />
      <Field>
        <FieldLabel htmlFor={`${id}-title`}>{t("widget.fields.title")}</FieldLabel>
        <Input disabled={readOnly} id={`${id}-title`} maxLength={TITLE_MAX} onChange={(event) => onChange({ title: event.target.value })} placeholder={businessName || t("widget.fields.titlePlaceholder")} value={draft.title} />
        <FieldDescription>{t("widget.fields.titleHint", { name: businessName || t("widget.fields.titlePlaceholder") })}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-subtitle`}>{t("widget.fields.subtitle")}</FieldLabel>
        <Input disabled={readOnly} id={`${id}-subtitle`} maxLength={SUBTITLE_MAX} onChange={(event) => onChange({ subtitle: event.target.value })} placeholder={t("widget.fields.subtitlePlaceholder")} value={draft.subtitle} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-greeting`}>{t("widget.fields.greeting")}</FieldLabel>
        <Textarea disabled={readOnly} id={`${id}-greeting`} maxLength={GREETING_MAX} onChange={(event) => onChange({ greeting: event.target.value })} placeholder={t("widget.fields.greetingPlaceholder")} value={draft.greeting} />
        <FieldDescription>{t("widget.fields.greetingHint")}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-language`}>{t("widget.fields.localeOverride")}</FieldLabel>
        <NativeSelect className="w-full" disabled={readOnly} id={`${id}-language`} onChange={(event) => onChange({ language: event.target.value as WidgetDraft["language"] })} value={draft.language}>
          <NativeSelectOption value="">{t("widget.locales.visitor")}</NativeSelectOption>
          {WIDGET_LOCALE_OPTIONS.map((option) => <NativeSelectOption key={option.value} value={option.value}>{t(option.labelKey)}</NativeSelectOption>)}
        </NativeSelect>
      </Field>
      <p className="text-sm text-muted-foreground">{t("widget.fields.appearanceHint")}</p>
    </FieldGroup>
  );
}

function OptionRow({ title, hint, checked, onCheckedChange, disabled, children }: { title: string; hint: string; checked: boolean; onCheckedChange: (checked: boolean) => void; disabled: boolean; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6 p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium" id={`${id}-title`}>{title}</p>
        <p className="text-sm text-muted-foreground" id={`${id}-hint`}>{hint}</p>
        {checked && children ? <div className="mt-2 flex flex-col gap-2.5">{children}</div> : null}
      </div>
      <Switch aria-describedby={`${id}-hint`} aria-labelledby={`${id}-title`} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function CheckLine({ label, checked, onCheckedChange, disabled }: { label: string; checked: boolean; onCheckedChange: (checked: boolean) => void; disabled: boolean }) {
  return <label className="flex w-fit items-center gap-2.5 text-sm"><Checkbox checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />{label}</label>;
}

/** Chat options: the visitor's contact details, and chatting with the team. */
export function ChatOptionsFields({ draft, onChange, readOnly = false }: { draft: WidgetDraft; onChange: DraftChange; readOnly?: boolean }) {
  const { t } = useTranslation("settings");
  const lead = draft.lead;
  // A form asked for before the chat shows even with the button after the first message off, so either turns the option on.
  const asking = lead.enabled || lead.showBeforeChat;
  const changeLead = (change: Partial<WidgetDraft["lead"]>) => onChange({ lead: { ...lead, ...change } });
  return (
    <Surface className="flex flex-col divide-y p-0">
      <OptionRow checked={asking} disabled={readOnly} hint={t("widget.fields.leadHint")} onCheckedChange={(checked) => changeLead(checked ? { enabled: true } : { enabled: false, showBeforeChat: false })} title={t("widget.fields.leadEnabled")}>
        <CheckLine checked={lead.requireEmail} disabled={readOnly} label={t("widget.fields.requireEmail")} onCheckedChange={(checked) => changeLead({ requireEmail: checked })} />
        <CheckLine checked={lead.requirePhone} disabled={readOnly} label={t("widget.fields.requirePhone")} onCheckedChange={(checked) => changeLead({ requirePhone: checked })} />
        <CheckLine checked={lead.showBeforeChat} disabled={readOnly} label={t("widget.fields.showBeforeChat")} onCheckedChange={(checked) => changeLead({ showBeforeChat: checked })} />
      </OptionRow>
      <OptionRow checked={draft.liveChat} disabled={readOnly} hint={t("widget.fields.liveChatHint")} onCheckedChange={(checked) => onChange({ liveChat: checked })} title={t("widget.fields.liveChat")} />
    </Surface>
  );
}
