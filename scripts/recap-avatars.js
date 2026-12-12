"use strict";

// Offline build step. Only post-exclusion, local recap rows are eligible.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { staff } = require("../data/staff.json");
const { runners } = require("../data/runners.json");
const match = require("../recap-matching")(runners);
const root = path.resolve(__dirname, "..");
const data = path.join(root, "data", "recaps");
const assets = "assets/recaps/avatars";
const normalize = s => s.trim().toLowerCase().replace(/\s+/g, "");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const existing = new Map();

function youtubeLink(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const short = url.hostname === "youtu.be";
  if (!short && !["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) return null;
  const id = short ? url.pathname.slice(1) : url.pathname === "/watch" ?
    url.searchParams.get("v") : url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  if (id && /^[\w-]{11}$/.test(id)) return "https://www.youtube.com/watch?v=" + id;
  const list = url.searchParams.get("list");
  return !short && url.pathname === "/playlist" && list && /^[\w-]+$/.test(list)
    ? "https://www.youtube.com/playlist?list=" + list : null;
}

async function request(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    headers: { "User-Agent": "Mozilla/5.0", "Accept-Language": "en-US" },
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response;
}

// Pass URLs as individual arguments, never through a shell. Only metadata is
// requested, including for playlists (use the owner, not the first video).
const execFile = require("node:util").promisify(require("node:child_process").execFile);
async function metadata(link, collection = false) {
  const options = ["--ignore-config", "--no-cache-dir", "--skip-download", "--no-warnings",
    "--encoding", "utf-8", "--socket-timeout", "12", "--retries", "1",
    "--extractor-retries", "1", "--ignore-no-formats-error"];
  if (collection) options.push("--flat-playlist", "--playlist-end", "1");
  const run = () => execFile(process.env.YT_DLP || "yt-dlp",
    [...options, "--dump-single-json", "--", link], { timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
  const { stdout } = await run().catch(error => {
    if (error.code === "ENOENT") throw error;
    return run();
  });
  return JSON.parse(stdout);
}

async function uploader(link) {
  const info = await metadata(link, new URL(link).pathname === "/playlist");
  if (!/^UC[\w-]{22}$/.test(info.channel_id)) throw Error("Missing channel ID");
  return { channel: info.channel_id, title: info.title, description: info.description };
}

async function channelInfo(id) {
  const info = await metadata("https://www.youtube.com/channel/" + id, true);
  if (info.channel_id !== id) throw Error("Channel ID mismatch");
  const photos = (info.thumbnails || []).filter(t => t.width && t.width === t.height);
  const avatar = photos.sort((a, b) => b.width - a.width)[0] ||
    info.thumbnails?.find(t => t.id === "avatar_uncropped");
  if (!avatar?.url) throw Error("No channel avatar");
  return { id, image: avatar.url };
}

// This selects artwork only. Channel ownership does not create a runner alias.
function thirdPartyUpload({ title = "", description = "" }) {
  return /\b(?:not my (?:run|kill|gameplay|footage|video)|uploaded (?:for|on behalf of)|original uploader|played by @|re-?upload(?:ed)? (?:from|of|by))\b/i
    .test([title, description].join("\n"));
}

function confirmed(authors) {
  const channel = authors[0]?.channel;
  return !!channel && authors.every(a => a.channel === channel && !thirdPartyUpload(a));
}

async function saveImage(image) {
  const url = new URL(image);
  if (url.protocol !== "https:" || !["yt3.googleusercontent.com", "yt3.ggpht.com"].includes(url.hostname))
    throw Error("Unexpected image host");
  const res = await request(url.href.replace(/=s\d+/, "=s176"));
  const bytes = Buffer.from(await res.arrayBuffer());
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[res.headers.get("content-type")];
  if (!ext || !bytes.length) throw Error("Missing avatar");
  const hash = digest(bytes);
  if (existing.has(hash)) return existing.get(hash);
  const src = assets + "/" + hash + "." + ext;
  const file = path.join(root, src);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes);
  return src;
}

function participants(issues) {
  const groups = new Map();
  for (const { period, sections } of issues) {
    for (const section of sections) {
      const rows = section.title === "Guides" ? section.paragraphs.map(parts => ({
        Player: parts[0]?.text.match(/^([^:]+):\s*$/)?.[1], proofs: [parts.slice(1)]
      })) : section.entries || [];
      for (const row of rows) {
        if (!row.Player || match(row, period)) continue;
        const key = normalize(row.Player);
        if (!groups.has(key)) groups.set(key, { name: row.Player, links: new Set(), periods: new Set() });
        const group = groups.get(key);
        for (const part of row.proofs.flat()) {
          const link = youtubeLink(part.url);
          if (!link) continue;
          group.links.add(link);
          group.periods.add(period);
        }
      }
    }
  }
  return groups;
}

async function main() {
  for (const { avatar } of [...runners, ...staff]) {
    if (!avatar?.startsWith("assets/")) continue;
    const file = path.join(root, avatar);
    if (fs.existsSync(file)) existing.set(digest(fs.readFileSync(file)), avatar);
  }
  const periods = require("../data/recaps/index.json");
  const groups = participants(periods.map(p => require(path.join(data, p + ".json"))));
  const queue = [...groups.values()];
  const images = new Map();
  async function worker() {
    while (queue.length) {
      const group = queue.shift();
      try {
        const authors = [];
        for (const link of group.links) authors.push(await uploader(link));
        const channel = authors[0]?.channel;
        if (!confirmed(authors)) throw Error(authors.some(thirdPartyUpload)
          ? "Possible third-party upload" : "No unique uploader");
        if (!images.has(channel)) {
          images.set(channel, channelInfo(channel).then(info => saveImage(info.image)));
        }
        group.src = await images.get(channel);
      } catch (error) {
        if (error.code === "ENOENT") throw Error("Install yt-dlp or set YT_DLP to its executable path");
        console.log(group.name, error.cmd ? "yt-dlp lookup failed" : error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const output = {};
  for (const period of periods) {
    output[period] = Object.fromEntries([...groups].filter(([, g]) => g.src && g.periods.has(period))
      .map(([key, g]) => [key, g.src]));
  }
  const count = [...groups.values()].filter(g => g.src).length;
  console.log(count, "channel avatars matched out of", groups.size);
  if (groups.size && !count) throw Error("No avatars confirmed. Existing manifest left intact.");
  fs.writeFileSync(path.join(data, "avatars.json"), JSON.stringify(output, null, 2) + "\n");
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { confirmed, youtubeLink, participants };
