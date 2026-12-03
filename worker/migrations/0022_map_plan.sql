-- Additive: old app bundles and organizer clients keep their existing map fields.
ALTER TABLE festivals ADD COLUMN map_plan TEXT;
