"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { RECEPTIONIST_INSTRUCTIONS_MAX_LENGTH, type TextReplyMode } from "@lobbystack/shared";

import { useTelemetry } from "@/components/product-analytics";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { requestJson } from "@/lib/request-json";

import { SavedText } from "./saved-text";
import { settingItemClassName, useFlashStatus, useSavedDraft, type SavedSetting, type SettingProps } from "./settings-kit";

// Texts on AI settings (docs/roadmap/sms-ai-replies.md), where the
// deployment's AI_TEXT_REPLIES_ENABLED is on: the business's Answer texts,
// among the settings every receptionist shares, and each receptionist's
// Answer its texts and SMS instructions, among its own. Both switches have
// their own address, /api/text-reply-settings; the instructions save with the
// receptionist's other settings.

/** A receptionist that isn't archived, and whether it answers its texts while Answer texts is on. */
type TextReplyReceptionist = { receptionistId: string; name: string; isDefault: boolean; answers: boolean };

/** Answer texts as GET /api/text-reply-settings gives it. canadianNumber: the business texts from a Canadian local number of its own, the only kind replies go out from in phase 1. */
type TextReplySettings = { mode: TextReplyMode; canEdit: boolean; canadianNumber: boolean; receptionists: TextReplyReceptionist[] };

/** A save's answer: how many conversations stayed with the team, or null after a failed one's toast. */
type SaveTexts<T> = (change: T) => Promise<{ keptWithTeam: number } | null>;

function textReplySettingsQueryKey(businessId: string) {
  return ["text-reply-settings", businessId] as const;
}

/**
 * The text switches' fields: what's saved, whether it's still loading, and
 * the saves of Answer texts and of one receptionist's texts.
 */
function useTextReplySetting(businessId: string, enabled: boolean) {
  const { t } = useTranslation("agent");
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  const address = `/api/text-reply-settings?businessId=${encodeURIComponent(businessId)}`;
  const query = useQuery({
    queryKey: textReplySettingsQueryKey(businessId),
    queryFn: () => requestJson<TextReplySettings>(address),
    enabled: enabled && Boolean(businessId),
  });
  async function put<T extends { keptWithTeam: number }>(change: object, setting: SavedSetting, update: (current: TextReplySettings, saved: T) => TextReplySettings): Promise<{ keptWithTeam: number } | null> {
    let saved: T;
    try {
      saved = await requestJson<T>(address, { method: "PUT", body: JSON.stringify(change) });
    } catch {
      toast.error(t("agent:actions.saveFailed"));
      return null;
    }
    queryClient.setQueryData<TextReplySettings>(textReplySettingsQueryKey(businessId), (current) => current && update(current, saved));
    telemetry.track("web.agent.settings_saved", { businessId, setting });
    return { keptWithTeam: saved.keptWithTeam };
  }
  const save: SaveTexts<TextReplyMode> = (mode) => put<{ mode: TextReplyMode; keptWithTeam: number }>({ mode }, "text_replies", (current, saved) => ({ ...current, mode: saved.mode }));
  const saveReceptionist: SaveTexts<{ receptionistId: string; answers: boolean }> = (change) => put<{ answers: boolean; keptWithTeam: number }>(change, "receptionist_texts", (current, saved) => ({
    ...current,
    receptionists: current.receptionists.map((receptionist) => receptionist.receptionistId === change.receptionistId ? { ...receptionist, answers: saved.answers } : receptionist),
  }));
  // A failed read leaves nothing to show: the switches say so and offer Retry instead of looking off.
  return { loading: !businessId || query.isLoading, failed: query.isError, retry: () => void query.refetch(), saved: query.data, save, saveReceptionist };
}

/** Where a switch would be when its setting couldn't be read: Retry. */
function RetryLoad({ retry }: { retry: () => void }) {
  const { t } = useTranslation("agent");
  return <Button onClick={retry} size="sm" type="button" variant="outline">{t("agent:actions.retry")}</Button>;
}

/**
 * Whether the receptionist answers the texts people send the business's
 * number. Without a Canadian local number of the business's own it can't go
 * on, and says why; where it's on it can still go off. When the setting
 * couldn't be read (failed), it says so and offers Retry.
 */
