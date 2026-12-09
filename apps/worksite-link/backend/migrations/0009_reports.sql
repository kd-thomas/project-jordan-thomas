-- Anonymous hazard reports (when the company allows them) and linking
-- reports of the same hazard.
ALTER TABLE hazards ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hazards ADD COLUMN possible_duplicate_of TEXT REFERENCES hazards(id) ON DELETE SET NULL;
ALTER TABLE hazards ADD COLUMN duplicate_of TEXT REFERENCES hazards(id) ON DELETE SET NULL;
CREATE INDEX hazards_similar ON hazards (company_id, jobsite_id, category, created_at);
