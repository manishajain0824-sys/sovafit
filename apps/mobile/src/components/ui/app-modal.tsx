import { useEffect, type ComponentProps } from 'react';
import { Modal as NativeModal, Platform, View } from 'react-native';
import { modalClosed, modalOpened } from '@/theme/restart-safety';

/**
 * React Native's Modal, counting the ones open: Android's automatic theme restart (theme/restart-safety.ts) waits
 * while any sheet or dialog is open, so nothing typed in it is lost. Otherwise exactly RN's Modal (iOS included).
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
  const presentationStyle = iosPresentationStyle(Platform.OS, { ...props, realFullScreen });
  // Over the screen, the page behind stays in the view tree (RN's Modal sets no accessibilityViewIsModal itself),
  // so VoiceOver is kept inside the pop-up. flex:1 keeps the layout exactly as before.
  const overScreen = presentationStyle === 'overFullScreen' && props.presentationStyle !== 'overFullScreen' && !props.transparent;
  return (
    <NativeModal {...props} presentationStyle={presentationStyle}>
      {overScreen ? (
        <View style={{ flex: 1 }} accessibilityViewIsModal>
          {props.children}
        </View>
      ) : (
        props.children
      )}
    </NativeModal>
  );
}
