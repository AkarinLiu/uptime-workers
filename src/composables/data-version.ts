import { ref } from 'vue'

// Bumped whenever an admin changes something the public status page caches
// (pause/resume, rename, delete, purge, announcement, settings). Cached status
// payloads tagged with an older version are treated as stale, so navigating
// from the dashboard to the status page revalidates instead of showing a
// monitor as "up" after it was paused.
export const dataVersion = ref(0)

export function bumpDataVersion() {
  dataVersion.value += 1
}
