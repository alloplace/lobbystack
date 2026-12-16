-- Opening hours for each receptionist (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours).
--
-- A receptionist with rows here keeps its own weekly hours, such as a store
-- open on Saturdays that the business's office isn't, in the same shape as
-- business_hours: windows in local minutes from midnight, several a day
-- around a lunch break. Its chats, calls, page and bookings from its calls
-- follow them. A receptionist without rows keeps the business's hours, as
-- before. The default receptionist always keeps the business's: the domain
-- refuses it hours of its own, and any rows it had from before it became the
-- default stay unused while it is.
--
-- The rows go with their receptionist, which is archived, never deleted, so
-- only deleting the business removes them. The foreign key on (business_id,
-- receptionist_id) pins the receptionist to the rows' own business. Closures
-- stay the business's and apply to every receptionist.
--
-- The table is new and nothing reads it until hours are saved, so the release
-- still serving while the deploy finishes ignores it.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.receptionist_hours (
  receptionist_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- 0 is Sunday, as in business_hours.
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  open_minutes smallint NOT NULL CHECK (open_minutes BETWEEN 0 AND 1439),
  close_minutes smallint NOT NULL CHECK (close_minutes BETWEEN 1 AND 1440),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Windows on a day can't share an opening time; the domain checks that they don't overlap.
  PRIMARY KEY (receptionist_id, day_of_week, open_minutes),
  CONSTRAINT receptionist_hours_receptionist_fk FOREIGN KEY (business_id, receptionist_id)
    REFERENCES public.receptionist_profiles (business_id, id) ON DELETE CASCADE,
  CONSTRAINT receptionist_hours_window CHECK (close_minutes > open_minutes)
);
CREATE INDEX IF NOT EXISTS receptionist_hours_business_idx ON public.receptionist_hours (business_id, receptionist_id);

ALTER TABLE public.receptionist_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receptionist_hours FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receptionist_hours_tenant_isolation ON public.receptionist_hours;
CREATE POLICY receptionist_hours_tenant_isolation ON public.receptionist_hours
  USING (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)))
  WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN ('system', 'worker', 'dispatcher') OR app.has_business_membership(business_id)));
-- The dashboard saves hours as the app; the v1 API, the snapshot, bookings and the public pages read and write them as the worker.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receptionist_hours TO lobbystack_app, lobbystack_worker;
GRANT SELECT ON public.receptionist_hours TO lobbystack_readonly;

COMMENT ON TABLE public.receptionist_hours IS 'A receptionist''s own weekly opening hours, which its chats, calls, page and bookings from its calls follow. None: the business''s hours. Never used for the default receptionist.';
COMMENT ON COLUMN public.receptionist_hours.day_of_week IS '0 is Sunday, 6 Saturday, as in business_hours.';
COMMENT ON COLUMN public.receptionist_hours.open_minutes IS 'Opening time in local minutes from midnight, in the business''s time zone.';
COMMENT ON COLUMN public.receptionist_hours.close_minutes IS 'Closing time in local minutes from midnight; 1440 is midnight at the end of the day.';
