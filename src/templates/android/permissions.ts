/**
 * Plain descriptions of common Android permissions, and how Android grants them.
 * "runtime": Android asks the user first (dangerous permissions).
 * "install": granted when the app is installed (normal permissions).
 * "special": the user turns it on in Settings (special app access).
 * Source: https://developer.android.com/reference/android/Manifest.permission
 * and https://developer.android.com/guide/topics/permissions/overview (checked 2026-12-09).
 */

export type PermissionKind = 'runtime' | 'install' | 'special';

export interface PermissionInfo {
  allows: string;
  kind: PermissionKind;
}

const ANDROID_PREFIX = 'android.permission.';

const CATALOG: Record<string, PermissionInfo> = {
  ACCESS_BACKGROUND_LOCATION: { allows: 'Read your location while the app is not open.', kind: 'runtime' },
  ACCESS_COARSE_LOCATION: { allows: 'Read your approximate location.', kind: 'runtime' },
  ACCESS_FINE_LOCATION: { allows: 'Read your exact location.', kind: 'runtime' },
  ACCESS_NETWORK_STATE: { allows: 'See whether the phone is online.', kind: 'install' },
  ACCESS_WIFI_STATE: { allows: 'See details of the Wi-Fi connection.', kind: 'install' },
  ACTIVITY_RECOGNITION: { allows: 'Read your physical activity, such as steps and walking.', kind: 'runtime' },
  BLUETOOTH: { allows: 'Connect to paired Bluetooth devices (Android 11 and older).', kind: 'install' },
  BLUETOOTH_ADMIN: { allows: 'Find and pair Bluetooth devices (Android 11 and older).', kind: 'install' },
  BLUETOOTH_ADVERTISE: { allows: 'Make the phone visible to nearby Bluetooth devices.', kind: 'runtime' },
  BLUETOOTH_CONNECT: { allows: 'Connect to paired Bluetooth devices.', kind: 'runtime' },
  BLUETOOTH_SCAN: { allows: 'Look for nearby Bluetooth devices.', kind: 'runtime' },
  BODY_SENSORS: { allows: 'Read body sensors, such as heart rate.', kind: 'runtime' },
  CALL_PHONE: { allows: 'Start phone calls.', kind: 'runtime' },
  CAMERA: { allows: 'Use the camera.', kind: 'runtime' },
  FOREGROUND_SERVICE: { allows: 'Keep working in the background with a visible notification.', kind: 'install' },
  INTERNET: { allows: 'Connect to the internet.', kind: 'install' },
  MANAGE_EXTERNAL_STORAGE: { allows: 'Read and change all files in shared storage.', kind: 'special' },
  NEARBY_WIFI_DEVICES: { allows: 'Find and connect to nearby devices over Wi-Fi.', kind: 'runtime' },
  NFC: { allows: 'Use NFC, for example to read tags.', kind: 'install' },
  PACKAGE_USAGE_STATS: { allows: 'See how often you use other apps.', kind: 'special' },
  POST_NOTIFICATIONS: { allows: 'Show notifications.', kind: 'runtime' },
  QUERY_ALL_PACKAGES: { allows: 'See the other apps installed on the phone.', kind: 'install' },
  READ_CALENDAR: { allows: 'Read your calendar events.', kind: 'runtime' },
  READ_CALL_LOG: { allows: 'Read your call history.', kind: 'runtime' },
  READ_CONTACTS: { allows: 'Read your contacts.', kind: 'runtime' },
  READ_EXTERNAL_STORAGE: { allows: 'Read files in shared storage.', kind: 'runtime' },
  READ_MEDIA_AUDIO: { allows: 'Read music and audio files.', kind: 'runtime' },
  READ_MEDIA_IMAGES: { allows: 'Read photos.', kind: 'runtime' },
  READ_MEDIA_VIDEO: { allows: 'Read videos.', kind: 'runtime' },
  READ_PHONE_STATE: { allows: 'Read the phone status, such as whether a call is active.', kind: 'runtime' },
  READ_SMS: { allows: 'Read your text messages.', kind: 'runtime' },
  RECEIVE_BOOT_COMPLETED: { allows: 'Start after the phone restarts.', kind: 'install' },
  RECEIVE_SMS: { allows: 'Receive text messages.', kind: 'runtime' },
  RECORD_AUDIO: { allows: 'Record sound with the microphone.', kind: 'runtime' },
  REQUEST_INSTALL_PACKAGES: { allows: 'Ask to install other apps.', kind: 'special' },
  SCHEDULE_EXACT_ALARM: { allows: 'Run at an exact time, such as an alarm.', kind: 'special' },
  SEND_SMS: { allows: 'Send text messages.', kind: 'runtime' },
  SYSTEM_ALERT_WINDOW: { allows: 'Show content on top of other apps.', kind: 'special' },
  USE_BIOMETRIC: { allows: 'Use the fingerprint or face unlock prompt.', kind: 'install' },
  VIBRATE: { allows: 'Make the phone vibrate.', kind: 'install' },
  WAKE_LOCK: { allows: 'Keep the phone awake while it works.', kind: 'install' },
  WRITE_CALENDAR: { allows: 'Add or change calendar events.', kind: 'runtime' },
  WRITE_CONTACTS: { allows: 'Add or change contacts.', kind: 'runtime' },
  WRITE_EXTERNAL_STORAGE: { allows: 'Change files in shared storage (Android 10 and older).', kind: 'runtime' },
  WRITE_SETTINGS: { allows: 'Change system settings.', kind: 'special' },
};

/** Plain label for each kind, shown as a badge. */
export const KIND_LABELS: Record<PermissionKind, string> = {
  runtime: 'Android asks you first',
  install: 'Granted when you install',
  special: 'You turn it on in Settings',
};

/** Full permission name. Short names such as "CAMERA" get the android.permission. prefix. */
export function normalizePermission(name: string): string {
  const trimmed = name.trim();
  return trimmed.includes('.') ? trimmed : `${ANDROID_PREFIX}${trimmed}`;
}

/** Display name: "CAMERA" for android.permission.CAMERA, the full name otherwise. */
export function shortPermission(name: string): string {
  const full = normalizePermission(name);
  return full.startsWith(ANDROID_PREFIX) ? full.slice(ANDROID_PREFIX.length) : full;
}

/** Known facts about a permission, or undefined when it is not in the catalog. */
export function permissionInfo(name: string): PermissionInfo | undefined {
  const full = normalizePermission(name);
  if (!full.startsWith(ANDROID_PREFIX)) return undefined;
  const key = full.slice(ANDROID_PREFIX.length);
  if (key.startsWith('FOREGROUND_SERVICE_')) {
    return { allows: 'Keep a certain kind of work running with a visible notification.', kind: 'install' };
  }
  return Object.hasOwn(CATALOG, key) ? CATALOG[key] : undefined;
}

/** Android reference page for a platform permission. Undefined for app-defined permissions. */
export function permissionDocsUrl(name: string): string | undefined {
  const full = normalizePermission(name);
  if (!full.startsWith(ANDROID_PREFIX)) return undefined;
  const key = full.slice(ANDROID_PREFIX.length);
  return /^[A-Z0-9_]+$/.test(key)
    ? `https://developer.android.com/reference/android/Manifest.permission#${key}`
    : undefined;
}
