-- Guro cloud database.
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Running it again is safe.
--
-- What lives here: only what students need to see and what they send back.
-- Each teacher's full class records stay on the teacher's own computer.
--   teachers      accounts and subscriptions (30-day trial, then paid; or free)
--   classes       a teacher's classes, each with a join code
--   roster        students of a class; a student account links to its row by joining with the code + student number
--   grades        grade snapshots the teacher chose to publish (one per student per term)
--   posts         announcements, with attached materials
--   assignments   work to submit
--   submissions   files students hand in, and the score the teacher gives
--   messages      private chat (teacher ↔ one student) and the class group chat
-- Privacy is enforced here (row level security), not only in the apps.

-- Extensions live in their own schema, not in public where the API would show them. E-Pandu doesn't use pgcrypto
-- itself; an older version installed it in public, so it's moved if it's there.
create schema if not exists extensions;
do $$ begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pgcrypto' and n.nspname = 'public') then
    alter extension pgcrypto set schema extensions;
  end if;
exception when others then raise notice 'pgcrypto stays where it is: %', sqlerrm;
end $$;

-- Helper functions the privacy rules use live in a schema the API doesn't expose, so nobody can call them
-- directly over the internet. Signed-in users still need to use them, because the rules run as the user.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ---------- administrators (the app owner) ----------
create table if not exists public.admins (email text primary key);
insert into public.admins (email) values ('areedzgonzales@gmail.com') on conflict do nothing;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------- teachers and subscriptions ----------
create table if not exists public.teachers (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  name text not null default '',
  school text not null default '',
  plan text not null default 'free' check (plan in ('trial', 'paid', 'free')),
  trial_started_at timestamptz,
  trial_ends timestamptz,
  paid_until timestamptz,
  complimentary boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now(),
  last_seen timestamptz
);

-- One-time upgrade from Pandu 1.0.7 and earlier. It runs only on the first run of this schema after that version.
-- Before E-Pandu, plan 'free' meant the administrator gave the account free access, and every new account got an
-- automatic 30-day trial. Keep both: free accounts become complimentary, and trials already running end on their
-- original date. Without this, those teachers' students would lose access as soon as the schema is applied.
do $$
declare legacy boolean;
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'teachers' and column_name = 'complimentary') then return; end if;
  legacy := not exists (select 1 from information_schema.columns
                        where table_schema = 'public' and table_name = 'teachers' and column_name = 'trial_started_at');
  alter table public.teachers add column complimentary boolean not null default false;
  if legacy then
    update public.teachers set complimentary = true where plan = 'free';
    alter table public.teachers add column trial_started_at timestamptz;
    update public.teachers set trial_started_at = created_at where plan = 'trial' and trial_ends > now();
  end if;
end $$;

alter table public.teachers add column if not exists polar_customer_id text;
alter table public.teachers add column if not exists polar_paid_until timestamptz;
alter table public.teachers add column if not exists polar_state_at timestamptz;
alter table public.teachers add column if not exists trial_started_at timestamptz;
alter table public.teachers add column if not exists polar_trial_cancels boolean not null default false;
-- When a teacher subscribes during the free trial, Polar holds the first charge until the trial ends.
-- That Polar trial is kept here, apart from the E-Pandu trial in trial_started_at and trial_ends.
alter table public.teachers add column if not exists polar_trial_ends timestamptz;
alter table public.teachers add column if not exists trial_reminder_sent_at timestamptz;
alter table public.teachers alter column plan set default 'free';
alter table public.teachers alter column trial_ends drop default;
alter table public.teachers alter column trial_ends drop not null;
-- Dates created by earlier versions were automatic. Leave paid entitlements intact.
update public.teachers set plan = case when plan = 'trial' then 'free' else plan end, trial_ends = null
where trial_started_at is null and (plan = 'trial' or trial_ends is not null);

create or replace function private.teacher_active(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.teachers x where x.id = t
      and (x.complimentary or (x.plan <> 'free' and x.trial_started_at is not null and x.trial_ends > now())
        or greatest(x.paid_until, x.polar_paid_until, x.polar_trial_ends) > now())
  );
$$;

-- Signing in creates a Basic account or updates the teacher's name and school.
create or replace function public.ensure_teacher(p_name text, p_school text) returns public.teachers
language plpgsql security definer set search_path = public as $$
declare r public.teachers;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  -- Every new teacher gets the 30-day free trial at sign-up, without a card. After it, Basic stays free.
  insert into public.teachers (id, email, name, school, plan, trial_started_at, trial_ends)
  values (auth.uid(), coalesce(auth.jwt() ->> 'email', ''), coalesce(p_name, ''), coalesce(p_school, ''),
          'trial', now(), now() + interval '30 days')
  on conflict (id) do update
    set name = case when coalesce(excluded.name, '') <> '' then excluded.name else teachers.name end,
        school = case when coalesce(excluded.school, '') <> '' then excluded.school else teachers.school end,
        last_seen = now()
  returning * into r;
  return r;
end $$;

create or replace function public.apply_polar_teacher_state(
  p_teacher uuid, p_customer text, p_observed timestamptz, p_paid_until timestamptz,
  p_trial_start timestamptz, p_trial_end timestamptz, p_trial_cancels boolean
) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.teachers set
    polar_customer_id = case when p_paid_until is not null or p_trial_end is not null then p_customer else polar_customer_id end,
    polar_state_at = p_observed,
    polar_paid_until = p_paid_until,
    -- Polar never shortens or replaces the E-Pandu trial: an abandoned checkout or a cancelled subscription
    -- leaves the free days the teacher already has.
    polar_trial_ends = p_trial_end,
    polar_trial_cancels = coalesce(p_trial_cancels, false)
  where id = p_teacher and (polar_state_at is null or polar_state_at < p_observed);
