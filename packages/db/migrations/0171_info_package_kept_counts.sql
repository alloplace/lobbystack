-- Info packages, what deleting a call, a chat or a contact leaves
-- (docs/features/info-packages.md#limits), and the address lookups.
--
-- Deleting a call, a chat or a contact deleted its package emails, and so
-- every count the limits make: a business could send its plan's month again,
-- or the same address more than the day allows, by deleting what it sent
-- from. A package email whose call, chat or contact is deleted now keeps its
-- row with no address, first name or words of the person, which still counts
-- toward the limits until the privacy sweep deletes it at its keeping date.
-- Nothing shows it any more: the Sent log, the API and its link leave it
-- out. An email still waiting to go, or a request waiting for the team, is
-- not sent. Resend's events still reach it by its email ID, so a bounce or a
-- complaint still stops the address and counts toward a pause.
--
-- The functions that count an address's emails and look it up on the
-- deployment's list compared a char(64) column with a text argument, which
-- made PostgreSQL cast the column and skip its index. They compare as
-- char(64) now.
--
-- The release still serving while the deploy finishes deletes nothing
-- differently by hand: the foreign keys do the work, so it gets the new
-- behaviour as soon as this runs, and it never reads erased_at.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.info_package_deliveries ADD COLUMN IF NOT EXISTS erased_at timestamptz;

-- An erased email has no address; everything else still has one unless it is a request.
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_recipient_unless_requested;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_recipient_unless_requested
  CHECK (status = 'requested' OR erased_at IS NOT NULL OR (recipient_email IS NOT NULL AND recipient_hash IS NOT NULL));

-- Clears what the person said or gave when the call, chat or contact goes,
-- and stops an email that hadn't gone yet.
CREATE OR REPLACE FUNCTION app.erase_info_package_delivery()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF (OLD.contact_id IS NOT NULL AND NEW.contact_id IS NULL)
    OR (OLD.call_id IS NOT NULL AND NEW.call_id IS NULL)
    OR (OLD.conversation_id IS NOT NULL AND NEW.conversation_id IS NULL) THEN
    NEW.recipient_email := NULL;
    NEW.first_name := NULL;
    NEW.request_evidence := '';
    NEW.erased_at := coalesce(OLD.erased_at, now());
    IF NEW.status IN ('requested', 'queued') THEN
      NEW.status := 'failed';
      NEW.status_reason := 'erased';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS info_package_deliveries_erase ON public.info_package_deliveries;
CREATE TRIGGER info_package_deliveries_erase
  BEFORE UPDATE OF contact_id, call_id, conversation_id ON public.info_package_deliveries
  FOR EACH ROW EXECUTE FUNCTION app.erase_info_package_delivery();

ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_contact_id_fkey;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_contact_id_fkey
  FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON DELETE SET NULL;
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_call_id_fkey;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_call_id_fkey
  FOREIGN KEY (call_id) REFERENCES public.calls(id) ON DELETE SET NULL;
ALTER TABLE public.info_package_deliveries DROP CONSTRAINT IF EXISTS info_package_deliveries_conversation_id_fkey;
ALTER TABLE public.info_package_deliveries ADD CONSTRAINT info_package_deliveries_conversation_id_fkey
  FOREIGN KEY (conversation_id) REFERENCES public.conversations(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION app.info_package_send_counts(p_recipient_hash text)
RETURNS TABLE (recipient_day integer, deployment_hour integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE recipient_hash = p_recipient_hash::char(64) AND request <> 'test' AND created_at > now() - interval '1 day' AND status NOT IN ('requested', 'suppressed', 'failed')),
    (SELECT count(*)::integer FROM public.info_package_deliveries
      WHERE created_at > now() - interval '1 hour' AND status NOT IN ('requested', 'suppressed', 'failed'))
$$;

CREATE OR REPLACE FUNCTION app.info_package_global_suppressed(p_address_hash text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM public.email_suppressions_global WHERE address_hash = p_address_hash::char(64))
$$;

REVOKE ALL ON FUNCTION app.info_package_send_counts(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.info_package_global_suppressed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.info_package_send_counts(text) TO lobbystack_app, lobbystack_worker;
GRANT EXECUTE ON FUNCTION app.info_package_global_suppressed(text) TO lobbystack_app, lobbystack_worker;

COMMENT ON COLUMN public.info_package_deliveries.erased_at IS 'When the email''s call, chat or contact was deleted: its address, first name and words are gone, and the row only counts toward the limits.';
