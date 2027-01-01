/**
 * "Photograph the label" on Create a food: asks for the camera, then opens the label camera, once however often it is
 * tapped. `asked` stays true while the label camera is open; the form sets it back to false when it is in front again.
 */
export async function openLabelCamera(asked: { current: boolean }, deps: { ask: () => Promise<{ granted: boolean }>; open: () => void; refused: () => void }): Promise<void> {
  if (asked.current) return;
  asked.current = true;
  const granted = await deps.ask().then(
    (p) => p.granted,
    () => false,
  );
  if (granted) return deps.open();
  asked.current = false;
  deps.refused();
}
