import AccountBalanceRounded from '@mui/icons-material/AccountBalanceRounded';
import BlockRounded from '@mui/icons-material/BlockRounded';
import BoltRounded from '@mui/icons-material/BoltRounded';
import BrandingWatermarkRounded from '@mui/icons-material/BrandingWatermarkRounded';
import BusinessRounded from '@mui/icons-material/BusinessRounded';
import CalculateRounded from '@mui/icons-material/CalculateRounded';
import ChatRounded from '@mui/icons-material/ChatRounded';
import ClosedCaptionRounded from '@mui/icons-material/ClosedCaptionRounded';
import CloudRounded from '@mui/icons-material/CloudRounded';
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import CodeRounded from '@mui/icons-material/CodeRounded';
import CompressRounded from '@mui/icons-material/CompressRounded';
import DevicesRounded from '@mui/icons-material/DevicesRounded';
import ExtensionRounded from '@mui/icons-material/ExtensionRounded';
import FavoriteRounded from '@mui/icons-material/FavoriteRounded';
import FileDownloadOffRounded from '@mui/icons-material/FileDownloadOffRounded';
import FingerprintRounded from '@mui/icons-material/FingerprintRounded';
import FolderRounded from '@mui/icons-material/FolderRounded';
import FormatListNumberedRounded from '@mui/icons-material/FormatListNumberedRounded';
import GavelRounded from '@mui/icons-material/GavelRounded';
import GroupsRounded from '@mui/icons-material/GroupsRounded';
import HandymanRounded from '@mui/icons-material/HandymanRounded';
import InsightsRounded from '@mui/icons-material/InsightsRounded';
import LocalHospitalRounded from '@mui/icons-material/LocalHospitalRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import MovieRounded from '@mui/icons-material/MovieRounded';
import PaletteRounded from '@mui/icons-material/PaletteRounded';
import PaymentsRounded from '@mui/icons-material/PaymentsRounded';
import PhoneIphoneRounded from '@mui/icons-material/PhoneIphoneRounded';
import PlayCircleRounded from '@mui/icons-material/PlayCircleRounded';
import PollRounded from '@mui/icons-material/PollRounded';
import PublicRounded from '@mui/icons-material/PublicRounded';
import RadarRounded from '@mui/icons-material/RadarRounded';
import RocketLaunchRounded from '@mui/icons-material/RocketLaunchRounded';
import SchoolRounded from '@mui/icons-material/SchoolRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import SensorsRounded from '@mui/icons-material/SensorsRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import SpeedRounded from '@mui/icons-material/SpeedRounded';
import SportsSoccerRounded from '@mui/icons-material/SportsSoccerRounded';
import SupportAgentRounded from '@mui/icons-material/SupportAgentRounded';
import TimerRounded from '@mui/icons-material/TimerRounded';
import TranslateRounded from '@mui/icons-material/TranslateRounded';
import VerifiedUserRounded from '@mui/icons-material/VerifiedUserRounded';
import VpnKeyRounded from '@mui/icons-material/VpnKeyRounded';
import WebhookRounded from '@mui/icons-material/WebhookRounded';
import type { SvgIconProps } from '@mui/material/SvgIcon';
import type { ComponentType } from 'react';

import type { IconName } from '@/content/schema';

const ICONS: Record<IconName, ComponentType<SvgIconProps>> = {
  shield: ShieldRounded,
  lock: LockRounded,
  key: VpnKeyRounded,
  watermark: BrandingWatermarkRounded,
  radar: RadarRounded,
  block: BlockRounded,
  palette: PaletteRounded,
  code: CodeRounded,
  phone: PhoneIphoneRounded,
  live: SensorsRounded,
  captions: ClosedCaptionRounded,
  globe: PublicRounded,
  upload: CloudUploadRounded,
  analytics: InsightsRounded,
  plugin: ExtensionRounded,
  school: SchoolRounded,
  movie: MovieRounded,
  business: BusinessRounded,
  health: LocalHospitalRounded,
  sports: SportsSoccerRounded,
  finance: AccountBalanceRounded,
  gavel: GavelRounded,
  speed: SpeedRounded,
  devices: DevicesRounded,
  verified: VerifiedUserRounded,
  timer: TimerRounded,
  chat: ChatRounded,
  poll: PollRounded,
  'download-off': FileDownloadOffRounded,
  fingerprint: FingerprintRounded,
  bolt: BoltRounded,
  translate: TranslateRounded,
  folder: FolderRounded,
  webhook: WebhookRounded,
  support: SupportAgentRounded,
  cloud: CloudRounded,
  chapters: FormatListNumberedRounded,
  team: GroupsRounded,
  payments: PaymentsRounded,
  search: SearchRounded,
  heart: FavoriteRounded,
  rocket: RocketLaunchRounded,
  calculate: CalculateRounded,
  compress: CompressRounded,
  play: PlayCircleRounded,
  tools: HandymanRounded,
};

/** Decorative icon by content name. Icons never carry meaning on their own, so they are aria-hidden. */
export function Icon({ name, ...props }: { name: IconName } & SvgIconProps) {
  const Component = ICONS[name];
  return <Component aria-hidden {...props} />;
}

/** Rounded tinted square holding an icon, used on cards and lists. */
export function IconBadge({
  name,
  tone = 'primary',
}: {
  name: IconName;
  tone?: 'primary' | 'ink';
}) {
  return (
    <span
      aria-hidden
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl ${
        tone === 'ink' ? 'bg-white/10 text-[#5EEAD4]' : 'bg-primary-soft text-primary'
      }`}
    >
      <Icon name={name} fontSize="small" />
    </span>
  );
}
