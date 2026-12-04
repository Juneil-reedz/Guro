-- Run after stubs.sql and schema.sql. Every check raises an error if privacy fails.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select, insert, delete on storage.objects to authenticated;
insert into auth.users values
 ('00000000-0000-0000-0000-00000000000a', 'teacher@a.com'),
 ('00000000-0000-0000-0000-00000000000b', 'teacher@b.com'),
 ('00000000-0000-0000-0000-000000000001', 'stu1@x.com'),
 ('00000000-0000-0000-0000-000000000002', 'stu2@x.com'),
 ('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
create or replace function pg_temp.as_user(u text, email text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'email', email)::text, false); end $$;
set role authenticated;

-- Teacher A signs up and creates a class with two students.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
select plan from public.ensure_teacher('Teacher A', 'School A');
do $$ begin
  -- Sign-up starts the 30-day free trial without a card.
  if not private.teacher_active(auth.uid()) then raise exception 'FAIL: signup did not start the free trial'; end if;
  if (select abs(extract(epoch from (trial_ends - now() - interval '30 days'))) from public.teachers where id = auth.uid()) > 60
    then raise exception 'FAIL: free trial is not 30 days'; end if;
end $$;
-- Signing in again doesn't restart the trial, and a teacher can't change their own trial date.
reset role;
update public.teachers set trial_ends = now() + interval '3 days' where email = 'teacher@a.com';
set role authenticated;
select public.ensure_teacher('Teacher A', 'School A') is not null;
update public.teachers set trial_ends = now() + interval '1 year' where id = auth.uid();
do $$ begin
  if (select trial_ends > now() + interval '4 days' from public.teachers where id = auth.uid()) then raise exception 'FAIL: trial was restarted or extended'; end if;
end $$;
reset role;
update public.teachers set trial_ends = now() + interval '30 days' where email = 'teacher@a.com';
set role authenticated;
do $$ begin
  begin perform public.apply_polar_teacher_state(auth.uid(), 'forged', now(), null, now(), now() + interval '30 days', false);
    raise exception 'FAIL: teacher granted own trial';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- An abandoned checkout or a cancelled subscription sends Polar state without a trial or payment.
-- That must not end the E-Pandu trial the teacher already has.
select public.apply_polar_teacher_state('00000000-0000-0000-0000-00000000000a', 'polar-test', now() - interval '1 minute', null, null, null, false);
do $$ begin
  if not private.teacher_active('00000000-0000-0000-0000-00000000000a') then raise exception 'FAIL: Polar state ended the free trial'; end if;
end $$;
-- Subscribing during the trial: Polar holds the first charge until the trial ends.
select public.apply_polar_teacher_state('00000000-0000-0000-0000-00000000000a', 'polar-test', now(), null, now(), now() + interval '30 days', false);
do $$ begin
  if (select polar_trial_ends is null or plan <> 'trial' from public.teachers where email = 'teacher@a.com')
    then raise exception 'FAIL: Polar trial not recorded apart from the free trial'; end if;
end $$;
set role authenticated;
insert into public.classes (id, code, title, join_code) values ('10000000-0000-0000-0000-000000000001', 'IT 213', 'DSA', '7KQ-24M');
insert into public.roster (id, class_id, student_no, name) values
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-001', 'Bea Bautista'),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2026-002', 'Mark Cruz');
insert into public.grades (roster_id, class_id, term, data) values
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Midterm', '{"grade":"1.50"}'),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Midterm', '{"grade":"2.75"}');
insert into public.posts (id, class_id, title) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Quiz Thursday');
insert into public.assignments (id, class_id, title, max_score) values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Lab 3', 50);
insert into public.messages (class_id, roster_id, sender_name, body) values ('10000000-0000-0000-0000-000000000001', null, 'Ma''am A', 'Welcome!');

