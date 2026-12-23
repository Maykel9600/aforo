CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- El margen no puede ser una columna generada (timestamptz + interval no es inmutable),
-- así que lo calcula un trigger que ignora cualquier valor recibido.
CREATE FUNCTION set_occupancy_blocked() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public AS $$
BEGIN
  IF isempty(NEW.during) OR upper_inf(NEW.during) OR lower_inf(NEW.during) THEN
    NEW.blocked := NEW.during; -- lo rechazará occupancies_during_shape
  ELSE
    NEW.blocked := tstzrange(
      lower(NEW.during), upper(NEW.during) + make_interval(mins => NEW.buffer_minutes), '[)');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER occupancies_set_blocked BEFORE INSERT OR UPDATE ON occupancies
  FOR EACH ROW EXECUTE FUNCTION set_occupancy_blocked();
--> statement-breakpoint
-- La garantía contra el double-booking.
ALTER TABLE occupancies ADD CONSTRAINT occupancies_no_overlap
  EXCLUDE USING gist (space_id WITH =, blocked WITH &&) WHERE (status = 'active');
--> statement-breakpoint
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','venues','spaces','events','bookings','waitlist_entries'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t || '_set_updated_at', t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION check_venue_timezone() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'Zona horaria desconocida: %', NEW.timezone USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER venues_check_timezone BEFORE INSERT OR UPDATE OF timezone ON venues
  FOR EACH ROW EXECUTE FUNCTION check_venue_timezone();
--> statement-breakpoint
-- Rol de ejecución con el mínimo privilegio. Su contraseña la asigna migrate.ts.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aforo_app') THEN
    CREATE ROLE aforo_app NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO aforo_app;
--> statement-breakpoint
-- Permisos explícitos: una tabla nueva es inaccesible hasta que una migración la autorice.
GRANT SELECT, INSERT, UPDATE ON
  users, auth_sessions, venues, venue_memberships, opening_hours, spaces, equipment,
  space_equipment, occupancies, events, bookings, waitlist_entries, idempotency_keys
TO aforo_app;
--> statement-breakpoint
GRANT DELETE ON
  auth_sessions, venue_memberships, opening_hours, space_equipment, idempotency_keys
TO aforo_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_log TO aforo_app;
