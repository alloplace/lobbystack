-- lobbystack:concurrent-index conversations_business_waiting_idx
-- The website chats waiting for a person, which Home lists for one business
-- and the All businesses page counts for each of an account's. Without it the
-- count walks every open conversation of each business. Small: only chats
-- handed to the team and still open are in it. Built concurrently:
-- conversations is one of the largest tables.
CREATE INDEX CONCURRENTLY IF NOT EXISTS conversations_business_waiting_idx
ON public.conversations (business_id)
WHERE automation_state = 'human_handoff' AND status = 'open' AND archived_at IS NULL;
