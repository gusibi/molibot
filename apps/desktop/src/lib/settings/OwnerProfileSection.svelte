<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import ChevronDown from "reicon-svelte/icons/ChevronDown";
  import Button from "../components/ui/Button.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import {
    loadDesktopGlobalProfileFile,
    loadDesktopOwnerProfile,
    saveDesktopGlobalProfileFile,
    saveDesktopOwnerProfile
  } from "../api";
  import { notifySettingsChanged, session } from "../stores/session.svelte";

  // USER.md is owner data, not a setting of this machine. The name field writes
  // the structured block the greeting and Agents read; the document below is the
  // whole file, so the rest of the owner profile is editable here too.
  let name = $state("");
  let savedName = $state("");
  let profileText = $state("");
  let savedProfileText = $state("");
  let loading = $state(true);
  let savingName = $state(false);
  let savingProfile = $state(false);
  let nameMessage = $state("");
  let nameError = $state("");
  let profileMessage = $state("");
  let profileError = $state("");
  const zh = $derived(session.locale === "zh-CN");
  const nameDirty = $derived(name.trim() !== savedName);
  const profileDirty = $derived(profileText !== savedProfileText);

  $effect(() => {
    const endpoint = session.endpoint;
    if (!endpoint) return;
    let active = true;
    loading = true;
    nameError = "";
    profileError = "";
    Promise.all([loadDesktopOwnerProfile(endpoint), loadDesktopGlobalProfileFile(endpoint, "USER.md")])
      .then(([storedName, body]) => {
        if (!active) return;
        name = storedName;
        savedName = storedName;
        profileText = body;
        savedProfileText = body;
      })
      .catch((cause) => { if (active) nameError = String(cause); })
      .finally(() => { if (active) loading = false; });
    return () => { active = false; };
  });

  async function saveName(): Promise<void> {
    if (!session.endpoint || loading || savingName || !nameDirty) return;
    savingName = true;
    nameError = "";
    nameMessage = "";
    try {
      const stored = await saveDesktopOwnerProfile(session.endpoint, name.trim());
      name = stored;
      savedName = stored;
      nameMessage = zh
        ? "已写入 USER.md，首页问候会使用这个称呼。"
        : "Saved to USER.md; the home greeting will use this name.";
      profileText = await loadDesktopGlobalProfileFile(session.endpoint, "USER.md");
      savedProfileText = profileText;
      notifySettingsChanged();
    } catch (cause) {
      nameError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      savingName = false;
    }
  }

  async function saveProfile(): Promise<void> {
    if (!session.endpoint || loading || savingProfile || !profileDirty) return;
    savingProfile = true;
    profileError = "";
    profileMessage = "";
    try {
      profileText = await saveDesktopGlobalProfileFile(session.endpoint, "USER.md", profileText);
      savedProfileText = profileText;
      name = await loadDesktopOwnerProfile(session.endpoint);
      savedName = name;
      profileMessage = zh
        ? "USER.md 已保存，Agent 在下一轮读取。"
        : "USER.md saved; Agents read it on the next turn.";
      notifySettingsChanged();
    } catch (cause) {
      profileError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      savingProfile = false;
    }
  }
</script>

<SettingGroup
  title={zh ? "个人资料" : "About you"}
  description={zh
    ? "称呼会写进全局 USER.md，Agent 与首页问候共用同一个值。"
    : "The name lives in the global USER.md and is shared by Agents and the home greeting."}
>
  <SettingRow
    title={zh ? "怎么称呼你" : "What should we call you?"}
    description={zh
      ? "首页问候会用它；留空则只显示时段问候。"
      : "Used by the home greeting. Leave it empty to keep the greeting unattributed."}
  >
    <div class="owner-profile-control">
      <input
        class="row-input"
        value={name}
        maxlength="40"
        autocomplete="off"
        spellcheck="false"
        aria-label={zh ? "怎么称呼你" : "What should we call you?"}
        placeholder={zh ? "例如：顾思…" : "For example: Alex…"}
        disabled={loading || savingName}
        oninput={(event) => { name = event.currentTarget.value; nameMessage = ""; }}
        onkeydown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void saveName();
        }}
      />
      <Button variant="primary" disabled={loading || savingName || !nameDirty} onclick={() => void saveName()}>
        <Check size={14} aria-hidden="true" />{savingName ? session.text.onboardingProviderSaving : session.text.save}
      </Button>
    </div>
  </SettingRow>
  <SettingsActionMessage class="owner-profile-message" message={nameMessage} />
  <SettingsActionMessage class="owner-profile-message" message={nameError} tone="error" />

  <details class="owner-profile-more">
    <summary class="settings-row">
      <div class="setting-row-copy">
        <strong>{zh ? "完整资料" : "Full profile"}</strong>
        <p>{zh
          ? "编辑 USER.md 全文；称呼区块也会跟着更新。"
          : "Edit the whole USER.md; the name block follows along."}</p>
      </div>
      <div class="setting-row-control owner-profile-more-toggle">
        <span>USER.md</span>
        <ChevronDown class="owner-profile-more-chevron" size={14} aria-hidden="true" />
      </div>
    </summary>
    <div class="owner-profile-document">
      <textarea
        class="owner-profile-document-text"
        rows="12"
        spellcheck="false"
        autocomplete="off"
        aria-label="USER.md"
        bind:value={profileText}
        disabled={loading || savingProfile}
        oninput={() => { profileMessage = ""; }}
      ></textarea>
      <div class="owner-profile-document-actions">
        <SettingsActionMessage message={profileMessage} />
        <SettingsActionMessage message={profileError} tone="error" />
        <Button variant="primary" disabled={loading || savingProfile || !profileDirty} onclick={() => void saveProfile()}>
          <Check size={14} aria-hidden="true" />{savingProfile ? session.text.onboardingProviderSaving : (zh ? "保存 USER.md" : "Save USER.md")}
        </Button>
      </div>
    </div>
  </details>
</SettingGroup>