-- Teacher B can't see Teacher A's class.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
select public.ensure_teacher('Teacher B', 'School B') is not null;
do $$ begin if (select count(*) from public.classes) <> 0 then raise exception 'FAIL: teacher B sees A''s classes'; end if;
  if (select count(*) from public.grades) <> 0 then raise exception 'FAIL: teacher B sees grades'; end if; end $$;

-- Student 1 joins and sees only their own grade.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin if (select count(*) from public.classes) <> 0 then raise exception 'FAIL: student sees class before joining'; end if; end $$;
select public.join_class('7kq24m', '2026-001');
do $$ begin
  if (select count(*) from public.classes) <> 0 then raise exception 'FAIL: student sees class before the teacher approves'; end if;
  if (select count(*) from public.grades) <> 0 then raise exception 'FAIL: student sees grades before approval'; end if;
  if (select count(*) from public.my_pending()) <> 1 then raise exception 'FAIL: pending class not listed'; end if;
end $$;
do $$ begin
  begin insert into public.messages (class_id, roster_id, body) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'let me in'); raise exception 'FAIL: pending student sent a message';
  exception when insufficient_privilege then null; end;
end $$;
-- The student can't approve themselves.
update public.roster set approved = true;
do $$ begin if (select count(*) from public.classes) <> 0 then raise exception 'FAIL: student approved themselves'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
update public.roster set approved = true where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if (select count(*) from public.my_pending()) <> 0 then raise exception 'FAIL: still pending after approval'; end if;
  if (select count(*) from public.classes) <> 1 then raise exception 'FAIL: student can''t see joined class'; end if;
  if (select count(*) from public.grades) <> 1 then raise exception 'FAIL: student should see exactly 1 grade, sees %', (select count(*) from public.grades); end if;
  if (select data->>'grade' from public.grades) <> '1.50' then raise exception 'FAIL: wrong grade'; end if;
  if (select count(*) from public.roster) <> 1 then raise exception 'FAIL: student sees classmates on roster'; end if;
  if (select count(*) from public.posts) <> 1 then raise exception 'FAIL: student can''t read posts'; end if;
  if (select count(*) from public.messages) <> 1 then raise exception 'FAIL: student can''t read class chat'; end if;
end $$;
-- Student hands in work; tries to give themselves a score.
insert into public.submissions (assignment_id, roster_id, class_id, files, score) values
 ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '[{"name":"lab3.pdf"}]', 50);
do $$ begin if (select score from public.submissions) is not null then raise exception 'FAIL: student set own score'; end if; end $$;
update public.submissions set score = 50;
do $$ begin if (select score from public.submissions) is not null then raise exception 'FAIL: student updated own score'; end if; end $$;
-- Private message to the teacher, and the student can't write into another student's thread.
insert into public.messages (class_id, roster_id, body) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Ma''am, can I submit late?');
do $$ begin
  begin
    insert into public.messages (class_id, roster_id, body) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'spoof');
    raise exception 'FAIL: wrote into another student''s thread';
  exception when insufficient_privilege then null; end;
  if (select sender_name from public.messages where body like 'Ma''am, can I%') <> 'Bea Bautista' then raise exception 'FAIL: sender name not taken from roster'; end if;
end $$;
-- Files: own work folder only.
insert into storage.objects (bucket_id, name) values ('work', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000001/lab3.pdf');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('work', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000002/x.pdf');
    raise exception 'FAIL: uploaded into another student''s folder';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('materials', '10000000-0000-0000-0000-000000000001/notes.pdf');
    raise exception 'FAIL: student uploaded class materials';
  exception when insufficient_privilege then null; end;
end $$;

-- Student 2 can't claim student 1's number.
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin
  begin perform public.join_class('7KQ-24M', '2026-001'); raise exception 'FAIL: second account took the same number';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select count(*) from public.messages) <> 0 then raise exception 'FAIL: outsider reads messages'; end if;
