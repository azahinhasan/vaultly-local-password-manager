import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { parseTotp } from "@/utils/totp";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Linking, Modal, StyleSheet, Text, View } from "react-native";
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
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>Scan the 2FA QR code</Text>
        {!permission ? null : permission.granted ? (
          <View style={[styles.frame, { borderColor: colors.border }]}>
            {visible && (
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={handleScan} />
            )}
          </View>
        ) : (
          <View style={styles.ask}>
            <Text style={[styles.body, { color: colors.text }]}>
              Vaultly needs the camera only to read the QR code. Nothing is recorded or sent anywhere.
            </Text>
            {permission.canAskAgain ? (
              <NeoBrutalButton label="Allow camera" onPress={requestPermission} />
            ) : (
              <NeoBrutalButton label="Open settings" onPress={() => Linking.openSettings()} />
            )}
          </View>
        )}
        {!!message && <Text style={[styles.body, { color: colors.error }]}>{message}</Text>}
        <Text style={[styles.hint, { color: colors.subtext }]}>
          No QR code? Close this and choose &quot;Enter key&quot; to type the setup key instead.
        </Text>
        <NeoBrutalButton label="Close" variant="surface" onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 16 },
  title: { fontSize: 22, fontWeight: "900" },
  frame: { flex: 1, borderWidth: BORDER_WIDTH, borderRadius: RADIUS, overflow: "hidden" },
  ask: { flex: 1, justifyContent: "center", gap: 16 },
  body: { fontSize: 15, fontWeight: "600" },
  hint: { fontSize: 13, fontWeight: "600" },
});
