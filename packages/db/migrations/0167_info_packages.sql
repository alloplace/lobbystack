-- Info packages: files and links a receptionist emails to a caller or website
-- visitor who asks for them (docs/features/info-packages.md).
--
-- A package holds its name, one line on when the receptionist offers it, its
-- files and links, and the email's subject and text. The sending settings say
-- whose name the email goes out under, where replies go, and the mailing
-- address anti-spam law asks every message to carry. Sending itself, with its
-- deliveries and suppression lists, comes in 0168.
--
-- All four tables are new, and nothing reads them while PACKAGES_ENABLED is
-- off, so the release still serving while the deploy finishes ignores them.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.info_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL CHECK (char_length(btrim(name)) > 0),
  -- One line on when the receptionist offers the package, read into its instructions.
  offer_when varchar(300) NOT NULL DEFAULT '',
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  -- all: every receptionist offers it. selected: those in info_package_receptionists.
  audience varchar(16) NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'selected')),
  -- The business's own words, as plain text with {{first_name}}, {{business_name}} and {{package_name}}.
  email_subject varchar(150) NOT NULL DEFAULT '',
  email_body varchar(4000) NOT NULL DEFAULT '',
  -- Days the emailed link works.
  link_days integer NOT NULL DEFAULT 30 CHECK (link_days BETWEEN 1 AND 90),
  -- Attach the files as well as linking them, when they total 10 MB or less.
  attach_files boolean NOT NULL DEFAULT false,
  -- Goes up with every saved edit, so two people editing can't overwrite each other unseen.
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT info_packages_active_has_subject CHECK (status <> 'active' OR char_length(btrim(email_subject)) > 0),
  CONSTRAINT info_packages_archived_has_date CHECK ((status = 'archived') = (archived_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS info_packages_business_id_unique ON public.info_packages (business_id, id);
-- Names don't repeat within a business, whatever the capitals; an archived package frees its name.
CREATE UNIQUE INDEX IF NOT EXISTS info_packages_business_name_unique ON public.info_packages (business_id, lower(name)) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS info_packages_business_created_idx ON public.info_packages (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.info_package_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  package_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  -- A file uploaded with the purpose 'package' (info_package_items_file_check), or a link.
  storage_object_id uuid REFERENCES public.storage_objects(id) ON DELETE CASCADE,
  url varchar(2000),
  display_name varchar(120) NOT NULL CHECK (char_length(btrim(display_name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT info_package_items_file_or_link CHECK (num_nonnulls(storage_object_id, url) = 1),
  CONSTRAINT info_package_items_link_https CHECK (url IS NULL OR url ~ '^https://[^[:space:]]+$'),
  CONSTRAINT info_package_items_package_fk FOREIGN KEY (business_id, package_id)
    REFERENCES public.info_packages (business_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS info_package_items_package_idx ON public.info_package_items (business_id, package_id, position);
CREATE INDEX IF NOT EXISTS info_package_items_object_idx ON public.info_package_items (storage_object_id) WHERE storage_object_id IS NOT NULL;

-- A package's file must be a 'package' upload of the same business, so a
-- package can never hand out another business's file or a call recording.
CREATE OR REPLACE FUNCTION app.check_info_package_item_file()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.storage_object_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.storage_objects object
    WHERE object.id = NEW.storage_object_id AND object.business_id = NEW.business_id AND object.purpose = 'package'
  ) THEN
    RAISE EXCEPTION 'An info package file must be a package upload of the same business.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION app.check_info_package_item_file() FROM PUBLIC;

DROP TRIGGER IF EXISTS info_package_items_file_check ON public.info_package_items;
CREATE TRIGGER info_package_items_file_check
  BEFORE INSERT OR UPDATE OF storage_object_id, business_id ON public.info_package_items
  FOR EACH ROW EXECUTE FUNCTION app.check_info_package_item_file();

CREATE TABLE IF NOT EXISTS public.info_package_receptionists (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  package_id uuid NOT NULL,
  receptionist_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (package_id, receptionist_id),
  CONSTRAINT info_package_receptionists_package_fk FOREIGN KEY (business_id, package_id)
    REFERENCES public.info_packages (business_id, id) ON DELETE CASCADE,
  CONSTRAINT info_package_receptionists_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS info_package_receptionists_receptionist_idx ON public.info_package_receptionists (business_id, receptionist_id);

CREATE TABLE IF NOT EXISTS public.info_package_settings (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- The name emails come from: "<sender_name> via <brand>".
  sender_name varchar(80) NOT NULL DEFAULT '',
  -- Where the recipient's replies go: the business's own inbox.
  reply_to varchar(320) NOT NULL DEFAULT '',
  -- Anti-spam law asks every message to carry the sender's mailing address.
  mailing_address varchar(300) NOT NULL DEFAULT '',
  -- A phone, email or website the recipient can reach the business at.
  contact_line varchar(200) NOT NULL DEFAULT '',
  privacy_url varchar(2000) CHECK (privacy_url IS NULL OR privacy_url ~ '^https://[^[:space:]]+$'),
  -- Set when the business's packages bounce or draw complaints; nothing sends until a person clears it.
  paused_at timestamptz,
  paused_reason varchar(200),
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT info_package_settings_pause_has_reason CHECK (paused_at IS NULL OR paused_reason IS NOT NULL)
);

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['info_packages', 'info_package_items', 'info_package_receptionists', 'info_package_settings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', name || '_tenant_isolation', name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I
         USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))
         WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))',
      name || '_tenant_isolation', name);
    -- The dashboard manages packages as the app; the worker reads them into the snapshot and to send.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO lobbystack_app, lobbystack_worker', name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_readonly', name);
  END LOOP;
END
$$;

COMMENT ON TABLE public.info_packages IS 'Packages of files and links a receptionist emails to a caller or visitor who asks for them.';
COMMENT ON COLUMN public.info_packages.offer_when IS 'One line on when the receptionist offers the package; read into its instructions.';
COMMENT ON COLUMN public.info_packages.audience IS 'all: every receptionist offers it. selected: only those in info_package_receptionists.';
COMMENT ON COLUMN public.info_packages.revision IS 'Goes up with every saved edit; an edit names the revision it changes.';
COMMENT ON TABLE public.info_package_items IS 'A file or a link in a package, in order. A file is a package upload of the same business.';
COMMENT ON TABLE public.info_package_receptionists IS 'The receptionists that offer a package whose audience is selected.';
COMMENT ON TABLE public.info_package_settings IS 'A business''s sending settings for packages: sender name, reply-to, mailing address, and a pause.';