end $$;
select public.join_class('7KQ-24M', '2026-002');
do $$ begin if (select count(*) from public.messages where roster_id is not null) <> 0 then raise exception 'FAIL: student 2 reads student 1''s private chat'; end if;
  if (select count(*) from public.submissions) <> 0 then raise exception 'FAIL: student 2 sees student 1''s work'; end if; end $$;

-- Teacher scores the work and can't alter what was handed in.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
update public.submissions set score = 45, files = '[]';
do $$ begin if (select score from public.submissions) <> 45 then raise exception 'FAIL: teacher could not score'; end if;
  if (select jsonb_array_length(files) from public.submissions) <> 1 then raise exception 'FAIL: teacher changed handed-in files'; end if;
  if (select count(*) from public.messages) <> 2 then raise exception 'FAIL: teacher should see 2 messages'; end if; end $$;
-- Admin tools: teacher can't use them; admin can, and an expired trial blocks the teacher's changes.
do $$ begin begin perform public.admin_teachers(); raise exception 'FAIL: teacher used admin tools'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end; end $$;
reset role;
update public.teachers set trial_ends = now() - interval '1 day', polar_trial_ends = null where email = 'teacher@a.com';
set role authenticated;
do $$ begin
  begin insert into public.posts (id, class_id, title) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'x'); raise exception 'FAIL: expired trial still posts';
  exception when insufficient_privilege then null; end;
  begin perform public.admin_set_complimentary(auth.uid(), true); raise exception 'FAIL: teacher made own account complimentary';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
-- While the teacher is inactive, the student sees the class as paused, with no content.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if (select count(*) from public.classes) <> 0 then raise exception 'FAIL: student sees class of inactive teacher'; end if;
  if (select count(*) from public.grades) <> 0 then raise exception 'FAIL: student sees grades of inactive teacher'; end if;
  if (select count(*) from public.my_paused_classes()) <> 1 then raise exception 'FAIL: paused class not listed for its student'; end if;
  if (select code from public.my_paused_classes()) <> 'IT 213' then raise exception 'FAIL: wrong paused class'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin if (select count(*) from public.my_paused_classes()) <> 1 then raise exception 'FAIL: waiting student does not see the paused class'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
do $$ begin if (select count(*) from public.my_paused_classes()) <> 0 then raise exception 'FAIL: paused class listed for someone not in it'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
select count(*) as teachers_visible_to_admin from public.admin_teachers();
-- Complimentary access keeps a teacher active without a trial or payment, and can be taken back.
select complimentary from public.admin_set_complimentary((select id from public.teachers where email = 'teacher@a.com'), true, 'School partner');
do $$ begin if (select plan from public.admin_teachers() where email = 'teacher@a.com') <> 'comp' then raise exception 'FAIL: admin list does not show complimentary'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
insert into public.posts (id, class_id, title) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'complimentary');
do $$ begin if not private.teacher_active(auth.uid()) then raise exception 'FAIL: complimentary teacher is not active'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
select complimentary from public.admin_set_complimentary((select id from public.teachers where email = 'teacher@a.com'), false);
do $$ begin if private.teacher_active((select id from public.teachers where email = 'teacher@a.com')) then raise exception 'FAIL: complimentary access was not removed'; end if; end $$;
select plan, paid_until > now() + interval '27 days' as one_month_added from public.admin_set_plan((select id from public.teachers where email = 'teacher@a.com'), 'paid', 1, 'GCash ref 123');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
insert into public.posts (id, class_id, title) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'paid again');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if (select count(*) from public.my_paused_classes()) <> 0 then raise exception 'FAIL: class still paused after payment'; end if;
  if (select count(*) from public.classes) <> 1 then raise exception 'FAIL: class did not come back after payment'; end if;