export function AnswerTextsItem({ saved, canManage, loading, failed, retry, save }: { saved: TextReplySettings | undefined; canManage: boolean; loading: boolean; failed: boolean; retry: () => void; save: SaveTexts<TextReplyMode> }) {
  const { t } = useTranslation("agent");
  const [on, setOn] = useState(saved?.mode === "always");
  useEffect(() => {
    if (saved) setOn(saved.mode === "always");
  }, [saved]);
  const [status, setStatus] = useFlashStatus<string>();
  const [saving, setSaving] = useState(false);
  const noNumber = saved !== undefined && !saved.canadianNumber;

  async function change(next: boolean): Promise<void> {
    if (!canManage || !saved) return;
    setOn(next);
    setSaving(true);
    setStatus(null);
    const result = await save(next ? "always" : "off");
    if (!result) setOn(!next);
    // The text conversations the team answered in the last 12 hours stay with the team.
    else setStatus(result.keptWithTeam ? t("agent:fields.answerTexts.keptWithTeam", { count: result.keptWithTeam }) : t("agent:actions.saved"));
    setSaving(false);
  }

  return (
    <Item className={settingItemClassName} variant="default">
      <ItemContent>
        <ItemTitle>{t("agent:fields.answerTexts.label")}</ItemTitle>
        <ItemDescription>{t("agent:fields.answerTexts.hint")}</ItemDescription>
        {noNumber ? (
          <ItemDescription>
            {t("agent:fields.answerTexts.noCanadianNumber")}{" "}
            <Link className="font-medium text-foreground underline underline-offset-4" href="/settings/phone-number">{t("agent:fields.answerTexts.phoneNumberLink")}</Link>
          </ItemDescription>
        ) : null}
        {status ? <ItemDescription>{status}</ItemDescription> : null}
        {failed && !saved ? <ItemDescription role="status">{t("agent:actions.loadFailed")}</ItemDescription> : null}
      </ItemContent>
      <ItemActions>
        {loading ? (
          <Skeleton className="h-5 w-8 rounded-full" />
        ) : failed && !saved ? (
          <RetryLoad retry={retry} />
        ) : (
          <Switch
            aria-label={t("agent:fields.answerTexts.label")}
            checked={on}
            disabled={saving || !saved || !canManage || (noNumber && !on)}
            onCheckedChange={(checked) => void change(checked)}
          />
        )}
      </ItemActions>
    </Item>
  );
}

/**
 * Whether one receptionist answers the texts that come to it while Answer
 * texts is on. It can change while Answer texts is off, and says the team
 * answers every text then. When the setting couldn't be read (failed), it
 * says so and offers Retry.
 */
export function ReceptionistTextsItem({ answers, businessOn, canManage, loading, failed, retry, save }: { answers: boolean | undefined; businessOn: boolean; canManage: boolean; loading: boolean; failed: boolean; retry: () => void; save: SaveTexts<boolean> }) {
  const { t } = useTranslation("agent");
  const [on, setOn] = useState(answers !== false);
  useEffect(() => {
    if (answers !== undefined) setOn(answers);
  }, [answers]);
  const [status, setStatus] = useFlashStatus<string>();
  const [saving, setSaving] = useState(false);

  async function change(next: boolean): Promise<void> {
    if (!canManage || answers === undefined) return;
    setOn(next);
    setSaving(true);
    setStatus(null);
    const result = await save(next);
    if (!result) setOn(!next);
    else setStatus(result.keptWithTeam ? t("agent:fields.answerTexts.keptWithTeam", { count: result.keptWithTeam }) : t("agent:actions.saved"));
    setSaving(false);
  }

  return (
    <Item className={settingItemClassName} variant="default">
      <ItemContent>
        <ItemTitle>{t("agent:fields.receptionistTexts.label")}</ItemTitle>
        <ItemDescription>{t("agent:fields.receptionistTexts.hint")}</ItemDescription>
        {answers !== undefined && !businessOn ? <ItemDescription>{t("agent:fields.receptionistTexts.businessOff")}</ItemDescription> : null}
        {status ? <ItemDescription>{status}</ItemDescription> : null}
        {failed && answers === undefined ? <ItemDescription role="status">{t("agent:actions.loadFailed")}</ItemDescription> : null}
      </ItemContent>
      <ItemActions>
        {loading ? (
          <Skeleton className="h-5 w-8 rounded-full" />
        ) : failed && answers === undefined ? (
          <RetryLoad retry={retry} />
        ) : (
          <Switch
            aria-label={t("agent:fields.receptionistTexts.label")}
            checked={on}
            disabled={saving || answers === undefined || !canManage}
            onCheckedChange={(checked) => void change(checked)}
          />
        )}
      </ItemActions>
    </Item>
  );
}

/**
 * What a receptionist follows when it answers texts, on top of what it knows
 * about the business. One without its own follows today's default, which its
 * row shows; emptying the field goes back to it.
 */
