export function buildIndexMigration() {
  return {
    disableDdlTransaction: false,
    batchedBackgroundMigration: false,
    up: [
      'CREATE INDEX idx_merge_requests_project_state ON merge_requests (project_id, state_id);',
      'UPDATE merge_requests SET state_id = 1 WHERE state_id IS NULL;',
    ],
    down: [],
  };
}
