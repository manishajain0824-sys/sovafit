-- Coach assistant (Sova): what each answered model call used, so a saving can be measured.
--
-- Numbers only. Never a question, an answer, a name or an id of a person: no coach, client or workspace is stored, so
-- there is nothing here to delete with an account. question_id is a random id the website makes for each question, to
-- count the calls one question took; it is stored nowhere else. Kept 90 days.
--
-- Written only by the assistant-proxy (service role) through assistant_log_call(). Calls that were refused or never
-- answered are not here. This is not the money stop: assistant_spend (20261231260000_assistant_refunds.sql) is.

create table public.assistant_call_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  question_id uuid,
  -- Of its question. 2 first when the website opened the workout tools itself.
  call_no smallint not null check (call_no between 1 and 20),
  stop text not null check (stop in ('end_turn', 'tool_use', 'max_tokens', 'refusal', 'stop_sequence', 'pause_turn', 'other')),
  input_tokens integer not null check (input_tokens >= 0),
  cache_read_tokens integer not null check (cache_read_tokens >= 0),
  cache_write_tokens integer not null check (cache_write_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  micro_usd bigint not null check (micro_usd >= 0)
);
create index assistant_call_log_at_idx on public.assistant_call_log (at);
alter table public.assistant_call_log enable row level security;
revoke all on table public.assistant_call_log from public, anon, authenticated, service_role;
comment on table public.assistant_call_log is
  'Token counts and cost of each answered coach assistant call, 90 days, no text and no person. No direct access.';

create function public.assistant_log_call(
  p_question uuid, p_call_no integer, p_stop text, p_input integer, p_cache_read integer, p_cache_write integer, p_output integer, p_micro_usd bigint
) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.assistant_call_log (question_id, call_no, stop, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, micro_usd)
    values (p_question, p_call_no, p_stop, p_input, p_cache_read, p_cache_write, p_output, p_micro_usd);
  delete from public.assistant_call_log l where l.at < now() - interval '90 days';
end;
$$;
revoke execute on function public.assistant_log_call(uuid, integer, text, integer, integer, integer, integer, bigint) from public, anon, authenticated;
grant execute on function public.assistant_log_call(uuid, integer, text, integer, integer, integer, integer, bigint) to service_role;
comment on function public.assistant_log_call(uuid, integer, text, integer, integer, integer, integer, bigint) is
  'Writes one answered coach assistant call''s token counts and cost, never text (assistant-proxy only, service role).';
