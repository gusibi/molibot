<script lang="ts">
  /**
   * MOMO's animated avatar, rendered by Bloub's <BloubBot>. The head shape and
   * resting expression come from the user's avatar settings; runtime states
   * switch both the Bloub behavior and its face. Centered in the MOMO header,
   * with the appearance settings preview as the only other host.
   */
  import { onMount } from "svelte";
  import { BloubBot, type Theme } from "@meowsora/bloub-svelte";
  import PetFeatures from "./PetFeatures.svelte";
  import { momoAvatar } from "../stores/momoAvatar.svelte";
  import {
    resolveMomoAvatarColor,
    resolveMomoAvatarPoseExpression,
    resolveMomoAvatarShape,
    type SuperMomoAvatarPose
  } from "./avatarCatalog";

  export type SuperMomoAvatarState = SuperMomoAvatarPose;

  let {
    pose = "idle",
    size = 44
  }: {
    pose?: SuperMomoAvatarState;
    size?: number;
  } = $props();

  const filterId = $props.id();
  const shape = $derived(resolveMomoAvatarShape(momoAvatar));
  const pet = $derived(
    momoAvatar.shape === "pug" || momoAvatar.shape === "pug-dog" || momoAvatar.shape === "cat" || momoAvatar.shape === "schnauzer"
      ? momoAvatar.shape : null
  );
  const expression = $derived(resolveMomoAvatarPoseExpression(momoAvatar, pose));
  const color = $derived(resolveMomoAvatarColor(momoAvatar));
  const material = $derived(momoAvatar.material);
  const behavior = $derived(pose === "concern" ? "idle" : pose);

  function currentTheme(): Theme {
    if (typeof document === "undefined") return "light";
    return document.documentElement.dataset.resolvedAppearance === "dark" ? "dark" : "light";
  }

  function currentPaused(): boolean {
    if (typeof window === "undefined") return false;
    return (
      document.documentElement.dataset.performance === "low" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  let theme = $state<Theme>(currentTheme());
  let paused = $state(currentPaused());

  onMount(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      theme = currentTheme();
      paused = currentPaused();
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-resolved-appearance", "data-performance"]
    });
    media.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", sync);
    };
  });
</script>

<span class="super-momo-avatar" aria-hidden="true" style={`--avatar-size:${size}px`}>
  <BloubBot
    style={(pet === "pug" || pet === "pug-dog") && material !== "matrix" ? `filter:url(#${filterId})` : undefined}
    {size}
    {theme}
    {paused}
    state={behavior}
    {shape}
    {expression}
    {color}
    {material}
    follow={true}
  />
  {#if pet}
    <PetFeatures
      {pet}
      {filterId}
      {pose}
      lightInk={material === "matrix" || (material !== "sticker" && momoAvatar.color === "ink" && theme === "light")}
    />
  {/if}
</span>

<style>
  .super-momo-avatar {
    --avatar-size: 44px;
    position: relative;
    display: inline-flex;
    flex: none;
    width: var(--avatar-size);
    height: var(--avatar-size);
  }

  .super-momo-avatar :global(canvas) {
    display: block;
  }
</style>
