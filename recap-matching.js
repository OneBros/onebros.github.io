"use strict";

// As in validate-runners.js, preserve case in video and playlist IDs.
function recapProofKey(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.hostname === "youtu.be" && url.pathname.length > 1)
      return "video:" + url.pathname.slice(1);
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      const video = url.searchParams.get("v");
      const list = url.searchParams.get("list");
      if (video) return "video:" + video;
      if (list && url.pathname === "/playlist") return "playlist:" + list;
    }
    return url.href;
  } catch {
    return "";
  }
}

// A recap row may represent just one challenge within a multi-challenge tier.
function recapAchievement(runner, row, gameId) {
  if (!runner || !gameId) return null;
  const role = (row.Role || "").toLowerCase().replace(/\s/g, "");
  const keys = new Set(row.proofs.flat().map(part => recapProofKey(part.url)).filter(Boolean));
  const matches = [];
  for (const entry of runner.games) {
    if (entry.game !== gameId || (role && entry.role.replace(/-/g, "") !== role)) continue;
    const challenges = entry.challenges || [];
    if (!keys.size) {
      // Only a role-only achievement can be identified without a proof.
      if (role && !challenges.length) matches.push(row.proofExcluded ? { ...entry, proof: "" } : entry);
      continue;
    }
    const selected = challenges.filter(c => keys.has(recapProofKey(c.proof)));
    const proof = keys.has(recapProofKey(entry.proof)) ? entry.proof : "";
    const found = new Set(selected.map(c => recapProofKey(c.proof)));
    if (proof) found.add(recapProofKey(proof));
    if (found.size === keys.size) matches.push({ ...entry, proof, challenges: selected });
  }
  return matches.length === 1 ? matches[0] : null;
}

function recapMatcher(runners) {
  const names = new Map();
  const proofs = new Map();
  const normalize = value => value.toLowerCase().replace(/\s+/g, "");

  function index(map, key, runner) {
    if (!key) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(runner);
  }

  for (const runner of runners) {
    for (const name of [runner.name, runner.id, ...(runner.formerIds || [])])
      index(names, normalize(name), runner);
    // Confirmed recap spelling, including future issues.
    if (runner.id === "yashaou") index(names, "yashou", runner);
    for (const game of runner.games)
      for (const challenge of game.challenges || [])
        index(proofs, recapProofKey(challenge.proof), runner);
  }

  // Reviewed spellings for these issues only. No fuzzy matching.
  const aliases = new Map([
    ["mustafasouls", "papa-alivo"], // YouTube handle and October DS3 Grandmaster proof
    ["jongrrr", "jonglesnorp"], // October DS3 Master playlist
    ["avari", "av4ri"], // staff display name and matching staff/runner ID
    ["savio", "johndank"], // staff record and Team Hitless profile slug
  ]);

  const december = new Map([
    ["mustafasouls", "papa-alivo"],
    ["savio", "johndank"],
    ["diavolo6371", "saigosen"], // Verified Ultra Debuff playlist owner
    ["zott", "vernonroche4174"], // Verified runs on @Zott_
  ]);

  return (entry, period) => {
    const key = normalize(entry.Player);
    const candidates = new Set(names.get(key));
    const reviewed = period === "2026-12" ? december :
      ["2026-10", "2026-11"].includes(period) ? aliases : null;
    if (reviewed?.has(key)) {
      const alias = runners.find(r => r.id === reviewed.get(key));
      if (alias) candidates.add(alias);
    }
    const owners = new Set();
    for (const part of entry.proofs.flat()) {
      for (const owner of proofs.get(recapProofKey(part.url)) || []) owners.add(owner);
    }
    if (owners.size > 1) return null;
    if (owners.size === 1) {
      const [owner] = owners;
      return !candidates.size || candidates.has(owner) ? owner : null;
    }
    return candidates.size === 1 ? [...candidates][0] : null;
  };
}

if (typeof module !== "undefined") {
  module.exports = recapMatcher;
  module.exports.recapAchievement = recapAchievement;
}
