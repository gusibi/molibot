<script lang="ts">
  import earMask from "./puppy-ears.svg?inline";
  import pugMask from "./pug-markings.svg?inline";
  import type { SuperMomoAvatarPose } from "./avatarCatalog";

  let { pet, pose, lightInk, filterId }: {
    pet: "pug" | "pug-dog" | "schnauzer" | "cat";
    pose: SuperMomoAvatarPose;
    lightInk: boolean;
    filterId: string;
  } = $props();
</script>

<!-- Leave the center clear for Bloub's animated eyes, including downward glances. -->
<svg viewBox="0 0 100 100" aria-hidden="true" class:listen={pose === "listen"}
  color={lightInk ? "#fff" : "#321e19"} fill="currentColor" stroke-linecap="round">
  {#if pet === "pug" || pet === "pug-dog"}
    <!-- Tint the existing fur, preserving the renderer's animated alpha edge. -->
    <defs>
      <filter id={filterId} x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feImage href={pet === "pug" ? earMask : pugMask} result="sides"/>
        <feColorMatrix in="SourceGraphic" values={pet === "pug"
          ? ".74 0 0 0 0  0 .55 0 0 0  0 0 .43 0 0  0 0 0 1 0"
          : ".34 0 0 0 0  0 .29 0 0 0  0 0 .34 0 0  0 0 0 1 0"}/>
        <feComposite in2="sides" operator="in"/>
        <feComposite in2="SourceGraphic" operator="atop"/>
      </filter>
    </defs>
  {/if}
  {#if pet === "pug-dog"}
    <path d="M36 29Q42 24 50 28Q58 24 64 29M44 32Q50 30 56 32" opacity=".56" stroke="currentColor" stroke-width="2.2" fill="none"/>
    <g transform="translate(5 8) scale(.9)">
      <path fill={lightInk ? "#ad9487" : "#543c35"} d="M34 63C34 57 43 53 50 53S66 57 66 63C66 71 56 71 50 67C44 71 34 71 34 63"/>
      <path fill="#1c1415" d="M43 56C43 52 57 52 57 56Q57 60 50 62Q43 60 43 56"/>
      <path d="M50 61V64M43 66Q50 62 57 66" stroke="#1c1415" stroke-width="2.3" fill="none"/>
    </g>
  {:else if pet === "pug"}
    <path d="M44 59C44 56 56 56 56 59Q55 63 50 64Q45 63 44 59"/>
    {#if pose === "idle"}
      <path fill="#ed8380" d="M46 67Q50 62 54 67V70C54 76 46 76 46 70Z"/>
    {/if}
    <path d="M42 65Q46 69 50 64Q54 69 58 65" stroke="currentColor" stroke-width="2.2" fill="none"/>
  {:else if pet === "schnauzer"}
    <path opacity=".55" d="M24 32Q30 23 43 31L42 34Q33 31 24 35Z M76 32Q70 23 57 31L58 34Q67 31 76 35Z"/>
    <path fill="#fff" opacity=".68" d="M50 62Q37 57 28 71L35 70L33 76Q44 75 50 68Q56 75 67 76L65 70L72 71Q63 57 50 62"/>
    <ellipse cx="50" cy="62" rx="5.5" ry="4" fill="#382a25"/>
  {:else}
    <path d="M46 63Q50 61 54 63Q50 70 46 63"/>
    <path d="M27 61L16 59M27 66L17 68M73 61L84 59M73 66L83 68" opacity=".68" stroke="currentColor" stroke-width="2.5"/>
  {/if}
</svg>

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    transition: transform 260ms ease;
  }
  :global([data-performance="low"]) svg { transition: none; }
  @media (prefers-reduced-motion: reduce) { svg { transition: none; } }
  .listen { transform: translateX(-2%) rotate(-7deg) scale(1.06); }
</style>
