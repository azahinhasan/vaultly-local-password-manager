import { Button, T } from "@/components/Bento";
import { GAP, PAGE, RADIUS } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { parseTotp } from "@/utils/totp";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Scanned = NonNullable<ReturnType<typeof parseTotp>>;

/**
 * Full-screen camera that reads a site's 2FA QR code. Nothing is stored or sent
 * here: the parsed key goes to onScanned and the screen closes.
 */
export function TotpScanner({ visible, onScanned, onClose }: { visible: boolean; onScanned: (t: Scanned) => void; onClose: () => void }) {
  const colors = useThemeColors();
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState("");
  const done = useRef(false);

  const handleScan = ({ data }: { data: string }) => {
    if (done.current) return; // the camera keeps firing while the modal closes
    const parsed = parseTotp(data);
    if (!parsed) return setMessage("That QR code isn't a 2FA setup code. Point at the one the site shows for authenticator apps.");
    done.current = true;
    onScanned(parsed);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      onShow={() => {
        done.current = false;
        setMessage("");
      }}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
        <T type="title">Scan the 2FA QR code</T>
        {!permission ? null : permission.granted ? (
          <View style={[styles.frame, { backgroundColor: colors.surface }]}>
            {visible && (
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={handleScan} />
            )}
          </View>
        ) : (
          <View style={styles.ask}>
            <T>
              Vaultly needs the camera only to read the QR code. Nothing is recorded or sent anywhere.
            </T>
            {permission.canAskAgain ? (
              <Button label="Allow camera" onPress={requestPermission} />
            ) : (
              <Button label="Open settings" onPress={() => Linking.openSettings()} />
            )}
          </View>
        )}
        {!!message && <T color="danger" accessibilityRole="alert">{message}</T>}
        <T type="caption" color="muted">
          No QR code? Close this and choose &quot;Enter key&quot; to type the setup key instead.
        </T>
        <Button label="Close" kind="chip" onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: PAGE, gap: GAP + 4 },
  frame: { flex: 1, borderRadius: RADIUS.tile, overflow: "hidden" },
  ask: { flex: 1, justifyContent: "center", gap: PAGE },
});
