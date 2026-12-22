export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

export function latestAndroidVersion(releases: unknown): string | null {
  if (!Array.isArray(releases)) return null;
  let latest: string | null = null;
  for (const release of releases) {
    const match = typeof release?.tag_name === 'string' && /^mobile-v(\d+\.\d+\.\d+)$/.exec(release.tag_name);
    if (!match || release.draft || !Array.isArray(release.assets) ||
        !release.assets.some((asset: { name?: unknown }) => typeof asset?.name === 'string' && asset.name.toLowerCase().endsWith('.apk'))) continue;
    if (!latest || compareVersions(match[1], latest) > 0) latest = match[1];
  }
  return latest;
}

export async function checkAndroidVersion(): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://api.github.com/repos/ark-labs-git/NovaPulse/releases?per_page=30', {
      signal: controller.signal, headers: { Accept: 'application/vnd.github+json' }
    });
    if (!response.ok) throw new Error('GitHub unavailable');
    const version = latestAndroidVersion(await response.json());
    if (!version) throw new Error('No Android release');
    return version;
  } finally { clearTimeout(timer); }
}
