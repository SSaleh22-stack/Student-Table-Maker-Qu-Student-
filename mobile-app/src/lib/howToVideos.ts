import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { tr } from '@/lib/i18n';

/**
 * The how-to videos on the Qu Student YouTube channel (playlist «شرح تطبيق Qu Student»), one per
 * way of importing and per device. The how-to page lists them, and the import page and the empty
 * timetable open them in a sheet (components/VideoSheet).
 */
export type VideoDevice = 'phone' | 'ipad';
export type ImportWay = 'portal' | 'safari' | 'guest';

export interface HowToVideo {
  /** YouTube video id */
  youtubeId: string;
  device: VideoDevice;
  way: ImportWay;
  title: string;
  /** One line on what the video shows */
  subtitle: string;
  /** e.g. "1:12": as YouTube's player shows it (whole seconds, rounded down) */
  duration: string;
  /** width / height */
  aspectRatio: number;
  /** Only on iPhone/iPad: Android has no Safari way (and no Safari) */
  iosOnly?: boolean;
}

/** Tablets get the iPad videos; everything else the phone ones. */
export const deviceKind = (): VideoDevice => (Device.deviceType === Device.DeviceType.TABLET ? 'ipad' : 'phone');

const titleOf = (way: ImportWay) =>
  way === 'portal'
    ? tr('الاستيراد من البوابة', 'Import from the portal')
    : way === 'safari'
      ? tr('الاستيراد من Safari', 'Import from Safari')
      : tr('الاستيراد بدون تسجيل الدخول', 'Import without signing in');

/** In the order of the import page's ways in. */
export const howToVideos = (): HowToVideo[] => [
  {
    youtubeId: 'KFAiC2vTm3c',
    device: 'ipad',
    way: 'portal',
    title: titleOf('portal'),
    subtitle: tr(
      'سجّل دخولك في MyQU من التطبيق، واستخرج المقررات المطروحة، ثم ابنِ جدولك أو اقترح الجداول',
      'Sign in to MyQU in the app, extract the offered courses, then build your timetable or get suggestions',
    ),
    duration: '1:12',
    aspectRatio: 16 / 9,
  },
  {
    youtubeId: 'EOdu6sAZMC4',
    device: 'ipad',
    way: 'safari',
    title: titleOf('safari'),
    subtitle: tr(
      'من صفحة المقررات المطروحة في Safari إلى التطبيق بإضافة Qu Student',
      'From the offered courses page in Safari to the app, with the Qu Student extension',
    ),
    duration: '0:53',
    aspectRatio: 16 / 9,
  },
  {
    youtubeId: '3qOK0Sc--Us',
    device: 'ipad',
    way: 'guest',
    title: titleOf('guest'),
    subtitle: tr(
      'اختر جامعتك وتخصصك ونجلب المقررات المطروحة، ثم ابنِ جدولك أو اقترح الجداول',
      'Pick your university and major and we bring the offered courses, then build your timetable or get suggestions',
    ),
    duration: '1:26',
    aspectRatio: 16 / 9,
  },
  {
    youtubeId: '_dCjeekUeuw',
    device: 'phone',
    way: 'portal',
    title: titleOf('portal'),
    subtitle: tr(
      'سجّل دخولك في MyQU من التطبيق، واستخرج المقررات المطروحة، ثم ابنِ جدولك',
      'Sign in to MyQU in the app, extract the offered courses, then build your timetable',
    ),
    duration: '0:51',
    aspectRatio: 16 / 9,
  },
  {
    // No phone recording of the Safari way: the iPhone gets the iPad video, the steps are the same.
    youtubeId: 'EOdu6sAZMC4',
    device: 'phone',
    way: 'safari',
    title: titleOf('safari'),
    subtitle: tr(
      'من صفحة المقررات المطروحة في Safari إلى التطبيق بإضافة Qu Student. المقطع على الآيباد، والخطوات نفسها على الآيفون',
      'From the offered courses page in Safari to the app, with the Qu Student extension. Filmed on iPad; the steps are the same on iPhone',
    ),
    duration: '0:53',
    aspectRatio: 16 / 9,
    iosOnly: true,
  },
  {
    youtubeId: 'ycOY_WS1p0k',
    device: 'phone',
    way: 'guest',
    title: titleOf('guest'),
    subtitle: tr(
      'اختر جامعتك وتخصصك ونجلب المقررات المطروحة، ثم ابنِ جدولك',
      'Pick your university and major and we bring the offered courses, then build your timetable',
    ),
    duration: '0:54',
    aspectRatio: 16 / 9,
  },
];

export const videosFor = (device: VideoDevice) =>
  howToVideos().filter((v) => v.device === device && (!v.iosOnly || Platform.OS === 'ios'));

/** The video for one way in on this device. */
export function importVideo(way: ImportWay, device: VideoDevice = deviceKind()): HowToVideo | undefined {
  const all = howToVideos();
  return all.find((v) => v.way === way && v.device === device) ?? all.find((v) => v.way === way);
}