end $$;
-- The same student in two teachers' classes: each teacher sees only their own class; the student sees both.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
reset role;
select public.apply_polar_teacher_state('00000000-0000-0000-0000-00000000000b', 'polar-test-b', now(), now() + interval '1 month', null, null, false);
set role authenticated;
insert into public.classes (id, code, title, join_code) values ('10000000-0000-0000-0000-0000000000b1', 'GE 5', 'Purposive Communication', 'B5B-777');
insert into public.roster (id, class_id, student_no, name) values ('20000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b1', '2026-001', 'Bea Bautista');
insert into public.grades (roster_id, class_id, term, data) values ('20000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-0000000000b1', 'Midterm', '{"grade":"3.00"}');
insert into public.messages (class_id, roster_id, body) values ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-0000000000b1', 'Bea, please see me.');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
select public.join_class('B5B-777', '2026-001');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
update public.roster set approved = true where id = '20000000-0000-0000-0000-0000000000b1';
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if (select count(*) from public.classes) <> 2 then raise exception 'FAIL: shared student should see both classes'; end if;
  if (select string_agg(data->>'grade', ',' order by data->>'grade') from public.grades) <> '1.50,3.00' then raise exception 'FAIL: shared student should see both own grades'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
do $$ begin
  if (select count(*) from public.classes) <> 1 then raise exception 'FAIL: teacher B sees another teacher''s class of a shared student'; end if;
  if (select count(*) from public.roster) <> 1 then raise exception 'FAIL: teacher B sees teacher A''s roster rows'; end if;
  if exists (select 1 from public.grades where data->>'grade' <> '3.00') then raise exception 'FAIL: teacher B sees teacher A''s grade for a shared student'; end if;
  if exists (select 1 from public.messages where class_id <> '10000000-0000-0000-0000-0000000000b1') then raise exception 'FAIL: teacher B sees teacher A''s messages'; end if;
  if (select count(*) from public.submissions) <> 0 then raise exception 'FAIL: teacher B sees work handed in to teacher A'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin
  if exists (select 1 from public.grades where data->>'grade' = '3.00') then raise exception 'FAIL: teacher A sees teacher B''s grade for a shared student'; end if;
  if exists (select 1 from public.messages where body = 'Bea, please see me.') then raise exception 'FAIL: teacher A sees teacher B''s private message'; end if;
end $$;
select 'SHARED STUDENT CHECKS PASSED' as result;
-- Someone else tries Bea's student number; the teacher sees who joined and can disconnect them.
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin
  begin perform public.join_class('7KQ-24M', '2026-001'); raise exception 'FAIL: second account took a joined student number';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin if (select student_email from public.roster where id = '20000000-0000-0000-0000-000000000001') <> 'stu1@x.com' then raise exception 'FAIL: teacher can''t see which email joined'; end if; end $$;
update public.roster set student_user = null, student_email = '', joined_at = null, approved = false where id = '20000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin if exists (select 1 from public.grades where class_id = '10000000-0000-0000-0000-000000000001') then raise exception 'FAIL: disconnected account still sees grades'; end if; end $$;
select public.join_class('7KQ-24M', '2026-001');
do $$ begin if (select count(*) from public.my_pending()) <> 1 then raise exception 'FAIL: rejoin should wait for approval again'; end if; end $$;
select 'JOIN CHECKS PASSED' as result;
-- Profile photos: only the student themselves and the teachers of classes they joined can see them.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
insert into public.profiles (display_name, avatar) values ('Bea B.', 'data:image/jpeg;base64,AAAA');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin if (select count(*) from public.profiles) <> 0 then raise exception 'FAIL: student reads another student''s profile'; end if; end $$;
do $$ begin
  begin update public.profiles set avatar = 'x' where id = '00000000-0000-0000-0000-000000000001';
    if (select count(*) from public.profiles) <> 0 then raise exception 'FAIL'; end if;
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin if (select count(*) from public.teacher_student_photos() where avatar like 'data:image%') <> 1 then raise exception 'FAIL: teacher can''t see the photo of a student in their class'; end if;
  if (select count(*) from public.profiles) <> 0 then raise exception 'FAIL: teacher reads profiles table directly'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
