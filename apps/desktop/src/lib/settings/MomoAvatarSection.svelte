<script lang="ts">
  import ArrowsRotate from "reicon-svelte/icons/ArrowsRotate";
  import Check from "reicon-svelte/icons/Check";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import type { Translation } from "../i18n";
  import SuperMomoAvatar from "../superMomo/SuperMomoAvatar.svelte";
  import {
    MOMO_AVATAR_COLORS,
    MOMO_AVATAR_EXPRESSIONS,
    MOMO_AVATAR_MATERIALS,
    MOMO_AVATAR_SHAPES,
    MOMO_AVATAR_SWATCHES,
    isDefaultMomoAvatar,
    type MomoAvatarColor,
    type MomoAvatarExpression,
    type MomoAvatarMaterial,
    type MomoAvatarShape
  } from "../superMomo/avatarCatalog";
  import { momoAvatar, resetMomoAvatar, updateMomoAvatar } from "../stores/momoAvatar.svelte";

  let { copy }: { copy: Translation } = $props();

  const shapeLabels: Record<MomoAvatarShape, keyof Translation> = {
    pug: "momoAvatarShapePug",
    "pug-dog": "momoAvatarShapePugDog",
    schnauzer: "momoAvatarShapeSchnauzer",
    cat: "momoAvatarShapeCat",
    circle: "momoAvatarShapeCircle",
    squircle: "momoAvatarShapeSquircle",
    capsule: "momoAvatarShapeCapsule",
    pebble: "momoAvatarShapePebble",
    cloud: "momoAvatarShapeCloud",
    droplet: "momoAvatarShapeDroplet",
    ghost: "momoAvatarShapeGhost",
    spark: "momoAvatarShapeSpark",
    flower: "momoAvatarShapeFlower",
    octopus: "momoAvatarShapeOctopus",
    hexagon: "momoAvatarShapeHexagon",
    pentagon: "momoAvatarShapePentagon",
    diamond: "momoAvatarShapeDiamond",
    triangle: "momoAvatarShapeTriangle"
  };

  const materialLabels: Record<MomoAvatarMaterial, keyof Translation> = {
    flat: "momoAvatarMaterialFlat",
    plush: "momoAvatarMaterialPlush",
    sticker: "momoAvatarMaterialSticker",
    matrix: "momoAvatarMaterialMatrix"
  };

  const colorLabels: Record<MomoAvatarColor, keyof Translation> = {
    pug: "momoAvatarColorPug",
    ink: "momoAvatarColorInk",
    brown: "momoAvatarColorBrown",
    red: "momoAvatarColorRed",
    orange: "momoAvatarColorOrange",
    amber: "momoAvatarColorAmber",
    green: "momoAvatarColorGreen",
    turquoise: "momoAvatarColorTurquoise",
    blue: "momoAvatarColorBlue",
    purple: "momoAvatarColorPurple",
    pink: "momoAvatarColorPink",
    gray: "momoAvatarColorGray"
  };

  const expressionLabels: Record<MomoAvatarExpression, keyof Translation> = {
    pug: "momoAvatarExpressionPug",
    natural: "momoAvatarExpressionNatural",
    focus: "momoAvatarExpressionFocus",
    curious: "momoAvatarExpressionCurious",
    unsure: "momoAvatarExpressionUnsure",
    smile: "momoAvatarExpressionSmile",
    surprise: "momoAvatarExpressionSurprise",
    concern: "momoAvatarExpressionConcern",
    firm: "momoAvatarExpressionFirm",
    drowsy: "momoAvatarExpressionDrowsy"
  };

  const shapeLabel = (id: MomoAvatarShape) => copy[shapeLabels[id]];
  const materialLabel = (id: MomoAvatarMaterial) => copy[materialLabels[id]];
  const colorLabel = (id: MomoAvatarColor) => copy[colorLabels[id]];
  const expressionLabel = (id: MomoAvatarExpression) => copy[expressionLabels[id]];

  const shapeOptions = $derived(MOMO_AVATAR_SHAPES.map((value) => ({ value, label: shapeLabel(value) })));
  const materialOptions = $derived(MOMO_AVATAR_MATERIALS.map((value) => ({ value, label: materialLabel(value) })));
  const expressionOptions = $derived(MOMO_AVATAR_EXPRESSIONS.map((value) => ({ value, label: expressionLabel(value) })));

  const summary = $derived(
    [
      shapeLabel(momoAvatar.shape),
      materialLabel(momoAvatar.material),
      colorLabel(momoAvatar.color),
      expressionLabel(momoAvatar.expression)
    ].join(" · ")
  );
</script>

