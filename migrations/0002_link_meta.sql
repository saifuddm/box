-- Link previews and manual ordering for items

ALTER TABLE items ADD COLUMN link_meta TEXT;
ALTER TABLE items ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

-- Number each box's items 1..n, oldest first, so the existing order is kept.
UPDATE items SET position = (
  SELECT COUNT(*) FROM items AS earlier
  WHERE earlier.box_id = items.box_id
    AND (
      earlier.created_at < items.created_at
      OR (earlier.created_at = items.created_at AND earlier.rowid <= items.rowid)
    )
);

CREATE INDEX IF NOT EXISTS idx_items_box_position ON items (box_id, position);
