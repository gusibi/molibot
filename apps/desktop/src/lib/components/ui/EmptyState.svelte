<script lang="ts">
  import type { Snippet } from "svelte";
  import Activity from "reicon-svelte/icons/Activity";
  import Bell from "reicon-svelte/icons/Bell";
  import Box from "reicon-svelte/icons/Box";
  import ChartLine from "reicon-svelte/icons/ChartLine";
  import ChatDots from "reicon-svelte/icons/ChatDots";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Clapperboard from "reicon-svelte/icons/Clapperboard";
  import CloudCross from "reicon-svelte/icons/CloudCross";
  import Cpu from "reicon-svelte/icons/Cpu";
  import Eye from "reicon-svelte/icons/Eye";
  import EyeClosed from "reicon-svelte/icons/EyeClosed";
  import FileText from "reicon-svelte/icons/FileText";
  import Gallery from "reicon-svelte/icons/Gallery";
  import History from "reicon-svelte/icons/History";
  import Inbox from "reicon-svelte/icons/Inbox";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import PlugCircle from "reicon-svelte/icons/PlugCircle";
  import Pulse from "reicon-svelte/icons/Pulse";
  import Ranking from "reicon-svelte/icons/Ranking";
  import Search from "reicon-svelte/icons/Search";
  import ShieldAlert from "reicon-svelte/icons/ShieldAlert";
  import ShieldSlash from "reicon-svelte/icons/ShieldSlash";
  import Socket from "reicon-svelte/icons/Socket";
  import Speaker from "reicon-svelte/icons/Speaker";
  import Stopwatch from "reicon-svelte/icons/Stopwatch";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import User from "reicon-svelte/icons/User";
  import Wand from "reicon-svelte/icons/Wand";
  import type { ReiconComponent } from "./iconTypes";

  const EMPTY_STATE_ICONS = {
    activity: Activity,
    bell: Bell,
    "chart-line": ChartLine,
    "chat-circle-dots": ChatDots,
    "check-circle": CheckCircle,
    "clock-countdown": Stopwatch,
    "clock-counter-clockwise": History,
    "cloud-slash": CloudCross,
    cpu: Cpu,
    cube: Box,
    eye: Eye,
    "eye-slash": EyeClosed,
    "file-text": FileText,
    "film-strip": Clapperboard,
    image: Gallery,
    "list-magnifying-glass": Search,
    "magnifying-glass": Magnifier,
    plugs: Socket,
    "plugs-connected": PlugCircle,
    pulse: Pulse,
    ranking: Ranking,
    robot: Cpu,
    "shield-slash": ShieldSlash,
    "shield-warning": ShieldAlert,
    sparkle: Wand,
    "speaker-high": Speaker,
    tray: Inbox,
    user: User,
    "warning-circle": TriangleWarning
  } satisfies Record<string, ReiconComponent>;

  type EmptyStateIcon = keyof typeof EMPTY_STATE_ICONS;

  interface Props {
    title: string;
    description?: string;
    icon?: EmptyStateIcon;
    children?: Snippet;
  }

  let { title, description = "", icon = "tray", children }: Props = $props();

  // Runes $derived so the dynamic icon component swaps when `icon` changes
  // (pitfall #2: a legacy `$:` derivation kept the first component mounted).
  let Icon = $derived(EMPTY_STATE_ICONS[icon]);
</script>

<div class="section-empty" role="status">
  <Icon class="section-empty-icon" size={24} aria-hidden="true" />
  <strong>{title}</strong>
  {#if description}<p>{description}</p>{/if}
  <div class="section-empty-action">{@render children?.()}</div>
</div>
