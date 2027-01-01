const test = require("node:test");
const assert = require("node:assert/strict");
const recapMatcher = require("../recap-matching");
const { runners } = require("../data/runners.json");
const match = recapMatcher(runners);
const { recapAchievement } = recapMatcher;
const entry = (Player, url) => ({ Player, proofs: url ? [[{ url }]] : [] });

test("December identities are scoped and all five submissions resolve", () => {
  const { period, sections } = require("../data/recaps/2026-12.json");
  const rows = sections.flatMap(s => s.entries || []);
  for (const [name, id] of Object.entries({
    "Mustafa Souls": "papa-alivo", Savio: "johndank", Diavolo6371: "saigosen", Zott: "vernonroche4174",
  })) {
    assert.equal(match(rows.find(row => row.Player === name), period).id, id);
    assert.equal(match(entry(name), "2027-01"), null);
  }
  const submissions = rows.filter(row => row.Role);
  assert.equal(submissions.length, 5);
  for (const row of submissions) {
    const game = { Sekiro: "sekiro", DS3: "ds3", "Elden Ring": "er" }[row.Game];
    assert.ok(recapAchievement(match(row, period), row, game));
  }
});

test("Only the submitted challenge is shown, even within the same game and tier", () => {
  const challenges = [{ proof: "https://youtu.be/one" }, { proof: "https://youtu.be/two" }];
  const runner = { games: [{ game: "ds3", role: "elitemaster", challenges }] };
  const row = { ...entry("test", "https://www.youtube.com/watch?v=two&si=abc"), Role: "Elite Master" };
  assert.deepEqual(recapAchievement(runner, row, "ds3").challenges, [challenges[1]]);
  assert.equal(challenges.length, 2);
  assert.equal(recapAchievement(runner, row, "ds1"), null);
  assert.equal(recapAchievement(runner, { ...row, Role: "Master" }, "ds3"), null);
  assert.equal(recapAchievement(runner, { ...row, proofs: [] }, "ds3"), null);
});

test("A role-only submission resolves by game and respects withheld proofs", () => {
  const row = { ...entry("Keaton"), Role: "Champion" };
  const runner = match(row);
  assert.ok(recapAchievement(runner, row, "sote").proof);
  assert.equal(recapAchievement(runner, { ...row, proofExcluded: true }, "sote").proof, "");
  assert.equal(recapAchievement(runner, row, "ds3"), null);
});

test("Unique names, IDs and former IDs, without fuzzy spelling", () => {
  assert.equal(match(entry("FaceMan")).name, "FACE MAN");
  assert.equal(match(entry("NOTN01")).name, "N01");
  assert.equal(match(entry("CA-Waves")).id, "waves");
  assert.equal(match(entry("Yashou"), "2027-01"), match(entry("Yashaou")));
  assert.equal(match(entry("Zott")), null);
});

test("Proof identity preserves case, ignores sharing parameters and rejects conflicts", () => {
  const video = "https://www.youtube.com/watch?v=oMJPGyjFJvA&si=test";
  assert.equal(match(entry("unknown", video)).id, "yashaou");
  assert.equal(match(entry("unknown", video.toLowerCase())), null);
  assert.equal(match(entry("FaceMan", video)), null);
  assert.equal(match(entry("unknown", "https://youtube.com/playlist?list=PLQyDGRROkhMo&si=test")).id, "yashaou");
  const duplicate = { ...runners.find(r => r.id === "yashaou"), id: "another" };
  const ambiguous = recapMatcher([...runners, duplicate]);
  assert.equal(ambiguous(entry("Yashaou")), null);
  assert.equal(ambiguous(entry("Yashaou", video)), null);
});

test("All October and November entries resolve consistently", () => {
  for (const [period, count, matched] of [["2026-10", 45, 29], ["2026-11", 44, 21]]) {
    const issue = require("../data/recaps/" + period + ".json");
    const rows = issue.sections.flatMap(s => s.entries || []);
    assert.equal(rows.length, count);
    assert.equal(rows.filter(row => match(row, period)).length, matched);
    if (period === "2026-10")
      assert.equal(match(rows.find(row => row.Player === "mmmm"), period).id, "mmmmmhmhmhmmhm");
    for (const row of rows.filter(row => ["Yashaou", "Yashou"].includes(row.Player)))
      assert.equal(match(row, period).id, "yashaou");
  }
});
