/**
 * Response body of `GET /api/health`.
 *
 * `schemaVersion` is the highest migration version applied to the local
 * database, which makes the migration runner observable through the API.
 */
export interface HealthResponse {
  status: 'ok';
  schemaVersion: number;
}
