<script lang="ts">
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import ChevronDown from "reicon-svelte/icons/ChevronDown";
  import Key from "reicon-svelte/icons/Key";
  import Refresh from "reicon-svelte/icons/Refresh";
  import Sparkle from "reicon-svelte/icons/Sparkle";
  import {
    ONBOARDING_STEPS,
    buildOnboardingHealthCheck,
    createDesktopProvider,
    discoverDesktopProviderModels,
    loadDesktopAgentFiles,
    patchDesktopWebProfile,
    saveDesktopAgentFiles,
    saveDesktopOwnerProfile,
    testDesktopProvider,
    updateDesktopProvider,
    validateProviderDraft,
    type DesktopReadiness,
    type FirstLaunchClassification,
    type OnboardingRepairTarget,
    type OnboardingStep
  } from "../api";
  import type {
    DesktopAgentItem,
    DesktopProviderCreateRequest,
    DesktopProviderModel,
    DesktopWebProfile
  } from "@molibot/desktop-contract";
  import type { Locale, Translation } from "../i18n";
  import type { SettingsSection } from "../settings/settingsNavigation";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import {
    ONBOARDING_PROVIDER_PRESETS,
    ONBOARDING_STARTER_CARDS,
    findOnboardingPreset,
    type OnboardingPresetId,
    type OnboardingStarterCard
  } from "./providerPresets";

  const PERSONALIZATION_MARKER_START = "<!-- molibot:onboarding:start -->";
  const PERSONALIZATION_MARKER_END = "<!-- molibot:onboarding:end -->";

  let {
    locale,
    copy,
    mode,
    repairTarget = null,
    step,
    endpoint,
    readinessSummary,
    profiles = [],
    agents = [],
    initialProfileId = "",
    initialAgentId = "",
    onStepChange,
    onProviderSaved,
    onProfileConfirmed,
    onOpenSettings,
    onStartPrompt,
    onFinish
  }: {
    locale: Locale;
    copy: Translation;
    mode: FirstLaunchClassification;
    repairTarget?: OnboardingRepairTarget | null;
    step: OnboardingStep;
    endpoint: string;
    readinessSummary: DesktopReadiness;
    profiles?: DesktopWebProfile[];
    agents?: DesktopAgentItem[];
    initialProfileId?: string;
    initialAgentId?: string;
    onStepChange: (next: OnboardingStep) => void;
    onProviderSaved: (info: { providerId: string; providerName: string; modelId: string }) => Promise<void>;
    onProfileConfirmed: (profileId: string, agentId: string) => Promise<void>;
    onOpenSettings: (section?: SettingsSection) => void;
    onStartPrompt: (prompt: string) => void;
    onFinish: () => void;
  } = $props();

  const isZh = $derived(locale === "zh-CN");
  const isGuided = $derived(mode === "new" || mode === "broken");
  const stepIndex = $derived(ONBOARDING_STEPS.indexOf(step));

  const defaultPreset = ONBOARDING_PROVIDER_PRESETS[0];
  let selectedPresetId = $state<OnboardingPresetId>("deepseek");
  let providerName = $state(defaultPreset.providerName);
  let protocol = $state<"openai-compatible" | "anthropic">(defaultPreset.protocol);
  let baseUrl = $state(defaultPreset.baseUrl);
  let modelId = $state(defaultPreset.defaultModel);
  let contextWindow = $state<number | undefined>(defaultPreset.contextWindow);
  let apiKey = $state("");
  let advancedOpen = $state(false);

  let fetchedModels = $state<string[]>([]);
  let fetchingModels = $state(false);
  let fetchModelsMessage = $state("");

  let submitting = $state(false);
  let submitError = $state("");
  let savedProviderId = $state("");
  let savedSummary = $state("");
  let testing = $state(false);
  let testResult = $state<"" | "ok" | "fail">("");
  let testError = $state("");

  // Step 2: optional quick personalization + broken-profile repair
  let profileId = $state("");
  let agentId = $state("");
  let profileSaving = $state(false);
  let profileSaved = $state(false);
  let profileError = $state("");

  let userName = $state("");
  let aiStyle = $state<"concise" | "patient" | "rigorous" | "natural">("concise");
  let finishing = $state(false);

  $effect(() => {
    if (!profileId && initialProfileId) profileId = initialProfileId;
    if (!agentId && initialAgentId) agentId = initialAgentId;
  });

  const activePreset = $derived(
    selectedPresetId === "custom" ? null : findOnboardingPreset(selectedPresetId)
  );
  const apiKeyOptional = $derived(activePreset ? !activePreset.requiresApiKey : false);
  const enabledAgents = $derived(agents.filter((item) => item.enabled));
  const needsProfileRepair = $derived(
    mode === "broken" && repairTarget === "profile" && !profileSaved && !readinessSummary.hasProfile
  );

  const validation = $derived(
    validateProviderDraft({
      name: providerName,
      protocol,
      baseUrl,
      model: modelId,
      apiKeyPresent: apiKey.trim().length > 0,
      apiKeyOptional
    })
  );

  const stepLabels = $derived<Record<OnboardingStep, string>>({
    provider: copy.onboardingStepProvider,
    ready: copy.onboardingStepReady
  });

  const titleText = $derived(
    mode === "usable"
      ? copy.onboardingTitleUsable
      : mode === "broken"
        ? copy.onboardingTitleBroken
        : step === "ready"
          ? copy.onboardingReadyTitle
          : copy.onboardingTitleNew
  );

  const hintText = $derived(
    mode === "usable"
      ? copy.onboardingHintUsable
      : mode === "broken"
        ? repairTarget === "model"
          ? copy.onboardingHintBrokenModel
          : copy.onboardingHintBrokenProfile
        : step === "ready"
          ? copy.onboardingReadyHint
          : copy.onboardingHintNew
  );

  const healthCheck = $derived(
    buildOnboardingHealthCheck(readinessSummary, {
      modelReady: copy.healthCheckModel,
      modelMissing: copy.healthCheckModelMissing,
      profileReady: (count) => copy.healthCheckProfileReady.replace("{count}", String(count)),
      profileMissing: copy.healthCheckProfileMissing
    })
  );

  function selectPreset(id: OnboardingPresetId): void {
    selectedPresetId = id;
    submitError = "";
    testResult = "";
    testError = "";
    fetchedModels = [];
    fetchModelsMessage = "";
    savedProviderId = "";

    if (id === "custom") {
      providerName = "";
      protocol = "openai-compatible";
      baseUrl = "";
      modelId = "";
      contextWindow = 128000;
      advancedOpen = true;
      return;
    }

    const preset = findOnboardingPreset(id);
    if (!preset) return;
    providerName = preset.providerName;
    protocol = preset.protocol;
    baseUrl = preset.baseUrl;
    modelId = preset.defaultModel;
    contextWindow = preset.contextWindow;
    advancedOpen = Boolean(preset.expandAdvancedByDefault);
  }

  async function handleFetchModels(): Promise<void> {
    if (!endpoint || fetchingModels || !baseUrl.trim()) return;
    fetchingModels = true;
    fetchModelsMessage = "";
    try {
      const result = await discoverDesktopProviderModels(endpoint, selectedPresetId, {
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || (apiKeyOptional ? "ollama" : undefined),
        protocol,
        path: protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions"
      });
      fetchedModels = result.models ?? [];
      if (fetchedModels.length === 0) {
        fetchModelsMessage = copy.onboardingFetchModelsEmpty;
      } else if (!modelId.trim() || !fetchedModels.includes(modelId.trim())) {
        const first = fetchedModels[0];
        if (first) modelId = first;
      }
    } catch (cause) {
      fetchModelsMessage = cause instanceof Error ? cause.message : String(cause);
    } finally {
      fetchingModels = false;
    }
  }

  async function saveProvider(advanceAfter: boolean): Promise<boolean> {
    if (!endpoint || !validation.valid || submitting) return false;
    submitting = true;
    submitError = "";
    testResult = "";
    testError = "";
    try {
      const trimmedModel = modelId.trim();
      const preset = activePreset;
      const models: DesktopProviderModel[] = [
        {
          id: trimmedModel,
          tags: preset?.tags ? [...preset.tags] : ["text", "tool"],
          supportedRoles: ["system", "user", "assistant", "tool"],
          enabled: true,
          ...(contextWindow && contextWindow > 0 ? { contextWindow } : {}),
          verification: {}
        }
      ];
      const providerId = selectedPresetId === "custom" ? `desktop-${Date.now()}` : selectedPresetId;
      const effectiveApiKey = apiKey.trim() || (apiKeyOptional ? "ollama" : "");
      const request: DesktopProviderCreateRequest = {
        id: providerId,
        name: providerName.trim(),
        enabled: true,
        protocol,
        baseUrl: baseUrl.trim(),
        apiKey: effectiveApiKey,
        models,
        defaultModel: trimmedModel,
        path: protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions",
        thinkingFormat: preset?.thinkingFormat ?? null
      };
      const result = await createDesktopProvider(endpoint, request);
      if (!result.ok) {
        if (selectedPresetId !== "custom" && /already exists/i.test(result.error ?? "")) {
          await updateDesktopProvider(endpoint, {
            id: providerId,
            name: request.name,
            enabled: true,
            protocol: request.protocol,
            baseUrl: request.baseUrl,
            apiKey: effectiveApiKey || undefined,
            models: request.models,
            defaultModel: request.defaultModel,
            path: request.path,
            thinkingFormat: request.thinkingFormat
          });
        } else {
          throw new Error(result.error ?? "Unknown error");
        }
      }
      savedProviderId = result.providerId ?? providerId;
      savedSummary = `${providerName.trim()} · ${trimmedModel}`;
      await onProviderSaved({
        providerId: savedProviderId,
        providerName: providerName.trim(),
        modelId: trimmedModel
      });
      if (advanceAfter) {
        onStepChange("ready");
      }
      return true;
    } catch (cause) {
      submitError = cause instanceof Error ? cause.message : String(cause);
      return false;
    } finally {
      submitting = false;
    }
  }

  async function handleTestConnection(): Promise<void> {
    if (testing) return;
    if (!savedProviderId) {
      const ok = await saveProvider(false);
      if (!ok || !savedProviderId) return;
    }
    testing = true;
    testResult = "";
    testError = "";
    try {
      const result = await testDesktopProvider(endpoint, savedProviderId);
      if (result.ok) {
        testResult = "ok";
      } else {
        testResult = "fail";
        testError = result.error ?? result.message ?? "Unknown error";
      }
    } catch (cause) {
      testResult = "fail";
      testError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      testing = false;
    }
  }

  async function handleConfirmProfile(): Promise<void> {
    if (!endpoint || !profileId || !agentId || profileSaving) return;
    profileSaving = true;
    profileError = "";
    try {
      await patchDesktopWebProfile(endpoint, profileId, { agentId, enabled: true });
      await onProfileConfirmed(profileId, agentId);
      profileSaved = true;
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      profileSaving = false;
    }
  }

  function replacePersonalizationSection(existing: string, body: string): string {
    const section = `${PERSONALIZATION_MARKER_START}\n${body.trim()}\n${PERSONALIZATION_MARKER_END}`;
    const pattern = new RegExp(`${PERSONALIZATION_MARKER_START}[\\s\\S]*?${PERSONALIZATION_MARKER_END}`);
    if (pattern.test(existing)) return existing.replace(pattern, section);
    const trimmed = existing.trimEnd();
    return `${trimmed}${trimmed ? "\n\n" : ""}${section}\n`;
  }

  function styleInstruction(): string {
    if (aiStyle === "patient") return "Use a patient, explanatory style. Explain assumptions and next steps clearly.";
    if (aiStyle === "rigorous") return "Use a rigorous, direct style. Surface tradeoffs, weak assumptions, and verification steps.";
    if (aiStyle === "natural") return "Use a natural conversational style. Keep answers warm, clear, and practical.";
    return "Use a concise, practical style. Lead with the answer and avoid unnecessary detail.";
  }

  async function persistOptionalPersonalization(): Promise<void> {
    const targetAgent = agentId || initialAgentId || enabledAgents[0]?.id || "";
    if (!endpoint || !targetAgent) return;
    if (!userName.trim() && aiStyle === "concise") return;
    try {
      const currentFiles = await loadDesktopAgentFiles(endpoint, targetAgent);
      const soulLines = ["# Assistant Style", "", styleInstruction()];
      await saveDesktopAgentFiles(endpoint, targetAgent, {
        "SOUL.md": replacePersonalizationSection(currentFiles["SOUL.md"] ?? "", soulLines.join("\n"))
      });
      // The owner's name is one structured value shared by every Agent, so it goes
      // into the global USER.md block instead of being duplicated per Agent.
      if (userName.trim()) await saveDesktopOwnerProfile(endpoint, userName.trim());
    } catch {
      // Optional personalization never blocks entering the desk.
    }
  }

  async function handleFinish(starter?: OnboardingStarterCard): Promise<void> {
    if (finishing) return;
    finishing = true;
    try {
      await persistOptionalPersonalization();
    } finally {
      finishing = false;
    }
    if (starter?.kind === "channels") {
      onFinish();
      onOpenSettings("channels");
      return;
    }
    if (starter?.kind === "prompt") {
      const prompt = isZh ? (starter.promptZh ?? "") : (starter.promptEn ?? "");
      onStartPrompt(prompt);
      return;
    }
    onFinish();
  }
