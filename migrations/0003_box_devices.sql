-- The devices that loaded each box and when they last did, so the device handing a box off can tell when another
-- device opens it. Device IDs are random values each browser makes for itself; rows go with their box.

CREATE TABLE IF NOT EXISTS box_devices (
  box_id TEXT NOT NULL REFERENCES boxes (id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  last_seen_ms INTEGER NOT NULL,
  PRIMARY KEY (box_id, device)
);