end $$;
revoke execute on function public.apply_polar_teacher_state(uuid, text, timestamptz, timestamptz, timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.apply_polar_teacher_state(uuid, text, timestamptz, timestamptz, timestamptz, timestamptz, boolean) to service_role;

-- ---------- classes and rosters ----------
create table if not exists public.classes (
  id uuid primary key,
  teacher_id uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  code text not null default '',
  title text not null default '',
  section text not null default '',
  schedule text not null default '',
  room text not null default '',
  color text not null default '#24574b',
  term_label text not null default '',
  teacher_name text not null default '',
  join_code text not null unique,
  chat_locked boolean not null default false,
  archived boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Older copies of this table get the newer columns.
alter table public.classes add column if not exists teacher_name text not null default '';
-- The teacher's photo, shown to students on class cards, announcements and chat (a small JPEG data URL).
alter table public.classes add column if not exists teacher_avatar text not null default '' check (length(teacher_avatar) <= 300000);

create table if not exists public.roster (
  id uuid primary key,
  class_id uuid not null references public.classes (id) on delete cascade,
  student_no text not null,
  name text not null default '',
  student_user uuid references auth.users (id) on delete set null,
  joined_at timestamptz,
  removed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (class_id, student_no)
);
create index if not exists roster_user_idx on public.roster (student_user);

create or replace function private.owns_class(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.classes x where x.id = c and x.teacher_id = auth.uid());
$$;

-- A student who joins waits until the teacher approves them; until then they see nothing from the class.
alter table public.roster add column if not exists approved boolean not null default false;
alter table public.roster add column if not exists student_email text not null default '';

create or replace function private.in_class(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.roster r join public.classes k on k.id = r.class_id
    where r.class_id = c and r.student_user = auth.uid() and r.approved and not r.removed and not k.archived
      and private.teacher_active(k.teacher_id));
$$;

create or replace function private.my_roster(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.roster x join public.classes k on k.id = x.class_id
    where x.id = r and x.student_user = auth.uid() and x.approved and not x.removed and not k.archived
      and private.teacher_active(k.teacher_id));
$$;

create or replace function private.roster_class(r uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select class_id from public.roster where id = r;
$$;

-- A student joins with the class code and their student number. The teacher's roster must have that number.
create or replace function public.join_class(p_code text, p_student_no text) returns json
language plpgsql security definer set search_path = public as $$
declare c public.classes; r public.roster;
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  select * into c from public.classes where upper(replace(join_code, '-', '')) = upper(replace(trim(p_code), '-', '')) and not archived;
  if not found then raise exception 'That class code was not found. Check it with your teacher.'; end if;
  if not private.teacher_active(c.teacher_id) then raise exception 'This class is paused right now. Ask your teacher when it reopens.'; end if;
  select * into r from public.roster where class_id = c.id and upper(trim(student_no)) = upper(trim(p_student_no)) and not removed;
  if not found then raise exception 'Your student number is not on this class list yet. Ask your teacher to add you.'; end if;
  if r.student_user is not null and r.student_user <> auth.uid() then
    raise exception 'Another account already joined with this student number. Ask your teacher to reset it.';
  end if;
  update public.roster set student_user = auth.uid(), student_email = coalesce(auth.jwt() ->> 'email', ''), joined_at = coalesce(joined_at, now()), updated_at = now() where id = r.id;
  return json_build_object('class_id', c.id, 'code', c.code, 'title', c.title, 'section', c.section, 'name', r.name, 'approved', coalesce(r.approved and r.student_user = auth.uid(), false));
end $$;

-- Classes a student asked to join that the teacher hasn't approved yet (only names, nothing else).
create or replace function public.my_pending() returns table (class_id uuid, code text, title text, section text, teacher_name text, student_no text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.title, c.section, c.teacher_name, r.student_no, r.joined_at
  from public.roster r join public.classes c on c.id = r.class_id
  where r.student_user = auth.uid() and not r.approved and not r.removed and not c.archived
    and private.teacher_active(c.teacher_id)
  order by r.joined_at;
$$;

-- Classes the student is in (or waiting for) whose teacher's E-Pandu access isn't active right now.
-- The student site shows them as paused instead of letting them disappear. No class content is returned.
create or replace function public.my_paused_classes() returns table (class_id uuid, code text, title text, section text, teacher_name text, student_no text, approved boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.title, c.section, c.teacher_name, r.student_no, r.approved
  from public.roster r join public.classes c on c.id = r.class_id
  where r.student_user = auth.uid() and not r.removed and not c.archived
    and not private.teacher_active(c.teacher_id)
  order by c.code;
$$;

-- ---------- published grades ----------
create table if not exists public.grades (
  roster_id uuid not null references public.roster (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  term text not null,
  data jsonb not null default '{}'::jsonb,
  published_at timestamptz not null default now(),
  primary key (roster_id, term)
);

-- ---------- announcements and materials ----------
create table if not exists public.posts (
  id uuid primary key,
  class_id uuid not null references public.classes (id) on delete cascade,
  title text not null default '',
  body text not null default '',
  files jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- ---------- assignments and submissions ----------
create table if not exists public.assignments (
  id uuid primary key,
  class_id uuid not null references public.classes (id) on delete cascade,
  title text not null default '',
  instructions text not null default '',
  due_at timestamptz,
  max_score numeric not null default 100,
  created_at timestamptz not null default now(),
  deleted boolean not null default false
);

-- Files the teacher attaches to an assignment, and the grading period it belongs to.
alter table public.assignments add column if not exists files jsonb not null default '[]'::jsonb;
alter table public.assignments add column if not exists term text not null default '';

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  roster_id uuid not null references public.roster (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  files jsonb not null default '[]'::jsonb,
  note text not null default '',
  submitted_at timestamptz not null default now(),
  score numeric,
  feedback text not null default '',
  scored_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (assignment_id, roster_id)
);

-- Students can't give themselves a score; teachers can't change what a student handed in.
create or replace function public.guard_submission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if private.owns_class(new.class_id) then
    if tg_op = 'UPDATE' then
      new.files := old.files; new.note := old.note; new.submitted_at := old.submitted_at;
    end if;
    new.scored_at := case when new.score is distinct from (case when tg_op = 'UPDATE' then old.score end) then now() else new.scored_at end;
  else
    new.class_id := private.roster_class(new.roster_id);
    if tg_op = 'UPDATE' then
      new.score := old.score; new.feedback := old.feedback; new.scored_at := old.scored_at;
      new.submitted_at := now();
    else
      new.score := null; new.feedback := ''; new.scored_at := null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists guard_submission on public.submissions;
create trigger guard_submission before insert or update on public.submissions for each row execute function public.guard_submission();

-- ---------- messages ----------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  roster_id uuid references public.roster (id) on delete cascade, -- null = the class group chat
  sender uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sender_name text not null default '',
  from_teacher boolean not null default false,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists messages_class_idx on public.messages (class_id, created_at);

-- Replies, edits, deletes and forwards.
alter table public.messages add column if not exists reply_to uuid;
alter table public.messages add column if not exists reply_name text not null default '';
alter table public.messages add column if not exists reply_body text not null default '';
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists deleted boolean not null default false;
alter table public.messages add column if not exists forwarded boolean not null default false;
alter table public.messages add column if not exists updated_at timestamptz not null default now();
create index if not exists messages_updated_idx on public.messages (class_id, updated_at);

create or replace function public.guard_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare locked boolean;
begin
  new.sender := auth.uid();
  new.from_teacher := private.owns_class(new.class_id);
  if not new.from_teacher then
    select chat_locked into locked from public.classes where id = new.class_id;
    if new.roster_id is null and locked then raise exception 'Only the teacher can post in this class chat.'; end if;
    select name into new.sender_name from public.roster where class_id = new.class_id and student_user = auth.uid() and not removed limit 1;
  end if;
  -- A reply quotes the message it answers, taken from the database so it can't be made up.
  new.reply_name := ''; new.reply_body := '';
  if new.reply_to is not null then
    select case when m.from_teacher then coalesce(nullif(c.teacher_name, ''), m.sender_name) else m.sender_name end,
           case when m.deleted then 'Message deleted' when m.body like 'e1.%' then m.body else left(m.body, 200) end
      into new.reply_name, new.reply_body
      from public.messages m join public.classes c on c.id = m.class_id
      where m.id = new.reply_to and m.class_id = new.class_id
        and ((m.roster_id is null and new.roster_id is null) or m.roster_id = new.roster_id);
    if not found then new.reply_to := null; new.reply_name := ''; new.reply_body := ''; end if;
  end if;
  new.edited_at := null; new.deleted := false;
  new.created_at := now(); new.updated_at := now();
  return new;
end $$;

-- Editing and deleting: the sender can edit or delete their own message; the teacher can also delete
-- any message in their class. Nothing else about a message can change.
create or replace function public.guard_message_edit() returns trigger
language plpgsql security definer set search_path = public as $$
declare mine boolean := old.sender = auth.uid();
begin
  if not mine and not private.owns_class(old.class_id) then raise exception 'You can only change your own messages.'; end if;
  if old.deleted then raise exception 'This message was deleted.'; end if;
  new.id := old.id; new.class_id := old.class_id; new.roster_id := old.roster_id; new.sender := old.sender;
  new.sender_name := old.sender_name; new.from_teacher := old.from_teacher; new.created_at := old.created_at;
  new.reply_to := old.reply_to; new.reply_name := old.reply_name; new.reply_body := old.reply_body; new.forwarded := old.forwarded;
  if new.deleted then
    new.body := 'Message deleted'; new.edited_at := old.edited_at;
  elsif new.body is distinct from old.body then
    if not mine then raise exception 'You can only edit your own messages.'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists guard_message_edit on public.messages;
create trigger guard_message_edit before update on public.messages for each row execute function public.guard_message_edit();
drop trigger if exists guard_message on public.messages;
create trigger guard_message before insert on public.messages for each row execute function public.guard_message();

-- ---------- row level security ----------
alter table public.admins enable row level security;
alter table public.teachers enable row level security;
alter table public.classes enable row level security;
alter table public.roster enable row level security;
alter table public.grades enable row level security;
alter table public.posts enable row level security;
alter table public.assignments enable row level security;
alter table public.submissions enable row level security;
alter table public.messages enable row level security;

drop policy if exists "teacher reads self" on public.teachers;
create policy "teacher reads self" on public.teachers for select using (id = (select auth.uid()) or private.is_admin());

drop policy if exists "teacher manages classes" on public.classes;
create policy "teacher manages classes" on public.classes for all
  using (teacher_id = (select auth.uid())) with check (teacher_id = (select auth.uid()) and private.teacher_active((select auth.uid())));
drop policy if exists "students see their classes" on public.classes;
create policy "students see their classes" on public.classes for select using (private.in_class(id));

drop policy if exists "teacher manages roster" on public.roster;
create policy "teacher manages roster" on public.roster for all
  using (private.owns_class(class_id)) with check (private.owns_class(class_id) and private.teacher_active((select auth.uid())));
drop policy if exists "student sees own roster row" on public.roster;
create policy "student sees own roster row" on public.roster for select using (student_user = (select auth.uid()));

drop policy if exists "teacher manages grades" on public.grades;
create policy "teacher manages grades" on public.grades for all
  using (private.owns_class(class_id)) with check (private.owns_class(class_id) and private.teacher_active((select auth.uid())));
drop policy if exists "student sees own grades" on public.grades;
create policy "student sees own grades" on public.grades for select using (private.my_roster(roster_id));

drop policy if exists "teacher manages posts" on public.posts;
create policy "teacher manages posts" on public.posts for all
  using (private.owns_class(class_id)) with check (private.owns_class(class_id) and private.teacher_active((select auth.uid())));
drop policy if exists "students read posts" on public.posts;
create policy "students read posts" on public.posts for select using (private.in_class(class_id) and not deleted);

drop policy if exists "teacher manages assignments" on public.assignments;
create policy "teacher manages assignments" on public.assignments for all
  using (private.owns_class(class_id)) with check (private.owns_class(class_id) and private.teacher_active((select auth.uid())));
drop policy if exists "students read assignments" on public.assignments;
create policy "students read assignments" on public.assignments for select using (private.in_class(class_id) and not deleted);

drop policy if exists "teacher reads and scores submissions" on public.submissions;
create policy "teacher reads and scores submissions" on public.submissions for select using (private.owns_class(class_id));
drop policy if exists "teacher scores submissions" on public.submissions;
create policy "teacher scores submissions" on public.submissions for update
  using (private.owns_class(class_id)) with check (private.owns_class(class_id) and private.teacher_active((select auth.uid())));
drop policy if exists "student reads own submissions" on public.submissions;
create policy "student reads own submissions" on public.submissions for select using (private.my_roster(roster_id));
drop policy if exists "student hands in" on public.submissions;
create policy "student hands in" on public.submissions for insert with check (private.my_roster(roster_id));
drop policy if exists "student replaces own work" on public.submissions;
create policy "student replaces own work" on public.submissions for update using (private.my_roster(roster_id)) with check (private.my_roster(roster_id));

drop policy if exists "read messages" on public.messages;
create policy "read messages" on public.messages for select using (
  private.owns_class(class_id)
  or (roster_id is null and private.in_class(class_id))
  or (roster_id is not null and private.my_roster(roster_id))
);
drop policy if exists "send messages" on public.messages;
create policy "send messages" on public.messages for insert with check (
  (private.owns_class(class_id) and private.teacher_active((select auth.uid())))
  or (roster_id is null and private.in_class(class_id))
  or (roster_id is not null and private.my_roster(roster_id) and private.roster_class(roster_id) = class_id)
);
drop policy if exists "change messages" on public.messages;
create policy "change messages" on public.messages for update
  using (sender = (select auth.uid()) or private.owns_class(class_id)) with check (sender = (select auth.uid()) or private.owns_class(class_id));
drop policy if exists "delete own messages" on public.messages;
create policy "delete own messages" on public.messages for delete using (sender = (select auth.uid()) or private.owns_class(class_id));

-- ---------- feedback and payment references (read by the administrator) ----------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  sender uuid default auth.uid() references auth.users (id) on delete set null,
  email text not null default '',
  kind text not null default 'Idea',
  body text not null check (length(body) between 1 and 5000),
  app text not null default '',
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists "anyone signed in sends feedback" on public.feedback;
create policy "anyone signed in sends feedback" on public.feedback for insert with check ((select auth.uid()) is not null and sender = (select auth.uid()));
drop policy if exists "admin reads feedback" on public.feedback;
create policy "admin reads feedback" on public.feedback for select using (private.is_admin() or sender = (select auth.uid()));
drop policy if exists "admin marks feedback" on public.feedback;
create policy "admin marks feedback" on public.feedback for update using (private.is_admin());

-- ---------- administrator tools ----------
-- Returns more columns than before, so the old version is dropped first.
drop function if exists public.admin_teachers();
create or replace function public.admin_teachers() returns table (
  id uuid, email text, name text, school text, plan text, trial_ends timestamptz, paid_until timestamptz,
  active boolean, classes bigint, students bigint, created_at timestamptz, last_seen timestamptz, note text,
  polar_trial_ends timestamptz, polar_trial_cancels boolean, polar_customer boolean, manual_paid_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'Only the administrator can see this.'; end if;
  return query
    select t.id, t.email, t.name, t.school,
      case when t.complimentary then 'comp' when t.polar_paid_until > now() then 'paid' else t.plan end,
      t.trial_ends, greatest(t.paid_until, t.polar_paid_until), private.teacher_active(t.id),
      (select count(*) from public.classes c where c.teacher_id = t.id and not c.archived),
      (select count(*) from public.roster r join public.classes c on c.id = r.class_id where c.teacher_id = t.id and r.student_user is not null),
      t.created_at, t.last_seen, t.note,
      t.polar_trial_ends, t.polar_trial_cancels, t.polar_customer_id is not null, t.paid_until
    from public.teachers t order by t.created_at desc;
end $$;

-- 'paid' adds months (from today, or from the current end if still paid). 'trial' gives a fresh 30-day free trial.
-- 'free' moves the teacher to Basic: it ends manually added paid time and any free trial. A Polar subscription
-- is managed in Polar and isn't changed here.
create or replace function public.admin_set_plan(p_teacher uuid, p_plan text, p_months int default 0, p_note text default null) returns public.teachers
language plpgsql security definer set search_path = public as $$
declare r public.teachers;
begin
  if not private.is_admin() then raise exception 'Only the administrator can change plans.'; end if;
  if p_plan not in ('trial', 'paid', 'free') then raise exception 'Unknown plan.'; end if;
  update public.teachers set
    plan = p_plan,
    paid_until = case when p_plan = 'paid' and p_months > 0
      then greatest(now(), coalesce(paid_until, now())) + make_interval(months => p_months)
      when p_plan = 'free' then null else paid_until end,
    trial_started_at = case when p_plan = 'trial' then coalesce(trial_started_at, now()) else trial_started_at end,
    trial_ends = case when p_plan = 'trial' then now() + interval '30 days' when p_plan = 'free' then null else trial_ends end,
    trial_reminder_sent_at = case when p_plan = 'trial' then null else trial_reminder_sent_at end,
    note = coalesce(p_note, note)
  where id = p_teacher returning * into r;
  if not found then raise exception 'Teacher not found.'; end if;
  return r;
end $$;

create or replace function public.admin_set_note(p_teacher uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then raise exception 'Only the administrator can change notes.'; end if;
  update public.teachers set note = left(coalesce(p_note, ''), 500) where id = p_teacher;
  if not found then raise exception 'Teacher not found.'; end if;
end $$;

-- Gives or removes free access chosen by the administrator. It is separate from Basic, trials and payments.
create or replace function public.admin_set_complimentary(p_teacher uuid, p_on boolean, p_note text default null) returns public.teachers
language plpgsql security definer set search_path = public as $$
declare r public.teachers;
begin
  if not private.is_admin() then raise exception 'Only the administrator can change plans.'; end if;
  update public.teachers set complimentary = coalesce(p_on, false), note = coalesce(p_note, note)
  where id = p_teacher returning * into r;
  if not found then raise exception 'Teacher not found.'; end if;
  return r;
end $$;

-- ---------- files (materials and submitted work), 10 MB each ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('materials', 'materials', false, 10485760), ('work', 'work', false, 10485760)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

-- materials/<class_id>/<file>  ·  work/<class_id>/<assignment_id>/<roster_id>/<file>
drop policy if exists "guro materials read" on storage.objects;
create policy "guro materials read" on storage.objects for select using (
  bucket_id = 'materials' and (private.owns_class(((storage.foldername(name))[1])::uuid) or private.in_class(((storage.foldername(name))[1])::uuid)));
drop policy if exists "guro materials write" on storage.objects;
create policy "guro materials write" on storage.objects for insert with check (
  bucket_id = 'materials' and private.owns_class(((storage.foldername(name))[1])::uuid) and private.teacher_active((select auth.uid())));
drop policy if exists "guro materials delete" on storage.objects;
create policy "guro materials delete" on storage.objects for delete using (
  bucket_id = 'materials' and private.owns_class(((storage.foldername(name))[1])::uuid));
drop policy if exists "guro work read" on storage.objects;
create policy "guro work read" on storage.objects for select using (
  bucket_id = 'work' and (private.owns_class(((storage.foldername(name))[1])::uuid) or private.my_roster(((storage.foldername(name))[3])::uuid)));
drop policy if exists "guro work write" on storage.objects;
create policy "guro work write" on storage.objects for insert with check (
  bucket_id = 'work' and private.my_roster(((storage.foldername(name))[3])::uuid));
drop policy if exists "guro work delete" on storage.objects;
create policy "guro work delete" on storage.objects for delete using (
  bucket_id = 'work' and (private.owns_class(((storage.foldername(name))[1])::uuid) or private.my_roster(((storage.foldername(name))[3])::uuid)));

-- ---------- student profiles ----------
-- A student's own name and photo. The photo is a small JPEG stored as a data URL (about 30 KB).
create table if not exists public.profiles (
  id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 120),
  avatar text not null default '' check (length(avatar) <= 300000),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select using (id = (select auth.uid()));
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert with check (id = (select auth.uid()));
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- A teacher sees the photo and name of each student account that joined one of their classes
-- (waiting or approved), so they can tell it's really their student.
drop function if exists public.teacher_student_photos();
create or replace function public.teacher_student_photos(p_since timestamptz default null) returns table (roster_id uuid, display_name text, avatar text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, p.display_name, p.avatar, greatest(p.updated_at, r.joined_at)
  from public.roster r
  join public.classes c on c.id = r.class_id
  join public.profiles p on p.id = r.student_user
  where c.teacher_id = auth.uid() and not r.removed
    and (p_since is null or p.updated_at > p_since or r.joined_at > p_since);
$$;

-- Photos of the people in one class (approved students), for the chat. Only members and the teacher can ask.
create or replace function public.class_photos(p_class uuid) returns table (user_id uuid, avatar text)
language sql stable security definer set search_path = public as $$
  select r.student_user, p.avatar
  from public.roster r join public.profiles p on p.id = r.student_user
  where r.class_id = p_class and r.approved and not r.removed and p.avatar <> ''
    and (private.in_class(p_class) or private.owns_class(p_class));
$$;

-- ---------- live class meetings ----------
-- When the teacher starts a meeting, the link shows on the class for students until it ends.
alter table public.classes add column if not exists live_url text not null default '';
alter table public.classes add column if not exists live_title text not null default '';
alter table public.classes add column if not exists live_since timestamptz;

-- ---------- phone notifications ----------
-- Each phone or browser a student turned notifications on for. Only the student can see or change theirs.
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "own push subs" on public.push_subs;
create policy "own push subs" on public.push_subs for select using (user_id = (select auth.uid()));
drop policy if exists "remove own push subs" on public.push_subs;
create policy "remove own push subs" on public.push_subs for delete using (user_id = (select auth.uid()));

-- Save this device for the signed-in user (a shared phone moves to whoever signed in last).
create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;

-- Notifications already sent, so each one goes out once.
create table if not exists public.push_sent (key text primary key, sent_at timestamptz not null default now());
alter table public.push_sent enable row level security;

-- Tell the student website's notification sender that something new happened. It reads the details
-- itself with its own key, so this only passes what changed. If it can't be reached, nothing else fails.
create or replace function public.notify_students() returns trigger
language plpgsql security definer set search_path = public as $$
declare payload jsonb;
begin
  if TG_TABLE_NAME = 'messages' then
    if TG_OP = 'INSERT' then payload := jsonb_build_object('type', 'message', 'id', new.id); end if;
  elsif TG_TABLE_NAME = 'posts' then
    if TG_OP = 'INSERT' and not new.deleted then payload := jsonb_build_object('type', 'post', 'id', new.id); end if;
  elsif TG_TABLE_NAME = 'assignments' then
    if TG_OP = 'INSERT' and not new.deleted then payload := jsonb_build_object('type', 'assignment', 'id', new.id); end if;
  elsif TG_TABLE_NAME = 'grades' then
    if TG_OP = 'INSERT' or new.published_at is distinct from old.published_at then payload := jsonb_build_object('type', 'grade', 'roster_id', new.roster_id, 'term', new.term); end if;
  elsif TG_TABLE_NAME = 'classes' then
    if coalesce(new.live_url, '') <> '' and new.live_since is distinct from old.live_since then payload := jsonb_build_object('type', 'live', 'id', new.id); end if;
  elsif TG_TABLE_NAME = 'roster' then
    if new.approved and not coalesce(old.approved, false) and new.student_user is not null then payload := jsonb_build_object('type', 'approved', 'id', new.id); end if;
  end if;
  if payload is not null then
    begin
      perform net.http_post(url := 'https://guro-virid.vercel.app/api/notify', body := payload, headers := '{"Content-Type": "application/json"}'::jsonb);
    exception when others then null;
    end;
  end if;
  return new;
end $$;
do $$ begin create extension if not exists pg_net; exception when others then null; end $$;
drop trigger if exists notify_messages on public.messages;
create trigger notify_messages after insert on public.messages for each row execute function public.notify_students();
drop trigger if exists notify_posts on public.posts;
create trigger notify_posts after insert on public.posts for each row execute function public.notify_students();
drop trigger if exists notify_assignments on public.assignments;
create trigger notify_assignments after insert on public.assignments for each row execute function public.notify_students();
drop trigger if exists notify_grades on public.grades;
create trigger notify_grades after insert or update on public.grades for each row execute function public.notify_students();
drop trigger if exists notify_live on public.classes;
create trigger notify_live after update on public.classes for each row execute function public.notify_students();
drop trigger if exists notify_approved on public.roster;
create trigger notify_approved after update on public.roster for each row execute function public.notify_students();

-- ---------- speed: indexes for the lookups Guro does most ----------
create index if not exists classes_teacher_idx on public.classes (teacher_id);
create index if not exists roster_class_user_idx on public.roster (class_id, student_user) where not removed;
create index if not exists posts_class_idx on public.posts (class_id, created_at desc);
create index if not exists assignments_class_idx on public.assignments (class_id);
create index if not exists submissions_class_idx on public.submissions (class_id, updated_at);
create index if not exists submissions_roster_idx on public.submissions (roster_id);
create index if not exists grades_class_idx on public.grades (class_id);
create index if not exists messages_roster_idx on public.messages (roster_id, created_at) where roster_id is not null;
create index if not exists push_subs_user_idx on public.push_subs (user_id);
create index if not exists push_sent_time_idx on public.push_sent (sent_at);
create index if not exists feedback_time_idx on public.feedback (created_at desc);
create index if not exists profiles_updated_idx on public.profiles (updated_at);

-- ---------- student group chats ----------
-- Students can start their own group chats in a class and invite classmates with a link. Only the students in
-- a group can read it, not the teacher. Joining needs the link and an approved place in the same class, so a
-- leaked link lets no one else in. A student who leaves the class, or whose class is paused or archived, loses
-- access to its groups too.
create table if not exists public.student_groups (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  owner uuid not null references auth.users (id) on delete cascade,
  invite_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
create table if not exists public.student_group_members (
  group_id uuid not null references public.student_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.student_group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.student_groups (id) on delete cascade,
  sender uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sender_name text not null default '',
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
-- Students the group's owner removed. They can't rejoin with the link.
create table if not exists public.student_group_removed (
  group_id uuid not null references public.student_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (group_id, user_id)
);
alter table public.student_group_removed enable row level security;
create index if not exists student_groups_class_idx on public.student_groups (class_id);
create index if not exists student_group_members_user_idx on public.student_group_members (user_id);
create index if not exists student_group_messages_group_idx on public.student_group_messages (group_id, created_at);
alter table public.student_groups enable row level security;
alter table public.student_group_members enable row level security;
alter table public.student_group_messages enable row level security;

create or replace function private.in_group(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.student_group_members m join public.student_groups s on s.id = m.group_id
    where m.group_id = g and m.user_id = auth.uid() and private.in_class(s.class_id));
$$;

drop policy if exists "members read groups" on public.student_groups;
create policy "members read groups" on public.student_groups for select using (private.in_group(id));
drop policy if exists "members read members" on public.student_group_members;
create policy "members read members" on public.student_group_members for select using (private.in_group(group_id));
drop policy if exists "members read group messages" on public.student_group_messages;
create policy "members read group messages" on public.student_group_messages for select using (private.in_group(group_id));
drop policy if exists "members send group messages" on public.student_group_messages;
create policy "members send group messages" on public.student_group_messages for insert
  with check (sender = (select auth.uid()) and private.in_group(group_id));
drop policy if exists "delete own group messages" on public.student_group_messages;
create policy "delete own group messages" on public.student_group_messages for delete using (sender = (select auth.uid()));

-- The sender and their name come from the class list, so nobody can post as someone else.
create or replace function public.guard_group_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.sender := auth.uid();
  new.created_at := now();
  select r.name into new.sender_name from public.roster r join public.student_groups s on s.class_id = r.class_id
    where s.id = new.group_id and r.student_user = auth.uid() and not r.removed limit 1;
  new.sender_name := coalesce(new.sender_name, '');
  return new;
end $$;
drop trigger if exists guard_group_message on public.student_group_messages;
create trigger guard_group_message before insert on public.student_group_messages for each row execute function public.guard_group_message();

create or replace function public.create_student_group(p_class uuid, p_name text) returns public.student_groups
language plpgsql security definer set search_path = public as $$
declare g public.student_groups; n text := btrim(coalesce(p_name, ''));
begin
  if not private.in_class(p_class) then raise exception 'You can only start a group in a class you''re in.'; end if;
  if n = '' then raise exception 'Give your group a name.'; end if;
  if length(n) > 60 then raise exception 'Use a group name of 60 characters or fewer.'; end if;
  if (select count(*) from public.student_groups x where x.class_id = p_class and x.owner = auth.uid()) >= 10 then
    raise exception 'You can start up to 10 groups in one class.'; end if;
  insert into public.student_groups (class_id, name, owner) values (p_class, n, auth.uid()) returning * into g;
  insert into public.student_group_members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

-- What an invite link opens. Only students in the group's class learn which group it is.
create or replace function public.student_group_invite(p_token text)
returns table (group_id uuid, name text, class_id uuid, class_code text, class_title text, members int, joined boolean)
language plpgsql stable security definer set search_path = public as $$
declare g public.student_groups;
begin
  select * into g from public.student_groups x where x.invite_token = btrim(coalesce(p_token, ''));
  if not found then raise exception 'This invite link no longer works. Ask for a new one.'; end if;
  if not private.in_class(g.class_id) then
    raise exception 'This invite is for students in another class. Join that class first, then open the link again.'; end if;
  return query select g.id, g.name, g.class_id, c.code, c.title,
    (select count(*)::int from public.student_group_members m where m.group_id = g.id),
    exists (select 1 from public.student_group_members m where m.group_id = g.id and m.user_id = auth.uid())
  from public.classes c where c.id = g.class_id;
end $$;

create or replace function public.join_student_group(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g public.student_groups;
begin
  select * into g from public.student_groups x where x.invite_token = btrim(coalesce(p_token, ''));
  if not found then raise exception 'This invite link no longer works. Ask for a new one.'; end if;
  if not private.in_class(g.class_id) then
    raise exception 'This invite is for students in another class. Join that class first, then open the link again.'; end if;
  if exists (select 1 from public.student_group_removed x where x.group_id = g.id and x.user_id = auth.uid()) then
    raise exception 'You were removed from this group, so its link doesn''t work for you.'; end if;
  if not exists (select 1 from public.student_group_members m where m.group_id = g.id and m.user_id = auth.uid())
     and (select count(*) from public.student_group_members m where m.group_id = g.id) >= 100 then
    raise exception 'This group is full. It can have up to 100 members.'; end if;
  insert into public.student_group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g.id;
end $$;

create or replace function public.student_group_members_list(p_group uuid)
returns table (user_id uuid, name text, is_owner boolean, joined_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.in_group(p_group) then raise exception 'You''re not in this group.'; end if;
  return query select m.user_id, coalesce(r.name, 'Former classmate'), m.user_id = g.owner, m.joined_at
  from public.student_group_members m join public.student_groups g on g.id = m.group_id
  left join public.roster r on r.class_id = g.class_id and r.student_user = m.user_id and not r.removed
  where m.group_id = p_group order by (m.user_id = g.owner) desc, m.joined_at;
end $$;

-- Leaving: the group passes to the longest-standing member, or closes when the last one leaves.
create or replace function public.leave_student_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare next_owner uuid;
begin
  delete from public.student_group_members m where m.group_id = p_group and m.user_id = auth.uid();
  if not found then return; end if;
  if exists (select 1 from public.student_groups g where g.id = p_group and g.owner = auth.uid()) then
    select m.user_id into next_owner from public.student_group_members m where m.group_id = p_group order by m.joined_at limit 1;
    if next_owner is null then delete from public.student_groups g where g.id = p_group;
    else update public.student_groups g set owner = next_owner where g.id = p_group; end if;
  end if;
end $$;

create or replace function private.own_student_group(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.in_group(p_group) and exists (select 1 from public.student_groups g where g.id = p_group and g.owner = auth.uid());
$$;

create or replace function public.remove_student_group_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.own_student_group(p_group) then raise exception 'Only the person who started the group can remove members.'; end if;
  if p_user = auth.uid() then raise exception 'To leave your own group, choose Leave group.'; end if;
  delete from public.student_group_members m where m.group_id = p_group and m.user_id = p_user;
  insert into public.student_group_removed (group_id, user_id) values (p_group, p_user) on conflict do nothing;
end $$;

-- A new link stops the old one from working, for example after it was shared too widely.
create or replace function public.reset_student_group_link(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not private.own_student_group(p_group) then raise exception 'Only the person who started the group can change its link.'; end if;
  update public.student_groups g set invite_token = replace(gen_random_uuid()::text, '-', '') where g.id = p_group returning g.invite_token into t;
  return t;
end $$;

create or replace function public.delete_student_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.own_student_group(p_group) then raise exception 'Only the person who started the group can delete it.'; end if;
  delete from public.student_groups g where g.id = p_group;
end $$;

grant execute on function private.in_group(uuid), private.own_student_group(uuid), public.create_student_group(uuid, text),
  public.student_group_invite(text), public.join_student_group(text), public.student_group_members_list(uuid),
  public.leave_student_group(uuid), public.remove_student_group_member(uuid, uuid), public.reset_student_group_link(uuid),
  public.delete_student_group(uuid) to authenticated;

-- ---------- live chat ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'student_group_messages') then
    alter publication supabase_realtime add table public.student_group_messages;
  end if;
end $$;

grant execute on function public.ensure_teacher(text, text), public.join_class(text, text), public.my_pending(), public.my_paused_classes(), public.teacher_student_photos(timestamptz), public.class_photos(uuid), public.save_push_sub(text, text, text), public.admin_teachers(),
  public.admin_set_plan(uuid, text, int, text), public.admin_set_complimentary(uuid, boolean, text), public.admin_set_note(uuid, text), private.teacher_active(uuid), private.is_admin() to authenticated;

-- ---------- end-to-end encrypted chat ----------
-- Messages in every chat are encrypted on the sender's device and only decrypted on members' devices, so the
-- database holds scrambled text it can't read. Each person's public key is kept here, with their private key
-- sealed by a key that needs their 6-digit PIN and a secret kept outside the database (api/e2ee-pin.js). Each chat has its own key, stored once per member, sealed to that
-- member's public key. See src/shared/e2ee.js.
create table if not exists public.user_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_key text not null check (length(public_key) between 80 and 400),
  key_id text not null check (length(key_id) between 10 and 64),
  sealed_private text not null check (length(sealed_private) between 40 and 2000),
  salt text not null check (length(salt) between 16 and 64),
  rounds int not null check (rounds >= 100000),
  updated_at timestamptz not null default now()
);
create table if not exists public.chat_keys (
  conv text not null check (conv ~ '^[pcg]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  version int not null check (version between 1 and 1000000),
  user_id uuid not null references auth.users (id) on delete cascade,
  key_id text not null,
  sealed text not null check (length(sealed) between 40 and 2000),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conv, version, user_id, key_id)
);
create index if not exists chat_keys_user_idx on public.chat_keys (user_id, key_id);
-- The check for each person's encrypted-chat PIN and the count of wrong tries. Only the server (api/e2ee-pin.js)
-- reads or changes it; the check is useless without a secret that lives outside the database.
create table if not exists public.pin_guards (
  user_id uuid primary key references auth.users (id) on delete cascade,
  verifier text not null,
  attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.pin_guards enable row level security;
drop policy if exists "server only" on public.pin_guards;
create policy "server only" on public.pin_guards for all using (false) with check (false);
alter table public.user_keys enable row level security;
alter table public.chat_keys enable row level security;

-- Who is in a chat: "p:<roster id>" is a teacher and one student, "c:<class id>" the whole class,
-- "g:<group id>" a student group chat. Only approved students who are still in the class count.
create or replace function private.conv_members(p_conv text) returns table (member uuid)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare kind text := left(coalesce(p_conv, ''), 1); target uuid;
begin
  begin target := substr(p_conv, 3)::uuid; exception when others then return; end;
  if kind = 'p' then
    return query select r.student_user from public.roster r where r.id = target and r.approved and not r.removed and r.student_user is not null
      union select k.teacher_id from public.roster r join public.classes k on k.id = r.class_id where r.id = target;
  elsif kind = 'c' then
    return query select k.teacher_id from public.classes k where k.id = target
      union select r.student_user from public.roster r where r.class_id = target and r.approved and not r.removed and r.student_user is not null;
  elsif kind = 'g' then
    return query select m.user_id from public.student_group_members m join public.student_groups g on g.id = m.group_id
      join public.roster r on r.class_id = g.class_id and r.student_user = m.user_id and r.approved and not r.removed
      where m.group_id = target;
  end if;
end $$;
create or replace function private.conv_member(p_conv text, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from private.conv_members(p_conv) x where x.member = p_user);
$$;
create or replace function private.key_is_current(p_user uuid, p_key_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_keys k where k.user_id = p_user and k.key_id = p_key_id);
$$;

drop policy if exists "own keys read" on public.user_keys;
create policy "own keys read" on public.user_keys for select using (user_id = (select auth.uid()));
drop policy if exists "own keys add" on public.user_keys;
create policy "own keys add" on public.user_keys for insert with check (user_id = (select auth.uid()));
drop policy if exists "own keys replace" on public.user_keys;
create policy "own keys replace" on public.user_keys for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own chat keys read" on public.chat_keys;
create policy "own chat keys read" on public.chat_keys for select using (user_id = (select auth.uid()));
-- A member can seal a chat key for another member, to that member's current public key. Nobody can change or
-- remove a sealed key once it's stored.
drop policy if exists "members share chat keys" on public.chat_keys;
create policy "members share chat keys" on public.chat_keys for insert with check (
  created_by = (select auth.uid()) and private.conv_member(conv, (select auth.uid()))
  and private.conv_member(conv, user_id) and private.key_is_current(user_id, key_id));

-- What a member needs to send in a chat: everyone in it with their public key, the newest key version, who
-- already has it, and anyone who still has it but has left (then the sender makes a new version).
create or replace function public.chat_key_state(p_conv text)
returns table (user_id uuid, public_key text, key_id text, current_version int, has_current boolean, is_member boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v int;
begin
  if not private.conv_member(p_conv, auth.uid()) then raise exception 'You''re not in this chat.'; end if;
  select coalesce(max(ck.version), 0) into v from public.chat_keys ck where ck.conv = p_conv;
  return query
    select m.member, uk.public_key, uk.key_id, v,
      exists (select 1 from public.chat_keys ck where ck.conv = p_conv and ck.version = v and ck.user_id = m.member and ck.key_id = uk.key_id),
      true
    from private.conv_members(p_conv) m left join public.user_keys uk on uk.user_id = m.member
    union all
    select distinct ck.user_id, null::text, null::text, v, true, false from public.chat_keys ck
    where ck.conv = p_conv and ck.version = v and not exists (select 1 from private.conv_members(p_conv) m where m.member = ck.user_id);
end $$;

-- Chats this person can help with: they hold the newest key and someone in the chat with a public key doesn't.
-- The teacher app runs this on every sync, so new students get the keys without waiting.
create or replace function public.my_chat_key_todo() returns table (conv text)
language sql stable security definer set search_path = public as $$
  with mine as (
    select 'c:' || k.id as conv from public.classes k where k.teacher_id = auth.uid() and not k.archived
    union select 'p:' || r.id from public.roster r join public.classes k on k.id = r.class_id
      where k.teacher_id = auth.uid() and not k.archived and r.student_user is not null and r.approved and not r.removed
    union select 'c:' || r.class_id from public.roster r where r.student_user = auth.uid() and r.approved and not r.removed
    union select 'p:' || r.id from public.roster r where r.student_user = auth.uid() and r.approved and not r.removed
    union select 'g:' || m.group_id from public.student_group_members m where m.user_id = auth.uid()
  ), cur as (select x.conv, (select max(ck.version) from public.chat_keys ck where ck.conv = x.conv) as v from mine x)
  select cur.conv from cur
  where cur.v is not null
    and exists (select 1 from public.chat_keys ck join public.user_keys me on me.user_id = ck.user_id and me.key_id = ck.key_id
                where ck.conv = cur.conv and ck.version = cur.v and ck.user_id = auth.uid())
    and exists (select 1 from private.conv_members(cur.conv) m join public.user_keys uk on uk.user_id = m.member
                where not exists (select 1 from public.chat_keys ck where ck.conv = cur.conv and ck.version = cur.v
                                  and ck.user_id = m.member and ck.key_id = uk.key_id))
  limit 200;
$$;
grant execute on function public.chat_key_state(text), public.my_chat_key_todo() to authenticated;

-- Encrypted text is longer than what was typed, so the database allows more; the apps still limit what people type.
-- A reply keeps the whole encrypted original, since a cut-off piece of it couldn't be decrypted.
do $$ begin
  alter table public.messages drop constraint if exists messages_body_check;
  alter table public.messages add constraint messages_body_check check (length(body) between 1 and 24000);
  alter table public.student_group_messages drop constraint if exists student_group_messages_body_check;
  alter table public.student_group_messages add constraint student_group_messages_body_check check (length(body) between 1 and 12000);
end $$;

-- ---------- who can call database functions ----------
-- Nothing in E-Pandu calls the database before signing in, so no function is open to signed-out visitors.
-- Functions that only run automatically on save can't be called directly either. Signed-in users can call
-- the functions the apps use; each checks inside who is calling.
create or replace function public.teacher_active(t uuid) returns boolean
language sql stable security invoker set search_path = public as $$ select private.teacher_active(t) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;
grant execute on all functions in schema private to authenticated, service_role;
grant execute on function public.teacher_active(uuid) to authenticated, service_role;
revoke execute on function public.guard_message(), public.guard_message_edit(), public.guard_submission(),
  public.guard_group_message(), public.notify_students() from authenticated;

-- The old copies of the helpers in public, from before they moved. Each is removed only if nothing uses it.
do $$ declare f text; begin
  foreach f in array array['public.in_class(uuid)', 'public.in_group(uuid)', 'public.is_admin()', 'public.my_roster(uuid)',
    'public.own_student_group(uuid)', 'public.owns_class(uuid)', 'public.roster_class(uuid)'] loop
    begin execute 'drop function if exists ' || f;
    exception when dependent_objects_still_exist then raise notice '% is still in use, so it stays', f; end;
  end loop;
end $$;

-- Tables only the server uses: say so explicitly, so no rule can ever open them by accident.
drop policy if exists "server only" on public.admins;
create policy "server only" on public.admins for all using (false) with check (false);
drop policy if exists "server only" on public.push_sent;
create policy "server only" on public.push_sent for all using (false) with check (false);
drop policy if exists "server only" on public.student_group_removed;
create policy "server only" on public.student_group_removed for all using (false) with check (false);
