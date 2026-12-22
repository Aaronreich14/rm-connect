-- R&M CONNECT · Migration 19: Löschfrist für Standortdaten der Stempelungen
--
-- Laut Lösch- und Aufbewahrungskonzept werden GPS-Rohdaten höchstens 3 Monate
-- gespeichert. Die Stempelung selbst (Zeitpunkt, Art) bleibt für die
-- Arbeitszeitnachweise erhalten; nur Breite, Länge und Genauigkeit werden geleert.
-- Aufruf täglich per pg_cron: select tm.purge_old_locations();

create or replace function tm.tg_event_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Stempelungen können nicht gelöscht werden' using errcode = '42501';
  end if;
  -- Löschjob: darf ausschließlich die Standortspalten leeren
  if current_setting('tm.purge_location', true) = 'on'
     and new.latitude is null and new.longitude is null and new.accuracy_m is null
     and (new.employee_id, new.kind, new.occurred_at, new.source, new.created_at, new.created_by,
          new.cancelled_at, new.cancel_correction)
         is not distinct from
         (old.employee_id, old.kind, old.occurred_at, old.source, old.created_at, old.created_by,
          old.cancelled_at, old.cancel_correction) then
    return new;
  end if;
  if (new.employee_id, new.kind, new.occurred_at, new.source, new.latitude, new.longitude, new.accuracy_m, new.created_at, new.created_by)
     is distinct from
     (old.employee_id, old.kind, old.occurred_at, old.source, old.latitude, old.longitude, old.accuracy_m, old.created_at, old.created_by)
     or old.cancelled_at is not null
     or new.cancel_correction is null then
    raise exception 'Stempelungen können nur über eine freigegebene Korrektur storniert werden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function tm.purge_old_locations(p_months integer default 3)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  if p_months < 1 then
    raise exception 'Mindestens 1 Monat.' using errcode = 'P0001';
  end if;
  perform set_config('tm.purge_location', 'on', true);
  update tm.time_event set latitude = null, longitude = null, accuracy_m = null
  where occurred_at < now() - make_interval(months => p_months)
    and (latitude is not null or accuracy_m is not null);
  get diagnostics n = row_count;
  perform set_config('tm.purge_location', 'off', true);
  return n;
end;
$$;
revoke execute on function tm.purge_old_locations(integer) from public;
grant execute on function tm.purge_old_locations(integer) to service_role;
