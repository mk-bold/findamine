-- Performance fixes for tables added in 097, 098, 101 and 102, from the
-- Supabase advisor (auth_rls_initplan, duplicate_index). Same rule as 080:
-- wrap auth.uid() in a sub-select so Postgres evaluates it once per query,
-- not once per row. Who can read what does not change.
-- Safe to run more than once.

ALTER POLICY "team_message_reactions_select" ON public.team_message_reactions
  USING (
    EXISTS (
      SELECT 1
      FROM public.team_messages tm
      JOIN public.team_members mem ON mem.team_id = tm.team_id
      JOIN public.users u ON u.id = mem.user_id
      WHERE tm.id = team_message_reactions.message_id
        AND u.auth_id = (SELECT auth.uid())
        AND mem.status = 'active'
    )
  );

ALTER POLICY "team_play_pacts_select" ON public.team_play_pacts
  USING (
    EXISTS (
      SELECT 1
      FROM public.team_members mem
      JOIN public.users u ON u.id = mem.user_id
      WHERE mem.team_id = team_play_pacts.team_id
        AND u.auth_id = (SELECT auth.uid())
        AND mem.status = 'active'
    )
  );

ALTER POLICY "social_interaction_events_staff_select" ON public.social_interaction_events
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.auth_id = (SELECT auth.uid())
        AND u.role IN ('admin', 'researcher')
        AND u.deleted_at IS NULL
    )
  );

ALTER POLICY "team_shoutouts_select" ON public.team_shoutouts
  USING (
    NOT private.is_blocked_between(team_shoutouts.from_user_id, private.user_id())
    AND NOT private.is_blocked_between(team_shoutouts.to_user_id, private.user_id())
    AND EXISTS (
      SELECT 1
      FROM public.team_members mem
      JOIN public.users u ON u.id = mem.user_id
      WHERE mem.team_id = team_shoutouts.team_id
        AND u.auth_id = (SELECT auth.uid())
        AND mem.status = 'active'
    )
  );

ALTER POLICY "Users can view own passkeys" ON public.user_passkeys
  USING ((SELECT auth.uid()) = auth_user_id);

ALTER POLICY "Users can delete own passkeys" ON public.user_passkeys
  USING ((SELECT auth.uid()) = auth_user_id);

ALTER POLICY "Users can view own subscription" ON public.user_subscriptions
  USING (
    user_id IN (SELECT id FROM public.users WHERE auth_id = (SELECT auth.uid()))
  );

ALTER POLICY "Users can view own event passes" ON public.hunt_event_passes
  USING (
    user_id IN (SELECT id FROM public.users WHERE auth_id = (SELECT auth.uid()))
  );

-- 097 added idx_team_messages_team_created, identical to this older index.
DROP INDEX IF EXISTS public.idx_tm_team_created;
