const test = require("node:test");
const assert = require("node:assert/strict");
const { confirmed, youtubeLink, participants } = require("./recap-avatars");

test("Only canonical YouTube content URLs reach yt-dlp", () => {
  assert.equal(youtubeLink("https://youtu.be/0123456789A?si=example"),
    "https://www.youtube.com/watch?v=0123456789A");
  assert.equal(youtubeLink("https://youtube.com/playlist?list=PLabc&si=example"),
    "https://www.youtube.com/playlist?list=PLabc");
  assert.equal(youtubeLink("https://youtube.com.example.org/watch?v=0123456789A"), null);
  assert.equal(youtubeLink("https://youtube.com/@channel"), null);
});

test("Use one consistent channel independently of display names", () => {
  const author = { channel: "UC1111111111111111111111" };
  assert.ok(confirmed([author]));
  assert.ok(confirmed([author, author]));
  assert.ok(!confirmed([author, { channel: "UC2222222222222222222222" }]));
  assert.ok(!confirmed([]));
  assert.ok(!confirmed([{}]));
  assert.ok(!confirmed([author, { ...author, description: "Not my run" }]));
  assert.ok(!confirmed([{ ...author, title: "Uploaded on behalf of another player" }]));
});

test("Shared artwork keeps separate names and skips the Yashou runner alias", () => {
  const entries = ["Rui", "Ruindows", "Yashou", "Yashaou"].map(Player => ({
    Player, proofs: [[{ url: "https://youtu.be/0123456789A" }]]
  }));
  const groups = participants([{ period: "2027-01", sections: [{ entries }] }]);
  assert.deepEqual([...groups.keys()], ["rui", "ruindows"]);
  assert.notEqual(groups.get("rui"), groups.get("ruindows"));
});

test("Group across months without requesting withheld links or known runners", () => {
  const issue = (period, name, url) => ({ period, sections: [{ entries: [
    { Player: name, proofs: url ? [[{ url }]] : [] },
    { Player: "Waves", proofs: [[{ url: "https://youtu.be/12345678901" }]] }
  ] }] });
  const groups = participants([
    issue("2026-10", "Example", "https://youtu.be/0123456789A"),
    issue("2026-11", "example", "https://youtube.com/watch?v=0123456789A"),
    issue("2026-12", "example", null)
  ]);
  assert.equal(groups.size, 1);
  assert.equal(groups.get("example").links.size, 1);
  assert.deepEqual([...groups.get("example").periods], ["2026-10", "2026-11"]);
});