<SettingGroup title={copy.momoAvatar} description={copy.momoAvatarHint} contentClass="momo-avatar-card">
  <div class="momo-avatar-stage">
    <div class="momo-avatar-stage-preview">
      <SuperMomoAvatar size={96} />
    </div>
    <div class="momo-avatar-stage-copy">
      <p class="momo-avatar-stage-title">{summary}</p>
      <p class="momo-avatar-stage-description">{copy.momoAvatarPreviewHint}</p>
      <button
        class="secondary-button momo-avatar-reset"
        type="button"
        disabled={isDefaultMomoAvatar(momoAvatar)}
        onclick={resetMomoAvatar}
      >
        <ArrowsRotate size={14} aria-hidden="true" />
        {copy.momoAvatarReset}
      </button>
    </div>
  </div>

  <div class="momo-avatar-controls">
    <div class="momo-avatar-field">
      <span class="momo-avatar-field-label">{copy.momoAvatarShape}</span>
      <SelectControl
        value={momoAvatar.shape}
        ariaLabel={copy.momoAvatarShape}
        options={shapeOptions}
        onChange={(value) => updateMomoAvatar({ shape: value as MomoAvatarShape })}
      />
    </div>
    <div class="momo-avatar-field">
      <span class="momo-avatar-field-label">{copy.momoAvatarMaterial}</span>
      <SelectControl
        value={momoAvatar.material}
        ariaLabel={copy.momoAvatarMaterial}
        options={materialOptions}
        onChange={(value) => updateMomoAvatar({ material: value as MomoAvatarMaterial })}
      />
    </div>
    <div class="momo-avatar-field">
      <span class="momo-avatar-field-label">{copy.momoAvatarExpression}</span>
      <SelectControl
        value={momoAvatar.expression}
        ariaLabel={copy.momoAvatarExpression}
        options={expressionOptions}
        onChange={(value) => updateMomoAvatar({ expression: value as MomoAvatarExpression })}
      />
    </div>
  </div>

  <div class="momo-avatar-field">
    <span class="momo-avatar-field-label">{copy.momoAvatarColor}</span>
    <div class="momo-avatar-colors" role="group" aria-label={copy.momoAvatarColor}>
      {#each MOMO_AVATAR_SWATCHES as swatch (swatch.id)}
        {@const active = momoAvatar.color === swatch.id}
        <button
          type="button"
          class="momo-avatar-color"
          class:active
          aria-pressed={active}
          aria-label={colorLabel(swatch.id)}
          title={colorLabel(swatch.id)}
          style={`--swatch-light:${swatch.light};--swatch-dark:${swatch.dark};--swatch-on-light:${swatch.onLight};--swatch-on-dark:${swatch.onDark}`}
          onclick={() => updateMomoAvatar({ color: swatch.id })}
        >
          <span class="momo-avatar-color-dot" aria-hidden="true">
            {#if active}<Check size={13} />{/if}
          </span>
        </button>
      {/each}
    </div>
  </div>
</SettingGroup>

<style>
  :global(.momo-avatar-card) {
    display: grid;
    gap: 24px;
    padding: 20px;
  }

  .momo-avatar-stage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 20px;
  }

  .momo-avatar-stage-preview {
    display: grid;
    flex: none;
    place-items: center;
    width: 120px;
    height: 120px;
    border: 1px solid var(--separator);
    border-radius: var(--rounded-md);
    background: var(--surface-secondary);
  }

  .momo-avatar-stage-copy {
    display: grid;
    flex: 1 1 220px;
    justify-items: start;
    gap: 6px;
    min-width: 0;
  }

  .momo-avatar-stage-title {
    margin: 0;
    color: var(--label-primary);
    font-size: var(--fs-label);
    font-weight: 600;
    line-height: var(--lh-label);
  }

  .momo-avatar-stage-description {
    margin: 0;
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }

  .momo-avatar-reset {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 6px;
  }

  .momo-avatar-controls {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr));
    gap: 16px 12px;
  }

  .momo-avatar-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .momo-avatar-field-label {
    color: var(--label-primary);
    font-size: var(--fs-label);
    font-weight: 600;
  }

  .momo-avatar-field :global(.select-control) {
    justify-items: stretch;
    width: 100%;
  }

  .momo-avatar-field :global(.select-control-trigger) {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  .momo-avatar-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .momo-avatar-color {
    --swatch-light: transparent;
    --swatch-dark: transparent;
    --swatch-on-light: #ffffff;
    --swatch-on-dark: #ffffff;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-full);
    background: transparent;
    cursor: pointer;
  }

  .momo-avatar-color-dot {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--rounded-full);
    background: var(--swatch-light);
    color: var(--swatch-on-light);
    transition: box-shadow var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  }

  :global(:root[data-resolved-appearance="dark"]) .momo-avatar-color-dot {
    background: var(--swatch-dark);
    color: var(--swatch-on-dark);
  }

  .momo-avatar-color:hover .momo-avatar-color-dot {
    transform: scale(1.08);
  }

  .momo-avatar-color:focus-visible {
    outline: none;
  }

  .momo-avatar-color.active .momo-avatar-color-dot,
  .momo-avatar-color:focus-visible .momo-avatar-color-dot {
    box-shadow: 0 0 0 2px var(--card-bg), 0 0 0 4px var(--accent);
  }
</style>
