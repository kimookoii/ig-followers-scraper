// Ambil data akun sendiri lewat Instagram API resmi (Instagram Login).
// Pemakaian: IG_ACCESS_TOKEN=... node fetch-api.js out/ziconkn_.json
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const base = process.env.IG_API_BASE || "https://graph.instagram.com/v27.0";
const token = process.env.IG_ACCESS_TOKEN;
const outFile = process.argv[2];

async function getMe(fields) {
  const url = `${base}/me?${new URLSearchParams({ fields, access_token: token })}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.error) {
    throw new Error(`Instagram API ${response.status}: ${body?.error?.message ?? "no details"}`);
  }
  return Array.isArray(body.data) ? body.data[0] : body;
}

async function main() {
  if (!outFile) throw new Error("Output file argument is required");
  if (!token) throw new Error("Secret IG_ACCESS_TOKEN belum diisi di GitHub");

  const user = await getMe(
    "username,name,account_type,profile_picture_url,followers_count,follows_count,media_count"
  );
  if (typeof user?.followers_count !== "number") {
    throw new Error("Instagram API did not return followers_count");
  }

  // Pelengkap: kalau gagal, data utama tetap diterbitkan.
  const extra = await getMe("biography,website").catch((error) => {
    console.warn(`Biography/website skipped: ${error.message}`);
    return null;
  });

  // Field bernilai null tidak disediakan oleh API resmi.
  const result = {
    username: user.username,
    fullName: user.name ?? "",
    biography: extra ? extra.biography ?? "" : null,
    externalUrl: extra?.website ?? null,
    followers: user.followers_count,
    following: user.follows_count,
    posts: user.media_count,
    profilePic: user.profile_picture_url ?? null,
    private: false, // akun profesional selalu publik
    verified: null,
    businessAccount: user.account_type ? /^business$/i.test(user.account_type) : null,
    professionalAccount: true,
    category: null,
    joinedRecently: null,
    highlightCount: null,
    hasChannel: null,
    hasAREffects: null,
    lastUpdate: new Date().toISOString().replace(/\.\d+Z$/, "Z")
  };

  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(result, null, 2) + "\n");
  console.log(`Wrote ${outFile}: followers=${result.followers}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