export function SmsInstructionsItem({ profile, canManage, loading, save }: SettingProps) {
  const { t } = useTranslation("agent");
  const saved = profile?.smsInstructions ?? "";
  const [draft, setDraft] = useSavedDraft(profile ? saved : undefined);
  const [status, setStatus] = useFlashStatus<string>();
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  async function saveInstructions(): Promise<void> {
    if (!canManage || !profile) return;
    setSaving(true);
    setStatus(null);
    if (await save({ smsInstructions: draft.trim() || null }, "sms_instructions")) {
      setStatus(t("agent:actions.saved"));
      setOpen(false);
    }
    setSaving(false);
  }

  return (
    <Item className={settingItemClassName} variant="default">
      <ItemContent>
        <ItemTitle>{t("agent:fields.smsInstructions.label")}</ItemTitle>
        <ItemDescription>{t("agent:fields.smsInstructions.hint")}</ItemDescription>
        {profile ? <SavedText>{saved || t("agent:fields.smsInstructions.default")}</SavedText> : null}
        {status ? <ItemDescription>{status}</ItemDescription> : null}
      </ItemContent>
      <ItemActions className="w-full justify-end self-center sm:w-auto">
        <Button
          aria-label={t("agent:actions.editField", { field: t("agent:fields.smsInstructions.label") })}
          disabled={loading || !profile || !canManage}
          onClick={() => {
            setDraft(saved);
            setStatus(null);
            setOpen(true);
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          {t("agent:actions.edit")}
        </Button>
      </ItemActions>
      <Dialog onOpenChange={(next) => { if (!next && !saving) setOpen(false); }} open={open}>
        <DialogContent className="flex flex-col gap-4 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("agent:fields.smsInstructions.label")}</DialogTitle>
            <DialogDescription>{t("agent:fields.smsInstructions.emptyHint")}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            disabled={!canManage || saving}
            id="agent-sms-instructions"
            maxLength={RECEPTIONIST_INSTRUCTIONS_MAX_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("agent:fields.smsInstructions.placeholder")}
            rows={6}
            value={draft}
          />
          <DialogFooter>
            <Button disabled={saving} onClick={() => setOpen(false)} type="button" variant="outline">{t("agent:actions.cancel")}</Button>
            <Button disabled={saving || !canManage || draft.trim() === saved.trim()} onClick={() => void saveInstructions()} type="button">
              {saving ? t("agent:actions.saving") : t("agent:actions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Item>
  );
}

/**
 * The page's text settings, or nothing where the deployment doesn't answer
 * texts: Answer texts for the shared part, Answer its texts and the SMS
 * instructions for the receptionist's own (receptionistId, null for the
 * default), and, with one receptionist, a Texts section with them. There
 * Answer its texts would only repeat Answer texts, so it shows only while the
 * receptionist's texts are off, as the API or a second receptionist left
 * them, and stays once switched back on. The keys start Answer texts afresh
 * for another business and the rest for another receptionist, as the page's
 * other settings do.
 */
export function useTextSettings({ enabled, businessId, settingsOf, receptionistId, canManage, own }: { enabled: boolean; businessId: string; settingsOf: string; receptionistId: string | null; canManage: boolean; own: SettingProps }): { answer: ReactNode; receptionist: ReactNode; instructions: ReactNode; section: ReactNode } {
  const { t } = useTranslation("agent");
  const setting = useTextReplySetting(businessId, enabled);
  const listed = setting.saved?.receptionists.find((receptionist) => receptionistId ? receptionist.receptionistId === receptionistId : receptionist.isDefault);
  const [offWhenShown, setOffWhenShown] = useState<string | null>(null);
  useEffect(() => {
    if (listed && !listed.answers) setOffWhenShown(settingsOf);
  }, [listed, settingsOf]);
  if (!enabled) return { answer: null, receptionist: null, instructions: null, section: null };
  const editable = canManage && setting.saved?.canEdit !== false;
  const answer = <AnswerTextsItem key={`answer-texts:${businessId}`} canManage={editable} failed={setting.failed} loading={setting.loading} retry={setting.retry} save={setting.save} saved={setting.saved} />;
  const target = listed?.receptionistId ?? receptionistId;
  const receptionist = (
    <ReceptionistTextsItem
      key={`receptionist-texts:${settingsOf}`}
      answers={setting.saved ? listed?.answers ?? true : undefined}
      businessOn={setting.saved?.mode === "always"}
      canManage={editable && target !== null}
      failed={setting.failed}
      loading={setting.loading}
      retry={setting.retry}
      save={(answers) => setting.saveReceptionist({ receptionistId: target!, answers })}
    />
  );
  const instructions = <SmsInstructionsItem key={`sms-instructions:${settingsOf}`} {...own} />;
  const section = (
    <section className="flex flex-col gap-3">
      <h2 className="font-heading text-sm leading-snug font-medium">{t("agent:texts.title")}</h2>
      <Surface className="flex flex-col">
        {answer}
        {offWhenShown === settingsOf ? receptionist : null}
        {instructions}
      </Surface>
    </section>
  );
  return { answer, receptionist, instructions, section };
}
