import express from "express";
import { chromium } from "playwright";

const app = express();
const port = process.env.PORT || 3000;

// "8,693" -> 8693, "1.2K" -> 1200, "684M" -> 684000000
function parseCount(text) {
  const match = /^([\d.,]+)([KMB]?)$/i.exec(text ?? "");
  if (!match) return null;
  const scale = { "": 1, K: 1e3, M: 1e6, B: 1e9 }[match[2].toUpperCase()];
  const number = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(number) ? Math.round(number * scale) : null;
}

// Instagram menutup endpoint web_profile_info, jadi data dibaca dari JSON
// yang tertanam di halaman profil publik.
async function readProfile(page, username) {
  await page.goto(`https://www.instagram.com/${encodeURIComponent(username)}/`, {
    waitUntil: "domcontentloaded",
    timeout: 60000
  });

  return page.evaluate((wanted) => {
    const findUser = (node) => {
      if (!node || typeof node !== "object") return null;
      if (
        typeof node.follower_count === "number" &&
        node.username?.toLowerCase() === wanted
      ) {
        return node;
      }
      for (const value of Object.values(node)) {
        const found = findUser(value);
        if (found) return found;
      }
      return null;
    };

    let user = null;
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      if (!script.textContent.includes("follower_count")) continue;
      try {
        user = findUser(JSON.parse(script.textContent));
      } catch {
        // bukan JSON yang valid, lanjut ke script berikutnya
      }
      if (user) break;
    }

    const description =
      document.querySelector('meta[property="og:description"]')?.content ?? "";

    return {
      user,
      // jumlah post hanya tersedia di meta description
      postsText: /([\d.,]+[KMB]?) Posts?\b/i.exec(description)?.[1] ?? null,
      pageUrl: location.href,
      title: document.title
    };
  }, username.toLowerCase());
}

app.get("/", (req, res) => res.send("ok"));

app.get("/api/followers", async (req, res) => {
  const username = req.query.username;
  if (typeof username !== "string" || !username) {
    return res.status(400).json({ error: "username required" });
  }

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      channel: process.env.BROWSER_CHANNEL || undefined,
      args: ["--disable-blink-features=AutomationControlled"]
    });

    const context = await browser.newContext({
      // meta description dibaca dalam bahasa Inggris
      locale: "en-US",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    });

    const page = await context.newPage();
    const { user, postsText, pageUrl, title } = await readProfile(page, username);

    if (!user) {
      console.error(`Profile data not found. url=${pageUrl} title=${title}`);
      return res.status(502).json({ error: "Failed to extract IG data" });
    }

    const highlights = user.lox_highlights_connection;

    // Field bernilai null tidak lagi disediakan Instagram tanpa login.
    return res.json({
      username: user.username,
      fullName: user.full_name,
      biography: user.biography,
      externalUrl: user.bio_links?.[0]?.url ?? null,
      followers: user.follower_count,
      following: user.following_count,
      posts: user.all_media_count ?? parseCount(postsText),
      profilePic: user.profile_pic_url,
      private: user.is_private,
      verified: user.is_verified,
      businessAccount: null,
      professionalAccount: null,
      category: null,
      joinedRecently: null,
      highlightCount:
        highlights?.page_info?.has_next_page === false ? highlights.edges.length : null,
      hasChannel: null,
      hasAREffects: null
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error.message });
  } finally {
    await browser?.close().catch(() => {});
  }
});

app.listen(port, () =>
  console.log(`Server berjalan di http://localhost:${port}`)
);
