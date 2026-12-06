'use server';

import { revalidatePath } from 'next/cache';
import { DOCUMENT_MAX_BYTES, codeForMessage, validateDocumentName, type ErrorCode } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Documents a coach keeps for a client. The browser uploads the file to the private client-documents bucket first
// (storage policies let only the workspace's coach write, for a current client), then createDocument records it.
// The workspace always comes from requireCoach(). Files are removed through the Storage API, never by SQL.

export type DocumentOutcome = { ok: true; warning?: string } | (ActionFailure & { warning?: string });

const BUCKET = 'client-documents';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPES: Record<string, string> = { pdf: 'application/pdf', webp: 'image/webp', jpg: 'image/jpeg' };
const refresh = () => revalidatePath('/clients/[clientId]', 'layout');
const UUID_SRC = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** A new upload's exact shape: `<this workspace>/<this client>/<random uuid>.<pdf|webp|jpg>`, nothing else. */
function isNewUploadPath(path: unknown, workspaceId: string, clientId: unknown): boolean {
  if (typeof path !== 'string' || typeof clientId !== 'string' || !UUID.test(clientId) || !UUID.test(workspaceId)) return false;
  return new RegExp(`^${workspaceId}/${clientId}/${UUID_SRC}\\.(pdf|webp|jpg)$`, 'i').test(path);
}

/** Does a document record (any the caller can see) point at this file? On a read error, assume yes (keep the file). */
async function referenced(supabase: Awaited<ReturnType<typeof createServerSupabase>>, path: string): Promise<boolean> {
  const { data, error } = await supabase.from('client_documents').select('id').eq('storage_path', path).limit(1);
  return Boolean(error) || (data ?? []).length > 0;
}

export type NewDocument = { id: string; clientId: string; name: string; path: string; contentType: string; sizeBytes: number; shared: boolean };

export async function createDocument(input: NewDocument): Promise<DocumentOutcome> {
  const { workspaceId } = await requireCoach();
  const { id, clientId, path, contentType, sizeBytes, shared } = input;
  const prefix = `${workspaceId}/${clientId}/`;
  const ext = typeof path === 'string' ? path.split('.').pop() ?? '' : '';
  const strictPath = isNewUploadPath(path, workspaceId, clientId);
  const valid =
    typeof id === 'string' &&
    UUID.test(id) &&
    strictPath &&
    TYPES[ext] === contentType &&
    Number.isInteger(sizeBytes) &&
    sizeBytes > 0 &&
    sizeBytes <= DOCUMENT_MAX_BYTES &&
    typeof shared === 'boolean';
  const supabase = await createServerSupabase();
  const takeBack = async (code: ErrorCode): Promise<DocumentOutcome> => {
    const failed = fail(code, 'action:documents.createDocument');
    // The file was uploaded for a record that wasn't made: remove it. Only a path of the exact new-upload shape for
    // this client, and only when no document points at it, so a forged path can't delete another document's file.
    if (strictPath && !(await referenced(supabase, path))) {
      const removed = await supabase.storage.from(BUCKET).remove([path]);
      if (removed.error) return { ...failed, warning: 'The uploaded file could not be removed.' };
    }
    return failed;
  };
  if (!valid) return takeBack('document_invalid');
  const name = validateDocumentName(String(input.name ?? ''));
  if (!name.ok) return takeBack(codeForMessage(name.error, 'field_format'));

  // Trust what Storage holds, not what the browser said: the size and type must match the uploaded object.
  const fileName = path.slice(prefix.length);
  const listed = await supabase.storage.from(BUCKET).list(`${workspaceId}/${clientId}`, { search: fileName, limit: 1 });
  if (listed.error) return failFor(listed.error, 'document_save_failed', 'action:documents.createDocument');
  const stored = listed.data.find((o) => o.name === fileName);
  const meta = (stored?.metadata ?? {}) as { size?: unknown; mimetype?: unknown };
  if (!stored || meta.size !== sizeBytes || meta.mimetype !== contentType) {
    return takeBack('document_upload_mismatch');
  }

  const { error } = await supabase.from('client_documents').insert({
    id,
    workspace_id: workspaceId,
    client_id: clientId,
    name: name.value,
    storage_path: path,
    content_type: contentType,
    size_bytes: sizeBytes,
    shared_with_client: shared,
  });
  if (error) return takeBack(error.code === '42501' ? 'document_client_removed' : 'document_save_failed');
  refresh();
  return { ok: true };
}

const LINK_FOR_S = 300;

/** A short-lived link (5 minutes) to open one document, made when the coach asks for it. */
export async function documentLink(id: string): Promise<{ ok: true; url: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(id)) return fail('request_invalid', 'action:documents.documentLink');
  const supabase = await createServerSupabase();
  const row = await supabase.from('client_documents').select('storage_path').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  if (row.error) return failFor(row.error, 'document_open_failed', 'action:documents.documentLink');
  if (!row.data) return fail('document_gone', 'action:documents.documentLink');
  const signed = await supabase.storage.from(BUCKET).createSignedUrl(row.data.storage_path, LINK_FOR_S);
  if (signed.error) return failFor(signed.error, 'document_open_failed', 'action:documents.documentLink');
  return { ok: true, url: signed.data.signedUrl };
}

export async function renameDocument(id: string, name: string): Promise<DocumentOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(id) || typeof name !== 'string') return fail('request_invalid', 'action:documents.renameDocument');
  const checked = validateDocumentName(name);
  if (!checked.ok) return fail(codeForMessage(checked.error, 'field_format'), 'action:documents.renameDocument');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_documents').update({ name: checked.value }).eq('id', id).eq('workspace_id', workspaceId).select('id');
  if (error || data.length === 0) return fail('document_rename_failed', 'action:documents.renameDocument');
  refresh();
  return { ok: true };
}

export async function setDocumentShared(id: string, shared: boolean): Promise<DocumentOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(id) || typeof shared !== 'boolean') return fail('request_invalid', 'action:documents.setDocumentShared');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('client_documents')
    .update({ shared_with_client: shared })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id');
  // 42501: a removed client's document can only be unshared, never shared again.
  if (error?.code === '42501') return fail('document_share_client_removed', 'action:documents.setDocumentShared');
  if (error || data.length === 0) return fail('document_share_failed', 'action:documents.setDocumentShared');
  refresh();
  return { ok: true };
}

export async function deleteDocument(id: string): Promise<DocumentOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(id)) return fail('request_invalid', 'action:documents.deleteDocument');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_documents').delete().eq('id', id).eq('workspace_id', workspaceId).select('storage_path');
  if (error) return failFor(error, 'document_delete_failed', 'action:documents.deleteDocument');
  if (data.length === 0) return fail('document_already_gone', 'action:documents.deleteDocument');
  refresh();
  const removed = await supabase.storage.from(BUCKET).remove([data[0]!.storage_path]);
  return removed.error ? { ok: true, warning: 'The document is deleted, but its file could not be removed.' } : { ok: true };
}
