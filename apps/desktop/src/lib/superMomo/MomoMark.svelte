<script lang="ts">
  let {
    size = 18,
    class: className = ""
  }: {
    size?: number | string;
    weight?: "Outline" | "Filled";
    class?: string;
  } = $props();
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  class="momo-mark {className}"
  width={size}
  height={size}
  viewBox="1 1 22 22"
  fill="currentColor"
  aria-hidden="true"
  focusable="false"
>
  <path opacity=".5" d="M12 3.5c4.8 0 8.1 3.5 8.1 8.9v1.1c0 4.2-3.1 7-8.1 7s-8.1-2.8-8.1-7v-1.1c0-5.4 3.3-8.9 8.1-8.9Z" />
  <path d="M7.6 4.7C5.7 3.7 2.5 4.7 1.9 6.6c-.5 1.5.2 3.8 1.1 5.1.5.8 1.5.7 2-.1l2.9-5.5c.3-.6.2-1.1-.3-1.4Zm8.8 0c1.9-1 5.1 0 5.7 1.9.5 1.5-.2 3.8-1.1 5.1-.5.8-1.5.7-2-.1l-2.9-5.5c-.3-.6-.2-1.1.3-1.4Z" />
  <circle cx="7.8" cy="10.9" r="1.3" />
  <circle cx="16.2" cy="10.9" r="1.3" />
  <path d="M12 12.6c2.2 0 4.4 1.9 4.4 3.6 0 1.6-1.9 2.3-3.6 1.3a1.5 1.5 0 0 0-1.6 0c-1.7 1-3.6.3-3.6-1.3 0-1.7 2.2-3.6 4.4-3.6Z" />
</svg>
