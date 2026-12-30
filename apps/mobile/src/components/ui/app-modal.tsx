import { useEffect, useState, type ComponentProps } from 'react';
import { Modal as NativeModal, Platform, View } from 'react-native';
import { openSheets } from '@/lib/open-sheets';
import { modalClosed, modalOpened } from '@/theme/restart-safety';

/**
 * React Native's Modal, counting the ones open: Android's automatic theme restart (theme/restart-safety.ts) waits
 * while any sheet or dialog is open, so nothing typed in it is lost. It can also be put aside for a while
 * (lib/open-sheets.ts). Otherwise exactly RN's Modal (iOS included).
 * Every screen imports Modal from here (theme-restart-safety.test.ts checks).
 */
type ModalProps = ComponentProps<typeof NativeModal> & {
  /** Keep a real full-screen pop-up on iOS (see iosPresentationStyle). Not passed on to React Native. */
  realFullScreen?: boolean;
};

/**
 * iOS: a full-screen pop-up (presentationStyle 'fullScreen' or unset) is shown as 'overFullScreen' instead. With
 * 'fullScreen' UIKit takes the app's root view out of the window, and a Light/Dark switch while it is open never
 * reaches JS (React Native only hears it from the root view), so useTheme() and the status bar stay on the old
 * scheme until it closes. 'overFullScreen' looks the same but keeps the root view in the window. Sheets, transparent
 * modals and Android are left as they are. `realFullScreen` opts out: iPhone lets only a real full-screen pop-up set the
 * status-bar clock colour, so a pop-up that needs that (ui/dark-viewer.tsx, always dark) keeps 'fullScreen'.
 */
export function iosPresentationStyle(os: string, props: Pick<ModalProps, 'presentationStyle' | 'transparent' | 'realFullScreen'>): ModalProps['presentationStyle'] {
  const style = props.presentationStyle;
  if (os !== 'ios' || props.transparent || props.realFullScreen) return style;
  return style === undefined || style === 'fullScreen' ? 'overFullScreen' : style;
}

export function Modal({ realFullScreen, ...props }: ModalProps) {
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
  const presentationStyle = iosPresentationStyle(Platform.OS, { ...props, realFullScreen });
  // Over the screen, the page behind stays in the view tree (RN's Modal sets no accessibilityViewIsModal itself),
  // so VoiceOver is kept inside the pop-up. flex:1 keeps the layout exactly as before.
  const overScreen = presentationStyle === 'overFullScreen' && props.presentationStyle !== 'overFullScreen' && !props.transparent;
  const children = overScreen ? (
    <View style={{ flex: 1 }} accessibilityViewIsModal>
      {props.children}
    </View>
  ) : (
    props.children
  );
  const shown = { ...props, presentationStyle };
  if (!aside) return <NativeModal {...shown}>{children}</NativeModal>;
  const onDismiss: typeof props.onDismiss = (...e) => {
    aside.gone();
    props.onDismiss?.(...e);
  };
  return (
    <NativeModal {...shown} visible={false} onDismiss={onDismiss}>
      {children}
    </NativeModal>
  );
}

/** RN's own Modal, for a page above every sheet that isn't one of them (consent/agreement-cover.tsx, Android). */
export const PageAboveSheets = NativeModal;
