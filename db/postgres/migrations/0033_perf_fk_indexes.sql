-- 0033: indexes for the remaining hot FK paths.
--
-- material_order_items and delivery_jobs are joined per order on the
-- material-orders list; project_documents and notaris_consultations are
-- filtered per project / per caller on every list call. Each of these was a
-- sequential scan behind an otherwise batched handler.

CREATE INDEX IF NOT EXISTS material_order_items_order_id_idx
    ON material_order_items (order_id, id);

CREATE INDEX IF NOT EXISTS delivery_jobs_order_id_idx
    ON delivery_jobs (order_id);

CREATE INDEX IF NOT EXISTS delivery_jobs_quote_id_idx
    ON delivery_jobs (quote_id);

CREATE INDEX IF NOT EXISTS project_documents_project_id_idx
    ON project_documents (project_id, id);

CREATE INDEX IF NOT EXISTS notaris_consultations_user_schedule_idx
    ON notaris_consultations (user_id, schedule_date, id);

CREATE INDEX IF NOT EXISTS notaris_consultations_notaris_idx
    ON notaris_consultations (notaris_id);