do $$ begin if (select count(*) from public.teacher_student_photos()) <> 0 then raise exception 'FAIL: someone without classes sees photos'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin if (select count(*) from public.class_photos('10000000-0000-0000-0000-000000000001')) <> 0 then raise exception 'FAIL: outsider sees class photos'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin if (select count(*) from public.class_photos('10000000-0000-0000-0000-0000000000b1')) <> 1 then raise exception 'FAIL: class member can''t see class photos'; end if; end $$;
select 'PROFILE CHECKS PASSED' as result;
-- Chat: replies quote the real message; only the sender edits; the teacher can delete in their class.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
insert into public.messages (id, class_id, roster_id, body) values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', null, 'Is the quiz open book?');
insert into public.messages (class_id, roster_id, body, reply_to, reply_name, reply_body) values ('10000000-0000-0000-0000-0000000000b1', null, 'Me too', '50000000-0000-0000-0000-000000000001', 'Fake', 'Fake text');
do $$ begin if (select reply_body from public.messages where body = 'Me too') <> 'Is the quiz open book?' then raise exception 'FAIL: reply quote can be faked'; end if; end $$;
update public.messages set body = 'Is quiz 4 open book?' where id = '50000000-0000-0000-0000-000000000001';
do $$ begin if (select edited_at from public.messages where id = '50000000-0000-0000-0000-000000000001') is null then raise exception 'FAIL: edit not marked'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
update public.messages set body = 'hacked' where id = '50000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
do $$ begin if (select body from public.messages where id = '50000000-0000-0000-0000-000000000001') <> 'Is quiz 4 open book?' then raise exception 'FAIL: someone else edited a message'; end if; end $$;
do $$ begin
  begin update public.messages set body = 'teacher rewrote it' where id = '50000000-0000-0000-0000-000000000001'; raise exception 'FAIL: teacher edited a student''s message';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
update public.messages set deleted = true where id = '50000000-0000-0000-0000-000000000001';
do $$ begin if (select body from public.messages where id = '50000000-0000-0000-0000-000000000001') <> 'Message deleted' then raise exception 'FAIL: deleted text kept'; end if; end $$;
select 'CHAT CHECKS PASSED' as result;

-- Student group chats: classmates join by link; only members read them, not the teacher or other classes.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
insert into public.roster (id, class_id, student_no, name) values ('20000000-0000-0000-0000-0000000000b2', '10000000-0000-0000-0000-0000000000b1', '2026-777', 'Cruz, Mark');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
select public.join_class('B5B-777', '2026-777') is not null;
-- Not approved yet: can't start a group.
do $$ begin
  begin perform public.create_student_group('10000000-0000-0000-0000-0000000000b1', 'Too early'); raise exception 'FAIL: unapproved student started a group';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
update public.roster set approved = true where id = '20000000-0000-0000-0000-0000000000b2';
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  begin insert into public.student_groups (class_id, name, owner) values ('10000000-0000-0000-0000-0000000000b1', 'Direct', auth.uid()); raise exception 'FAIL: group made without the function';
  exception when insufficient_privilege then null; end;
  begin perform public.create_student_group('10000000-0000-0000-0000-000000000001', 'Wrong class'); raise exception 'FAIL: group started in a class the student isn''t in';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.create_student_group('10000000-0000-0000-0000-0000000000b1', '   '); raise exception 'FAIL: group without a name';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
create temp table g as select * from public.create_student_group('10000000-0000-0000-0000-0000000000b1', '  Thesis group  ');
grant select on g to authenticated;
do $$ begin if (select name from g) <> 'Thesis group' then raise exception 'FAIL: group name not trimmed'; end if; end $$;
insert into public.student_group_messages (group_id, body, sender_name, sender) select id, 'Meet at 3?', 'The teacher', '00000000-0000-0000-0000-00000000000b' from g;
do $$ begin
  if (select sender_name from public.student_group_messages) <> 'Bea Bautista' then raise exception 'FAIL: group message name can be faked'; end if;
  if (select sender from public.student_group_messages) <> auth.uid() then raise exception 'FAIL: group message sender can be faked'; end if;
