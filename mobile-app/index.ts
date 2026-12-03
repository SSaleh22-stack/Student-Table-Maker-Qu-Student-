// The app's entry: background tasks are defined first (they run even when no screen mounts),
// then Expo Router starts the app as usual.
import './src/lib/blackboard/defineTask';
import 'expo-router/entry';
