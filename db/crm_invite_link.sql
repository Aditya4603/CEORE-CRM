-- Safety: a staff invite needs the secret link AND the invited email address.
--
-- Sign-up does not check that an email address is really yours. accept_crm_invite
-- already asks for the invite's token, but the policy crm_invites_invitee_read let
-- anyone signed in with the invited address read that token, so knowing the address
-- was enough to join the company. Now only the company's admins can read the token
-- (policy crm_invites_admin); they send it to the person as a link.
--
-- The invited person still sees that an invite exists (my_pending_invites, which
-- does not return the token). Tokens that were readable before are replaced once.
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_invites'
                and policyname = 'crm_invites_invitee_read') then
    drop policy crm_invites_invitee_read on public.crm_invites;
    update public.crm_invites set token = default where status = 'pending';
  end if;
end $$;
