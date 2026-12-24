import type { ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import type { ColorValue } from 'react-native';
import { Modal } from './app-modal';

/**
 * A full-screen viewer on a ground that is dark in Light too (a sticker or a photo), with a light clock and battery
 * while it is open. It is a real full-screen pop-up, not a transparent one: iPhone lets only that kind set the clock's
 * colour. Closing it gives the screen behind its own colour back.
 */
export function DarkViewer({ visible, onClose, ground, fade = true, children }: { visible: boolean; onClose: () => void; ground: ColorValue; fade?: boolean; children: ReactNode }) {
  return (
    <Modal
      visible={visible}
      presentationStyle="fullScreen"
      backdropColor={ground}
      animationType={fade ? 'fade' : 'none'}
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      {visible ? <StatusBar style="light" /> : null}
      {children}
    </Modal>
  );
}
