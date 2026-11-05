-- Labeled dataset for the probe: every confirmed Slack expense, the category the
-- model predicted, and the category the user confirmed, plus the active categories.
--
--   psql "$PROBE_DATABASE_URL" -At -f export.sql > data/dataset.json
select json_build_object(
  'exported_at', now(),
  'categories', (
    select json_agg(json_build_object(
      'name', c.name, 'description', c.description, 'created_at', c.created_at::date
    ) order by c.name)
    from category c
    where c.active
  ),
  'items', (
    select json_agg(json_build_object(
      'id', left(e.id::text, 8), 'received_at', i.received_at, 'sender', i.user_id, 'text', i.text,
      'amount', x.amount, 'merchant', x.merchant, 'note', x.note,
      'predicted', p.name, 'final', f.name, 'confidence', e.confidence, 'model', e.model
    ) order by i.received_at)
    from categorization_event e
    join inbound_message i on i.id = e.inbound_message_id
    join expense x on x.id = e.expense_id
    join category p on p.id = e.predicted_category_id
    join category f on f.id = e.final_category_id
  )
) as dataset;