</script>

<div class="onboarding-overlay" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
  <div class="onboarding-card onboarding-card-wide">
    <div class="onboarding-head">
      <div>
        {#if isGuided}
          <p class="onboarding-step-of">
            {copy.onboardingStepOf
              .replace("{n}", String(stepIndex + 1))
              .replace("{total}", String(ONBOARDING_STEPS.length))}
            · {stepLabels[step]}
          </p>
        {/if}
        <h2 id="onboarding-title">{titleText}</h2>
        <p class="onboarding-hint">{hintText}</p>
      </div>
      {#if isGuided}
        <ol class="onboarding-steps" aria-label={copy.settings}>
          {#each ONBOARDING_STEPS as item, i (item)}
            <li class:active={i === stepIndex} class:done={i < stepIndex}>
              {#if i < stepIndex}<CheckCircle size={13} aria-hidden="true" />{/if}
              <span>{stepLabels[item]}</span>
            </li>
          {/each}
        </ol>
      {/if}
    </div>

    {#if isGuided}
      {#if step === "provider"}
        <div class="onboarding-preset-grid" role="radiogroup" aria-label={copy.onboardingStepProvider}>
          {#each ONBOARDING_PROVIDER_PRESETS as preset (preset.id)}
            <button
              type="button"
              role="radio"
              aria-checked={selectedPresetId === preset.id}
              class="onboarding-preset-card"
              class:selected={selectedPresetId === preset.id}
              onclick={() => selectPreset(preset.id)}
            >
              <span class="onboarding-preset-top">
                <strong>{isZh ? preset.nameZh : preset.nameEn}</strong>
                {#if isZh ? preset.badgeZh : preset.badgeEn}
                  <span class="onboarding-preset-badge">{isZh ? preset.badgeZh : preset.badgeEn}</span>
                {/if}
              </span>
              <span class="onboarding-preset-tagline">{isZh ? preset.taglineZh : preset.taglineEn}</span>
            </button>
          {/each}
          <button
            type="button"
            role="radio"
            aria-checked={selectedPresetId === "custom"}
            class="onboarding-preset-card onboarding-preset-custom"
            class:selected={selectedPresetId === "custom"}
            onclick={() => selectPreset("custom")}
          >
            <span class="onboarding-preset-top">
              <strong>{copy.onboardingPresetCustom}</strong>
            </span>
            <span class="onboarding-preset-tagline">{copy.onboardingPresetCustomTagline}</span>
          </button>
        </div>

        <div class="onboarding-form-panel">
          <label class="onboarding-field">
            <span class="onboarding-field-head">
              <span class="onboarding-field-label"><Key size={13} aria-hidden="true" />{copy.onboardingProviderApiKey}</span>
              {#if activePreset?.keyUrl}
                <a class="onboarding-key-link" href={activePreset.keyUrl} target="_blank" rel="noreferrer">
                  {copy.onboardingGetKeyLink}
                </a>
              {/if}
            </span>
            <input
              type="password"
              bind:value={apiKey}
              placeholder={apiKeyOptional ? "ollama (可选)" : "sk-…"}
              autocomplete="new-password"
              spellcheck="false"
            />
            {#if apiKeyOptional}
              <small>{copy.onboardingApiKeyOptionalHint}</small>
            {/if}
          </label>

          <div class="onboarding-model-inline">
            <label class="onboarding-field onboarding-model-inline-input">
              <span>{copy.onboardingProviderModel}</span>
              <input
                type="text"
                bind:value={modelId}
                autocomplete="off"
                spellcheck="false"
                placeholder={activePreset?.defaultModel ?? "deepseek-chat"}
              />
            </label>
            <button
              type="button"
              class="secondary-button onboarding-fetch-btn"
              disabled={fetchingModels || !baseUrl.trim() || (!apiKeyOptional && !apiKey.trim())}
              onclick={handleFetchModels}
            >
              <Refresh size={13} aria-hidden="true" />
              <span>{fetchingModels ? copy.onboardingFetchingModels : copy.onboardingFetchModels}</span>
            </button>
          </div>

          {#if fetchedModels.length > 0}
            <div class="onboarding-discovered-pills" role="list">
              {#each fetchedModels.slice(0, 12) as candidate (candidate)}
                <button
                  type="button"
                  class="onboarding-discovered-pill"
                  class:active={modelId.trim() === candidate}
                  onclick={() => (modelId = candidate)}
                >
                  {candidate}
                </button>
              {/each}
            </div>
          {/if}
          {#if fetchModelsMessage}
            <small class="onboarding-error">{fetchModelsMessage}</small>
          {/if}

          <button
            type="button"
            class="onboarding-advanced-toggle"
            aria-expanded={advancedOpen}
            onclick={() => (advancedOpen = !advancedOpen)}
          >
            <ChevronDown size={14} class={advancedOpen ? "rotated" : ""} aria-hidden="true" />
            <span>{copy.onboardingAdvancedToggle}</span>
            {#if !advancedOpen && baseUrl}
              <span class="onboarding-advanced-preview">{baseUrl}</span>
            {/if}
          </button>

          {#if advancedOpen}
            <div class="onboarding-advanced-fields">
              <div class="onboarding-two-col">
                <label class="onboarding-field">
                  <span>{copy.onboardingProviderName}</span>
                  <input type="text" bind:value={providerName} autocomplete="off" placeholder="DeepSeek" />
                </label>
                <label class="onboarding-field">
                  <span>{copy.onboardingProviderProtocol}</span>
                  <SelectControl
                    value={protocol}
                    ariaLabel={copy.onboardingProviderProtocol}
                    options={[
                      { value: "openai-compatible", label: copy.protocolOpenaiCompatible },
                      { value: "anthropic", label: copy.protocolAnthropic }
                    ]}
                    onChange={(value) => (protocol = value as typeof protocol)}
                  />
                </label>
              </div>
              <div class="onboarding-two-col onboarding-url-row">
                <label class="onboarding-field">
                  <span>{copy.onboardingProviderBaseUrl}</span>
                  <input
                    type="text"
                    bind:value={baseUrl}
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="https://api.deepseek.com/v1"
                  />
                </label>
                <label class="onboarding-field">
                  <span>{copy.providerModelContext}</span>
                  <input
                    type="number"
                    min="1"
                    value={contextWindow ?? ""}
                    autocomplete="off"
                    placeholder="128000"
                    oninput={(event) => {
                      const parsed = Number(event.currentTarget.value);
                      contextWindow = Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
                    }}
                  />
                </label>
              </div>
            </div>
          {/if}

          {#if submitError}
            <p class="onboarding-error">{copy.onboardingProviderSaveError}: {submitError}</p>
          {/if}
          {#if testResult === "ok"}
            <p class="health-check-status">{copy.onboardingProviderTestOk}</p>
          {:else if testResult === "fail"}
            <p class="onboarding-error">{copy.onboardingProviderTestFail}: {testError}</p>
          {/if}
        </div>

        <div class="onboarding-oauth-banner">
          <span>{copy.onboardingOAuthHint}</span>
          <button type="button" class="onboarding-inline-link" onclick={() => onOpenSettings("providers")}>
            {copy.onboardingOAuthAction}
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      {:else}
        {#if savedSummary || readinessSummary.modelLabel}
          <div class="onboarding-connected-pill">
            <CheckCircle size={15} aria-hidden="true" />
            <span>{copy.onboardingConnectedBadge}</span>
            <strong>{savedSummary || readinessSummary.modelLabel}</strong>
          </div>
        {/if}

        {#if needsProfileRepair}
          <div class="onboarding-form-panel">
            <p class="onboarding-hint">{copy.onboardingAgentHint}</p>
            {#if profiles.length === 0}
              <p class="onboarding-error">{copy.onboardingAgentNoProfiles}</p>
            {:else if enabledAgents.length === 0}
              <p class="onboarding-error">{copy.onboardingAgentNoAgents}</p>
            {:else}
              <div class="onboarding-two-col">
                <label class="onboarding-field">
                  <span>{copy.profile}</span>
                  <SelectControl
                    value={profileId}
                    ariaLabel={copy.profile}
                    options={profiles.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={(value) => {
                      profileId = value;
                      profileSaved = false;
                    }}
                  />
                </label>
                <label class="onboarding-field">
                  <span>{copy.onboardingStepAgent}</span>
                  <SelectControl
                    value={agentId}
                    ariaLabel={copy.onboardingStepAgent}
                    options={enabledAgents.map((a) => ({ value: a.id, label: a.name }))}
                    onChange={(value) => {
                      agentId = value;
                      profileSaved = false;
                    }}
                  />
                </label>
              </div>
              <button
                type="button"
                class="secondary-button"
                disabled={!profileId || !agentId || profileSaving}
                onclick={handleConfirmProfile}
              >
                {profileSaving ? copy.onboardingAgentSaving : copy.onboardingAgentConfirm}
              </button>
              {#if profileError}
                <p class="onboarding-error">{profileError}</p>
              {/if}
            {/if}
          </div>
        {/if}

        <div class="onboarding-personalize-compact">
          <div class="onboarding-personalize-head">
            <strong>{copy.onboardingStepPersonalization}</strong>
            <span>{copy.onboardingOptionalLabel}</span>
          </div>
          <div class="onboarding-two-col">
            <label class="onboarding-field">
              <span>{copy.onboardingUserName}</span>
              <input
                type="text"
                bind:value={userName}
                autocomplete="off"
                placeholder={copy.onboardingUserNamePlaceholder}
              />
            </label>
            <label class="onboarding-field">
              <span>{copy.onboardingAiStyle}</span>
              <SelectControl
                value={aiStyle}
                ariaLabel={copy.onboardingAiStyle}
                options={[
                  { value: "concise", label: copy.onboardingAiStyleConcise },
                  { value: "patient", label: copy.onboardingAiStylePatient },
                  { value: "rigorous", label: copy.onboardingAiStyleRigorous },
                  { value: "natural", label: copy.onboardingAiStyleNatural }
                ]}
                onChange={(value) => (aiStyle = value as typeof aiStyle)}
              />
            </label>
          </div>
        </div>

        <div class="onboarding-starters">
          <p class="onboarding-starters-title">
            <Sparkle size={14} aria-hidden="true" />
            <span>{copy.onboardingStartersHeading}</span>
          </p>
          <div class="onboarding-starter-list">
            {#each ONBOARDING_STARTER_CARDS as card (card.id)}
              <button
                type="button"
                class="onboarding-starter-card"
                disabled={needsProfileRepair || finishing}
                onclick={() => handleFinish(card)}
              >
                <span class="onboarding-starter-copy">
                  <strong>{isZh ? card.titleZh : card.titleEn}</strong>
                  <span>{isZh ? card.descriptionZh : card.descriptionEn}</span>
                </span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            {/each}
          </div>
        </div>
      {/if}
    {:else if mode === "usable"}
      <div class="health-check-card" data-ready={healthCheck.ready}>
        <ul class="health-check-lines">
          {#each healthCheck.lines as line}
            <li>{line}</li>
          {/each}
        </ul>
        <p class="health-check-status">
          {healthCheck.ready ? copy.healthCheckReady : copy.healthCheckNotReady}
        </p>
      </div>
    {/if}

    <div class="onboarding-actions">
      <button type="button" class="secondary-button onboarding-skip-btn" onclick={onFinish}>
        {copy.onboardingDontShowAgain}
      </button>
      <div class="onboarding-actions-right">
        {#if isGuided && step === "provider"}
          <button
            type="button"
            class="secondary-button"
            disabled={!validation.valid || submitting || testing}
            onclick={handleTestConnection}
          >
            {testing ? copy.onboardingProviderTesting : copy.onboardingProviderTest}
          </button>
          <button
            type="button"
            class="primary-button"
            disabled={!validation.valid || submitting}
            onclick={() => void saveProvider(true)}
          >
            {submitting ? copy.onboardingProviderSaving : copy.onboardingSaveAndContinue}
          </button>
        {:else if isGuided && step === "ready"}
          <button type="button" class="secondary-button" onclick={() => onStepChange("provider")}>
            {copy.onboardingBack}
          </button>
          <button
            type="button"
            class="primary-button"
            disabled={needsProfileRepair || finishing}
            onclick={() => void handleFinish()}
          >
            {copy.onboardingEnterDesk}
          </button>
        {:else}
          <button type="button" class="secondary-button" onclick={() => onOpenSettings()}>
            {copy.openSettings}
          </button>
          <button type="button" class="primary-button" onclick={onFinish}>
            {copy.onboardingContinue}
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>
