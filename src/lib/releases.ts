export const repository = "KENTAVRUS/RITWICH";
const latest = "https://api.github.com/repos/" + repository + "/releases/latest";

function parts(version: string) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw Error("version");
  const values = version.split(".").map(Number);
  if (!values.every(Number.isSafeInteger)) throw Error("version");
  return values;
}

export async function latestRelease(current: string, request = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await request(latest, {
      credentials: "omit", redirect: "error", cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) throw Error(String(response.status));
    const data = await response.json();
    if (data.draft !== false || data.prerelease !== false || typeof data.tag_name !== "string") {
      throw Error("release");
    }
    const version = data.tag_name.replace(/^v/, "");
    const installed = parts(current);
    const diff = parts(version).map((n, i) => n - installed[i]).find(n => n !== 0);
    if (!diff || diff < 0) return null;
    return { version, url: "https://github.com/" + repository + "/releases/tag/" + data.tag_name };
  } finally {
    clearTimeout(timeout);
  }
}