end $$;
-- A student in another class (teacher A) can't see, preview or join the group, even with the link.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin
  if (select count(*) from public.student_groups) + (select count(*) from public.student_group_messages) <> 0 then raise exception 'FAIL: outsider sees a group'; end if;
  begin perform public.student_group_invite((select invite_token from g)); raise exception 'FAIL: outsider previewed an invite';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.join_student_group((select invite_token from g)); raise exception 'FAIL: outsider joined with the link';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
-- The class teacher can't read students' group chats.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
do $$ begin if (select count(*) from public.student_group_messages) + (select count(*) from public.student_groups) <> 0 then raise exception 'FAIL: teacher reads a student group'; end if; end $$;
-- A classmate previews and joins with the link, then reads and posts.
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin
  if (select count(*) from public.student_group_messages) <> 0 then raise exception 'FAIL: classmate reads before joining'; end if;
  if (select members from public.student_group_invite((select invite_token from g))) <> 1 then raise exception 'FAIL: invite preview wrong'; end if;
  perform public.join_student_group((select invite_token from g));
  perform public.join_student_group((select invite_token from g));
  if (select count(*) from public.student_group_messages) <> 1 then raise exception 'FAIL: member can''t read the group'; end if;
  if (select count(*) from public.student_group_members_list((select id from g))) <> 2 then raise exception 'FAIL: members list wrong'; end if;
  begin perform public.reset_student_group_link((select id from g)); raise exception 'FAIL: member reset the link';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.remove_student_group_member((select id from g), '00000000-0000-0000-0000-000000000001'); raise exception 'FAIL: member removed the owner';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
insert into public.student_group_messages (group_id, body) select id, 'Yes, library.' from g;
delete from public.student_group_messages where body = 'Meet at 3?';
do $$ begin if (select count(*) from public.student_group_messages) <> 2 then raise exception 'FAIL: member deleted someone else''s message'; end if; end $$;
-- The owner removes the classmate, who then can't read or rejoin with the same link.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
select public.remove_student_group_member((select id from g), '00000000-0000-0000-0000-000000000002');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin
  if (select count(*) from public.student_group_messages) <> 0 then raise exception 'FAIL: removed member still reads'; end if;
  begin perform public.join_student_group((select invite_token from g)); raise exception 'FAIL: removed member rejoined';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
-- A reset link replaces the old one.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ declare fresh text := public.reset_student_group_link((select id from g)); begin
  if fresh = (select invite_token from g) then raise exception 'FAIL: link not changed'; end if;
  begin perform public.student_group_invite((select invite_token from g)); raise exception 'FAIL: old link still works';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
-- When the class is paused, its groups close too.
reset role;
update public.teachers set polar_paid_until = null, paid_until = null, trial_ends = now() - interval '1 day', polar_trial_ends = null where email = 'teacher@b.com';
set role authenticated;
do $$ begin if (select count(*) from public.student_group_messages) <> 0 then raise exception 'FAIL: group open while class is paused'; end if; end $$;
reset role;
update public.teachers set paid_until = now() + interval '1 month' where email = 'teacher@b.com';
set role authenticated;
-- The last member leaving closes the group.
select public.leave_student_group((select id from g));
reset role;
do $$ begin if exists (select 1 from public.student_groups) then raise exception 'FAIL: empty group not closed'; end if; end $$;
set role authenticated;
select 'GROUP CHAT CHECKS PASSED' as result;

-- Admin tools: moving a teacher to Basic ends paid time added by hand but not a Polar subscription;
-- a fresh trial is 30 days; notes are admin-only.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
do $$ begin
  begin perform public.admin_set_note(auth.uid(), 'VIP'); raise exception 'FAIL: teacher changed a note';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
