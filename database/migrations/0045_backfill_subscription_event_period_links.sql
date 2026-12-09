-- Repair the event-period links omitted by 0044's data-modifying CTE.
-- These are committed period and event rows from the previously applied migration.
DO $migration$
DECLARE
  candidate record;
BEGIN
  SELECT period.id AS period_id, period.source_event_id AS event_id
    INTO candidate
  FROM public.customer_subscription_periods period
  LEFT JOIN public.customer_subscription_events event ON event.id=period.source_event_id
  WHERE period.source_event_id IS NOT NULL AND event.id IS NULL
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0045 cannot backfill event-period links: period % references missing event %',
      candidate.period_id, candidate.event_id;
  END IF;

  SELECT period.id AS period_id, period.source_event_id AS event_id,
         period.customer_id AS period_customer_id, event.customer_id AS event_customer_id,
         period.plan_key AS period_plan_key, event.plan_key AS event_plan_key
    INTO candidate
  FROM public.customer_subscription_periods period
  JOIN public.customer_subscription_events event ON event.id=period.source_event_id
  WHERE period.source_event_id IS NOT NULL
    AND (period.customer_id IS DISTINCT FROM event.customer_id
      OR period.plan_key IS DISTINCT FROM event.plan_key)
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0045 cannot backfill event-period links: period % and event % have different customer or plan identities (period customer/plan %/%, event customer/plan %/%)',
      candidate.period_id, candidate.event_id, candidate.period_customer_id,
      candidate.period_plan_key, candidate.event_customer_id, candidate.event_plan_key;
  END IF;

  SELECT period.source_event_id AS event_id, array_agg(period.id ORDER BY period.id) AS period_ids
    INTO candidate
  FROM public.customer_subscription_periods period
  WHERE period.source_event_id IS NOT NULL
  GROUP BY period.source_event_id
  HAVING count(*) > 1
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0045 cannot backfill event-period links: event % is associated with multiple periods %',
      candidate.event_id, candidate.period_ids;
  END IF;

  SELECT period.source_event_id AS event_id, period.id AS expected_period_id,
         link.period_id AS linked_period_id
    INTO candidate
  FROM public.customer_subscription_periods period
  JOIN public.customer_subscription_event_period_links link
    ON link.event_id=period.source_event_id
  WHERE period.source_event_id IS NOT NULL
    AND (link.period_id,link.customer_id,link.plan_key)
        IS DISTINCT FROM (period.id,period.customer_id,period.plan_key)
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0045 cannot backfill event-period links: existing link for event % points to period %, expected period % with the same customer and plan',
      candidate.event_id, candidate.linked_period_id, candidate.expected_period_id;
  END IF;
END;
$migration$;

-- Read committed rows directly. Do not join a data-modifying CTE's RETURNING
-- rows back to this table: PostgreSQL shares one statement snapshot among CTEs.
INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
SELECT period.source_event_id,period.id,period.customer_id,period.plan_key
FROM public.customer_subscription_periods period
JOIN public.customer_subscription_events event
  ON event.id=period.source_event_id
 AND event.customer_id=period.customer_id
 AND event.plan_key=period.plan_key
WHERE period.source_event_id IS NOT NULL
ON CONFLICT (event_id) DO NOTHING;

-- Catch a conflicting link that may have appeared after the preflight checks.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.customer_subscription_periods period
    LEFT JOIN public.customer_subscription_event_period_links link
      ON link.event_id=period.source_event_id
    WHERE period.source_event_id IS NOT NULL
      AND (link.event_id IS NULL
        OR (link.period_id,link.customer_id,link.plan_key)
           IS DISTINCT FROM (period.id,period.customer_id,period.plan_key))
  ) THEN
    RAISE EXCEPTION '0045 event-period link verification failed: a source event is missing a matching link';
  END IF;
END;
$migration$;
