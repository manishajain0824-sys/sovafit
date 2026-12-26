import { useEffect, useState, type ComponentProps } from 'react';
import { Modal as NativeModal, Platform } from 'react-native';
import { openSheets } from '@/lib/open-sheets';
import { modalClosed, modalOpened } from '@/theme/restart-safety';

/**
 * React Native's Modal, counting the ones open: Android's automatic theme restart (theme/restart-safety.ts) waits
 * while any sheet or dialog is open, so nothing typed in it is lost. It can also be put aside for a while
 * (lib/open-sheets.ts). Otherwise exactly RN's Modal (iOS included).
 * Every screen imports Modal from here (theme-restart-safety.test.ts checks).
 */
export function Modal(props: ComponentProps<typeof NativeModal>) {
  const open = props.visible !== false;
  useEffect(() => {
    if (!open) return;
    modalOpened();
    return modalClosed;
  }, [open]);
  const [aside, setAside] = useState<{ gone: () => void } | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = openSheets.open((gone) => setAside(gone && { gone }));
    return () => {
      close();
      setAside(null);
    };
  }, [open]);
  // iOS calls onDismiss once the sheet has gone; Android has no such callback, and nothing there needs the wait.
  useEffect(() => {
    if (aside && Platform.OS !== 'ios') aside.gone();
  }, [aside]);
  if (!aside) return <NativeModal {...props} />;
  const onDismiss: typeof props.onDismiss = (...e) => {
    aside.gone();
    props.onDismiss?.(...e);
  };
  return <NativeModal {...props} visible={false} onDismiss={onDismiss} />;
}

/** RN's own Modal, for a page above every sheet that isn't one of them (consent/agreement-cover.tsx, Android). */
export const PageAboveSheets = NativeModal;