reset role;
update public.teachers set polar_paid_until = now() + interval '20 days' where email = 'teacher@b.com';
set role authenticated;
select public.admin_set_plan((select id from public.admin_teachers() where email = 'teacher@b.com'), 'free') is not null;
do $$ begin
  if (select manual_paid_until from public.admin_teachers() where email = 'teacher@b.com') is not null then raise exception 'FAIL: Basic kept manual paid time'; end if;
  if not (select active from public.admin_teachers() where email = 'teacher@b.com') then raise exception 'FAIL: Basic ended a Polar subscription'; end if;
end $$;
select public.admin_set_plan((select id from public.admin_teachers() where email = 'teacher@a.com'), 'trial') is not null;
select public.admin_set_note((select id from public.admin_teachers() where email = 'teacher@a.com'), 'Pilot school');
do $$ begin
  if (select abs(extract(epoch from (trial_ends - now() - interval '30 days'))) from public.admin_teachers() where email = 'teacher@a.com') > 60 then raise exception 'FAIL: admin trial is not 30 days'; end if;
  if (select note from public.admin_teachers() where email = 'teacher@a.com') <> 'Pilot school' then raise exception 'FAIL: note not saved'; end if;
end $$;
select 'ADMIN CHECKS PASSED' as result;
-- Phone notifications: a device is saved for the signed-in student only, and others can't see it.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
select public.save_push_sub('https://push.example/abc', 'key', 'auth');
do $$ begin if (select count(*) from public.push_subs) <> 1 then raise exception 'FAIL: own device not saved'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
do $$ begin if (select count(*) from public.push_subs) <> 0 then raise exception 'FAIL: sees another student''s device'; end if;
  if (select count(*) from public.push_sent) <> 0 then raise exception 'FAIL: reads sent notifications'; end if; end $$;
select 'NOTIFICATION CHECKS PASSED' as result;
select 'ALL PRIVACY CHECKS PASSED' as result;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
insert into public.feedback (sender, email, kind, body) values ('00000000-0000-0000-0000-000000000001', 'stu1@x.com', 'Idea', 'Dark mode please');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin if (select count(*) from public.feedback) <> 0 then raise exception 'FAIL: teacher reads others'' feedback'; end if; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad', 'areedzgonzales@gmail.com');
do $$ begin if (select count(*) from public.feedback) <> 1 then raise exception 'FAIL: admin can''t read feedback'; end if; end $$;
select 'FEEDBACK CHECKS PASSED' as result;

-- End-to-end encryption keys: people store only their own keys; chat keys are shared only between members of
-- the chat, to their current public key; outsiders see nothing; leaving or new keys are noticed.
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
insert into public.user_keys (user_id, public_key, key_id, sealed_private, salt, rounds)
  values (auth.uid(), repeat('P', 120), 'stu1-key-aaaaaa', repeat('s', 60), repeat('t', 24), 210000);
do $$ begin
  begin insert into public.user_keys (user_id, public_key, key_id, sealed_private, salt, rounds)
    values ('00000000-0000-0000-0000-000000000002', repeat('P', 120), 'forged-key-aaaa', repeat('s', 60), repeat('t', 24), 210000);
    raise exception 'FAIL: stored keys for someone else';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002', 'stu2@x.com');
insert into public.user_keys (user_id, public_key, key_id, sealed_private, salt, rounds)
  values (auth.uid(), repeat('Q', 120), 'stu2-key-aaaaaa', repeat('s', 60), repeat('t', 24), 210000);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
insert into public.user_keys (user_id, public_key, key_id, sealed_private, salt, rounds)
  values (auth.uid(), repeat('R', 120), 'tchb-key-aaaaaa', repeat('s', 60), repeat('t', 24), 210000);
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if (select count(*) from public.chat_key_state('c:10000000-0000-0000-0000-0000000000b1')) <> 3 then raise exception 'FAIL: class chat should have 3 members'; end if;
  if (select max(current_version) from public.chat_key_state('c:10000000-0000-0000-0000-0000000000b1')) <> 0 then raise exception 'FAIL: new chat has a key version'; end if;
  if (select count(*) from public.chat_key_state('p:20000000-0000-0000-0000-0000000000b1')) <> 2 then raise exception 'FAIL: private chat should have the student and teacher'; end if;
  begin perform public.chat_key_state('p:20000000-0000-0000-0000-0000000000b2'); raise exception 'FAIL: student saw a classmate''s private chat';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
