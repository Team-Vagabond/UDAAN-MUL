-- Mul v4: approved outlook messages. Additive and safe to re-run.
create table if not exists outlook_alerts (
  id             uuid primary key default gen_random_uuid(),
  sensor_id      text not null references sensors(id) on delete cascade,
  as_of          date not null,
  level          text not null check (level in ('medium','high')),
  climate_points integer not null,
  flow_points    integer,
  reasons        jsonb not null,
  body_ne        text not null check (char_length(body_ne) between 20 and 600),
  body_en        text not null,
  dhm_note       text not null,
  approved_by    text not null,
  approved_at    timestamptz not null default now(),
  -- the database itself cannot claim a message was really sent
  status         text not null default 'simulated' check (status = 'simulated'),
  unique (sensor_id, as_of)
);
create index if not exists outlook_alerts_time_idx on outlook_alerts (approved_at desc);

alter table outlook_alerts enable row level security;
drop policy if exists "r_outlook_alerts" on outlook_alerts;
create policy "r_outlook_alerts" on outlook_alerts for select using (true);
grant all privileges on outlook_alerts to service_role;
grant select on outlook_alerts to anon, authenticated;
