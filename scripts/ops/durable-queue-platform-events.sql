-- Acknowledge one batch only when platform_events is the chosen destination.
-- See docs/operations/durable-queue-cutover.md before using this command.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('szl.expected_database', :'expected_database', true) AS expected_database,
       set_config('szl.queue_name', :'queue_name', true) AS queue_name,
       set_config('szl.event_scope', :'event_scope', true) AS event_scope,
       set_config('szl.destination', :'destination', true) AS destination \gset
DO $publish$
DECLARE
  selected_queue text := current_setting('szl.queue_name');
  event record;
  event_id uuid;
  projection jsonb;
  level public.event_severity;
  delivered integer := 0;
  replayed integer := 0;
BEGIN
  IF current_setting('szl.destination') <> 'platform_events'
     OR current_setting('szl.event_scope') <> 'platform_only'
     OR current_setting('szl.expected_database') <> current_database()
     OR selected_queue !~ '[^[:space:]]' OR pg_is_in_recovery() THEN
    RAISE EXCEPTION 'HOLD: verify primary, expected_database, queue_name, event_scope and destination';
  END IF;

  -- The sink and source share one transaction. Never take another publisher's
  -- claim, even an expired one. A lost connection rolls back both writes.
  FOR event IN
    SELECT o.id, o.job_id, o.lease_epoch, o.event_type, o.payload, o.created_at
    FROM public.job_outbox o JOIN public.durable_jobs j ON j.job_id = o.job_id
    WHERE j.queue = selected_queue AND o.published_at IS NULL
      AND o.publish_claim IS NULL AND o.publish_claimed_at IS NULL
    ORDER BY o.id LIMIT 50 FOR UPDATE OF o SKIP LOCKED FOR SHARE OF j SKIP LOCKED
  LOOP
    IF event.lease_epoch <= 0 OR event.event_type NOT IN ('completed', 'retry', 'dead_letter')
       OR NOT EXISTS (
         SELECT FROM public.job_runs r
         WHERE r.job_id = event.job_id AND r.lease_epoch = event.lease_epoch
           AND r.completed_at IS NOT NULL
           AND r.status = CASE WHEN event.event_type = 'completed' THEN 'completed' ELSE 'failed' END
           AND event.payload = jsonb_build_object('run_id', r.id)
         FOR SHARE OF r
       ) THEN
      RAISE EXCEPTION 'HOLD: unverified queue outcome at outbox id %', event.id;
    END IF;

    -- Stable tuple identity. Exclude mutable claim state and the raw job name.
    event_id := left(encode(sha256(convert_to(jsonb_build_array(
      'forge.job-outbox.v1', event.job_id, event.lease_epoch, event.event_type
    )::text, 'UTF8')), 'hex'), 32)::uuid;
    -- This is a platform-wide stream. Bind the outcome without exposing
    -- a job name, run number, input, queue name or handler diagnostics.
    projection := jsonb_build_object(
      'event_type', event.event_type,
      'outcome_ref', encode(sha256(convert_to(jsonb_build_array(
        event.job_id, event.lease_epoch, event.event_type, event.payload->'run_id'
      )::text, 'UTF8')), 'hex')
    );
    level := CASE event.event_type
      WHEN 'dead_letter' THEN 'high' WHEN 'retry' THEN 'medium' ELSE 'info' END;

    INSERT INTO public.platform_events
      (id, entity_type, action, source_app, severity, payload, "timestamp")
    VALUES (event_id, 'durable_job', 'updated', 'forge-runtime', level, projection, event.created_at)
    ON CONFLICT (id) DO NOTHING;
    IF NOT FOUND THEN
      replayed := replayed + 1;
    END IF;

    -- A conflicting UUID alone is never evidence of successful publication.
    PERFORM 1 FROM public.platform_events e
    WHERE e.id = event_id AND e.entity_type = 'durable_job'
      AND e.action = 'updated' AND e.source_app = 'forge-runtime'
      AND e.actor_id IS NULL AND e.trace_id IS NULL
      AND e.severity = level AND e.payload = projection AND e."timestamp" = event.created_at
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'HOLD: conflicting platform event at outbox id %', event.id;
    END IF;

    UPDATE public.job_outbox
    SET published_at = clock_timestamp(), publish_attempts = publish_attempts + 1
    WHERE id = event.id AND published_at IS NULL
      AND publish_claim IS NULL AND publish_claimed_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'HOLD: acknowledgement failed at outbox id %', event.id;
    END IF;
    delivered := delivered + 1;
  END LOOP;
  PERFORM set_config('szl.acknowledged', delivered::text, true);
  PERFORM set_config('szl.replayed', replayed::text, true);
END;
$publish$;
SELECT current_setting('szl.acknowledged') AS acknowledged,
       current_setting('szl.replayed') AS replayed \gset
COMMIT;
SELECT current_database() AS database_name, :'queue_name' AS queue_name,
       :'acknowledged'::integer AS acknowledged, :'replayed'::integer AS replayed;