insert into public.chat_keys (conv, version, user_id, key_id, sealed) values
  ('c:10000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-000000000001', 'stu1-key-aaaaaa', repeat('a', 60)),
  ('c:10000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-000000000002', 'stu2-key-aaaaaa', repeat('b', 60)),
  ('c:10000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-00000000000b', 'tchb-key-aaaaaa', repeat('c', 60));
do $$ begin
  begin insert into public.chat_keys (conv, version, user_id, key_id, sealed) values ('c:10000000-0000-0000-0000-0000000000b1', 1, '00000000-0000-0000-0000-00000000000a', 'any-key-aaaaaaa', repeat('d', 60));
    raise exception 'FAIL: chat key shared with someone outside the class';
  exception when insufficient_privilege then null; end;
  begin insert into public.chat_keys (conv, version, user_id, key_id, sealed) values ('c:10000000-0000-0000-0000-0000000000b1', 2, '00000000-0000-0000-0000-000000000002', 'wrong-key-aaaaa', repeat('d', 60));
    raise exception 'FAIL: chat key sealed to a key that isn''t the member''s';
  exception when insufficient_privilege then null; end;
  begin insert into public.chat_keys (conv, version, user_id, key_id, sealed) values ('p:20000000-0000-0000-0000-0000000000b2', 1, '00000000-0000-0000-0000-000000000002', 'stu2-key-aaaaaa', repeat('d', 60));
    raise exception 'FAIL: student added a key to a classmate''s private chat';
  exception when insufficient_privilege then null; end;
  delete from public.chat_keys;
  update public.chat_keys set sealed = repeat('z', 60);
  if (select count(*) from public.chat_keys where sealed like 'a%') <> 1 then raise exception 'FAIL: a sealed key was changed or removed'; end if;
  if (select count(*) from public.chat_keys) <> 1 then raise exception 'FAIL: student sees others'' sealed keys'; end if;
  if exists (select 1 from public.chat_key_state('c:10000000-0000-0000-0000-0000000000b1') where not has_current) then raise exception 'FAIL: everyone should have version 1'; end if;
  if exists (select 1 from public.my_chat_key_todo()) then raise exception 'FAIL: nothing should need sharing'; end if;
end $$;
-- Someone outside the class sees nothing.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'teacher@a.com');
do $$ begin
  if (select count(*) from public.chat_keys) + (select count(*) from public.user_keys) <> 0 then raise exception 'FAIL: outsider sees keys'; end if;
  begin perform public.chat_key_state('c:10000000-0000-0000-0000-0000000000b1'); raise exception 'FAIL: outsider read a chat''s key state';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
-- The teacher sets up encryption again on a new computer: their copy must be shared again.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
update public.user_keys set key_id = 'tchb-key-bbbbbb', public_key = repeat('S', 120) where user_id = auth.uid();
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if not exists (select 1 from public.my_chat_key_todo() where conv = 'c:10000000-0000-0000-0000-0000000000b1') then raise exception 'FAIL: new teacher key not noticed'; end if;
end $$;
-- A student leaves the class: the next message must use a new key version.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'teacher@b.com');
update public.roster set removed = true where id = '20000000-0000-0000-0000-0000000000b2';
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', 'stu1@x.com');
do $$ begin
  if not exists (select 1 from public.chat_key_state('c:10000000-0000-0000-0000-0000000000b1') where not is_member and user_id = '00000000-0000-0000-0000-000000000002')
    then raise exception 'FAIL: a member who left still looks current'; end if;
end $$;
select 'ENCRYPTION KEY CHECKS PASSED' as result;
