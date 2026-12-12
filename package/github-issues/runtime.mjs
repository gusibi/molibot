// Host-handled trigger plugin entry. Actions (getOptions, checkAuth, testRule,
// syncNow) are dispatched by Molibot's main runtime so they can read the
// registered Project/Agent catalogs and submit Kanban tasks via the shared
// creation pipeline.
export const actions = {
  async getOptions() {
    throw new Error("github-issues actions must be dispatched by the Molibot host runtime.");
  },
  async checkAuth() {
    throw new Error("github-issues actions must be dispatched by the Molibot host runtime.");
  },
  async testRule() {
    throw new Error("github-issues actions must be dispatched by the Molibot host runtime.");
  },
  async syncNow() {
    throw new Error("github-issues actions must be dispatched by the Molibot host runtime.");
  }
};
