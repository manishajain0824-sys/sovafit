/**
 * Whether the coach's scan form offers a printout upload (add, replace, remove). Off: the head coach decided "No print
 * out for now" (5 Dec 2026), so a coach only types the numbers, as on the client app's form. Printouts already saved
 * still show wherever they did (scan history, documents, metric detail, the app); nothing on the server changed.
 * The upload code (compress.ts, the upload in scan-dialog.tsx, the server's checks) stays, so turning this back on
 * brings the control back.
 */
export const SCAN_PRINTOUT_UPLOAD: boolean = false;
