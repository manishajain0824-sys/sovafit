// A group admin's (or coach's) group picture from the phone: choose, shrink on the device (1600 px long edge plus a
// 320 px thumbnail, like every photo), upload both to group-chat-icons/{workspace}/{group}/{uuid}.{ext} and point the
// group at it (set_group_chat_icon). Remove = point it at nothing.
import * as ImagePicker from 'expo-image-picker';
import { groupIconPaths } from '@caltracker/shared';
import { compressPhoto } from './compress-photo';
import { supabase } from './supabase';

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg' } as const;

async function put(path: string, uri: string, contentType: string): Promise<void> {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from('group-chat-icons').upload(path, body, { contentType, upsert: false });
  if (error) throw new Error('Couldn’t upload the picture. Please try again.');
}

/** Choose, shrink, upload, save. False when the picker was cancelled. */
export async function chooseGroupIcon(workspaceId: string, groupId: string): Promise<boolean> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return false;
  const photo = await compressPhoto({ uri: asset.uri, width: asset.width, height: asset.height });
  const paths = groupIconPaths(workspaceId, groupId, photo.id, photo.ext);
  await put(paths.full, photo.fullUri, TYPES[photo.ext]);
  await put(paths.thumb, photo.thumbUri, TYPES[photo.ext]);
  const { error } = await supabase.rpc('set_group_chat_icon', { p_group_id: groupId, p_path: paths.full });
  if (error) throw new Error('Couldn’t save the picture. Please try again.');
  return true;
}

export async function removeGroupIcon(groupId: string): Promise<void> {
  const { error } = await supabase.rpc('set_group_chat_icon', { p_group_id: groupId, // The generated type says string; the function takes null to remove the picture.
    p_path: null as unknown as string });
  if (error) throw new Error('Couldn’t remove the picture. Please try again.');
}

export async function renameGroup(groupId: string, name: string): Promise<void> {
  const { error } = await supabase.rpc('rename_group_chat', { p_group_id: groupId, p_name: name });
  if (error) throw new Error(error.hint === 'bad_name' ? 'Name the group (up to 60 characters).' : 'Couldn’t rename the group. Please try again.');
}

/** An admin removes someone else's message (not a coach's). */
export async function removeGroupMessage(messageId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_group_message', { p_id: messageId });
  if (error) throw new Error('Couldn’t remove the message. Check your connection and try again.');
}
