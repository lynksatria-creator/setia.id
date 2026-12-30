ALTER TABLE gifts
  ADD COLUMN IF NOT EXISTS speech_state TEXT NOT NULL DEFAULT 'played'
    CHECK (speech_state IN ('queued', 'speaking', 'played'));

ALTER TABLE queue_items
  ADD COLUMN IF NOT EXISTS gift_id TEXT REFERENCES gifts(id) ON DELETE SET NULL;

WITH candidates AS (
  SELECT q.id AS queue_id, g.id AS gift_id,
         row_number() OVER (
           PARTITION BY q.id
           ORDER BY abs(extract(epoch FROM (q.created_at - g.created_at))), g.id
         ) AS queue_rank,
         row_number() OVER (
           PARTITION BY g.id
           ORDER BY abs(extract(epoch FROM (q.created_at - g.created_at))), q.id
         ) AS gift_rank
  FROM queue_items q
  JOIN gifts g
    ON g.account_id = q.account_id
   AND g.gifter = q.gifter
   AND g.gift = q.gift
   AND g.amount = q.amount
   AND abs(extract(epoch FROM (q.created_at - g.created_at))) <= 10
  WHERE q.gift_id IS NULL
    AND q.state IN ('queued', 'speaking')
)
UPDATE queue_items q
SET gift_id = candidates.gift_id
FROM candidates
WHERE q.id = candidates.queue_id
  AND candidates.queue_rank = 1
  AND candidates.gift_rank = 1;

UPDATE gifts g
SET speech_state = 'queued'
FROM queue_items q
WHERE q.gift_id = g.id
  AND q.state IN ('queued', 'speaking');
