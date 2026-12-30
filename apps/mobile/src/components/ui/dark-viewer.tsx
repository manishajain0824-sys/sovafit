import { useEffect, useState, type ReactNode } from 'react';
import { StatusBar } from 'expo-status-bar';
import type { ColorValue } from 'react-native';
import { Modal } from './app-modal';

/**
 * A full-screen viewer on a ground that is dark in Light too (a sticker or a photo), with a light clock and battery
 * while it is open. It is a real full-screen pop-up, not a transparent one: iPhone lets only that kind set the clock's
 * colour. The clock turns light once it is open (onShow), never before: iPhone keeps the colour it saw just before
 * opening until that changes. It stays a real full-screen pop-up (realFullScreen: app-modal.tsx would otherwise show it
 * over the screen) because only that kind sets the clock; it is always dark, so a live Light/Dark switch does not
 * matter to it. Closing it gives the screen behind its own colour back.
 */
export function DarkViewer({ visible, onClose, ground, fade = true, children }: { visible: boolean; onClose: () => void; ground: ColorValue; fade?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!visible) setShown(false);
  }, [visible]);
  return (
    <Modal
      visible={visible}
      presentationStyle="fullScreen"
      realFullScreen
      backdropColor={ground}
      animationType={fade ? 'fade' : 'none'}
      onRequestClose={onClose}
      onShow={() => {
        if (visible) setShown(true);
      }}
      supportedOrientations={['portrait', 'landscape']}
    >
      {visible && shown ? <StatusBar style="light" /> : null}
      {children}
    </Modal>
  );
}
