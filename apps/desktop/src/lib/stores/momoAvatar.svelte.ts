import {
  DEFAULT_MOMO_AVATAR,
  MOMO_AVATAR_STORAGE_KEY,
  normalizeMomoAvatarSettings,
  parseMomoAvatarSettings,
  type MomoAvatarSettings
} from "../superMomo/avatarCatalog";

type AvatarStorage = Pick<Storage, "getItem" | "setItem">;

/** Desktop-local MOMO avatar preferences; applied immediately and kept per device. */
export function createMomoAvatarStore(storage: AvatarStorage | null) {
  let stored: string | null = null;
  try {
    stored = storage?.getItem(MOMO_AVATAR_STORAGE_KEY) ?? null;
  } catch {}
  const state = $state<MomoAvatarSettings>(parseMomoAvatarSettings(stored));

  function update(patch: Partial<MomoAvatarSettings>) {
    const next = normalizeMomoAvatarSettings({ ...state, ...patch });
    state.shape = next.shape;
    state.material = next.material;
    state.color = next.color;
    state.expression = next.expression;
    try {
      storage?.setItem(MOMO_AVATAR_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }

  function reset() {
    update({ ...DEFAULT_MOMO_AVATAR });
  }

  return { state, update, reset };
}

const store = createMomoAvatarStore(typeof window !== "undefined" ? window.localStorage : null);

export const momoAvatar = store.state;
export const updateMomoAvatar = store.update;
export const resetMomoAvatar = store.reset;

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === MOMO_AVATAR_STORAGE_KEY) {
      updateMomoAvatar(parseMomoAvatarSettings(event.newValue));
    }
  });
}
