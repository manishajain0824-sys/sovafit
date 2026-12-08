import { useEffect, type ComponentProps } from 'react';
import { Modal as NativeModal } from 'react-native';
import { modalClosed, modalOpened } from '@/theme/restart-safety';

/**
 * React Native's Modal, counting the ones open: Android's automatic theme restart (theme/restart-safety.ts) waits
 * while any sheet or dialog is open, so nothing typed in it is lost. Otherwise exactly RN's Modal (iOS included).
 * Every screen imports Modal from here (theme-restart-safety.test.ts checks).
 */
export function Modal(props: ComponentProps<typeof NativeModal>) {
  const open = props.visible !== false;
  useEffect(() => {
    if (!open) return;
    modalOpened();
    return modalClosed;
  }, [open]);
  return <NativeModal {...props} />;
}
