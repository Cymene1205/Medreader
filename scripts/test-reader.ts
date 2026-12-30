import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { type ReadingPage, layoutPage, ocrParagraphs, readLayout, paragraphsForPages } from "../src/lib/reader-layout";
import {
  assembleTranslation,
  translationUnits,
  MAX_CHARS,
  batches,
  checkTranslation,
  parseTranslations,
} from "../src/lib/reading-translation";

function run(raw: string, page: number, item: number, x: number, y: number, width = 0.39, height = 0.012) {
  return { raw, page, item, x, y, width, height };
}

async function main() {
  const columns = [0.07, 0.53].map((x, col) =>
    Array.from({ length: 8 }, (_, i) =>
      run(
        (col === 0 ? "Left" : "Right") + " column sequence number " + (i + 1) + ".",
        1,
        col * 8 + i,
        x,
        0.15 + i * 0.018,
      ),
    ),
  );
  const ordered = columns.flat();
  for (const rows of [ordered, columns[0].flatMap((r, i) => [r, columns[1][i]]), [...columns[1], ...columns[0]]]) {
    const parsed = layoutPage(1, rows);
    assert.deepEqual(
      parsed.lines.map((l) => l.text),
      ordered.map((r) => r.raw),
    );
  }
  const column = (x: number, y: number, width: number, name: string, start: number) =>
    Array.from({ length: 6 }, (_, i) =>
      run(name + " continuous body text row " + i, 1, start + i, x, y + i * 0.015, width, 0.011),
    );
  const changingLayout = [
    ...column(0.06, 0.08, 0.425, "Caption A", 0),
    ...column(0.51, 0.08, 0.425, "Caption B", 10),
    ...column(0.06, 0.19, 0.275, "Left", 20),
    ...column(0.36, 0.19, 0.275, "Center", 30),
    ...column(0.66, 0.192, 0.275, "Right", 40),
  ];
  for (const runs of [changingLayout, [...changingLayout].reverse()]) {
    const sections = paragraphsForPages([layoutPage(1, runs)]);
    assert.deepEqual(
      sections.map((s) => s.parts.map((r) => r.item)),
      [0, 10, 20, 30, 40].map((first) => Array.from({ length: 6 }, (_, i) => first + i)),
    );
  }
  const opening = layoutPage(1, [
    ...column(0.06, 0.12, 0.575, "Abstract", 0),
    ...column(0.66, 0.12, 0.275, "Side", 10),
    ...column(0.06, 0.24, 0.275, "Left", 20),
    ...column(0.36, 0.24, 0.275, "Center", 30),
    ...column(0.66, 0.24, 0.275, "Side", 40),
  ]);
  assert.deepEqual(
    opening.lines.filter((l) => l.runs[0].item % 10 === 0).map((l) => l.runs[0].item),
    [0, 20, 30, 10, 40],
  );
  console.log("PASS: mixed two and three column regions, spanning abstract and separate sidebar");
  const cross = paragraphsForPages([
    layoutPage(1, [
      run("At baseline, nine participants were", 1, 0, 0.53, 0.9),
      run("Footnote and affiliations.", 1, 1, 0.06, 0.93, 0.6, 0.007),
    ]),
    layoutPage(2, [
      run("Figure 1. Results over 24 weeks.", 2, 0, 0.07, 0.12, 0.27, 0.009),
      run("deemed to be responders.", 2, 1, 0.07, 0.53),
    ]),
  ]);
  const joined = cross.find((s) => s.text.startsWith("At baseline"));
  assert.equal(joined?.text, "At baseline, nine participants were deemed to be responders.");
  assert.deepEqual(joined?.pages, [1, 2]);
  assert.equal(layoutPage(3, []).quality, "image");
  assert.equal(ocrParagraphs(3, ["OCR page text."])[0].parts.length, 0);
  const pair = paragraphsForPages([layoutPage(1, [run("First phrase. Second phrase.", 1, 0, 0.06, 0.15)])]);
  assert.equal(pair.length, 1);
  assert.equal(pair[0].text, "First phrase. Second phrase.");
  const paragraphs = paragraphsForPages([
    layoutPage(1, [
      run("Results", 1, 0, 0.06, 0.12, 0.15, 0.016),
      run("First passage. The next line", 1, 1, 0.06, 0.15),
      run("continues here. More results.", 1, 2, 0.06, 0.167),
      run("Second paragraph. Same baseline style.", 1, 3, 0.074, 0.184),
      run("Another line in the second paragraph.", 1, 4, 0.06, 0.201),
      run("Third paragraph after a blank line.", 1, 5, 0.06, 0.24),
    ]),
  ]);
  assert.deepEqual(
    paragraphs.map((p) => p.parts.length),
    [1, 2, 2, 1],
  );
  assert.equal(paragraphs[1].text, "First passage. The next line continues here. More results.");
  assert.equal(paragraphs[2].text, "Second paragraph. Same baseline style. Another line in the second paragraph.");
  const ocr = ocrParagraphs(1, [
    "Recovered text. Second sentence.\nStill here.\n\nNew paragraph.",
    "Other block.",
  ]);
  assert.equal(ocr.length, 3);
  assert.equal(ocr[0].text, "Recovered text. Second sentence. Still here.");
  const long = { id: "p-1-1", text: "Long medical paragraph. Another finding. ".repeat(210).trim() };
  const units = translationUnits(long);
  assert(units.length > 1 && units.every((part) => part.text.length <= MAX_CHARS));
  assert.equal(units.map((part) => part.text).join(" "), long.text);
  const map = new Map(units.map(({ id }, i) => [id, { id, zh: "译文" + i, cached: true, warnings: [] }]));
  assert.equal(assembleTranslation(long, units, map)?.zh, units.map((_, i) => "译文" + i).join(""));
  map.delete(units[0].id);
  assert.equal(assembleTranslation(long, units, map), undefined);
  assert.equal(batches(Array.from({ length: 14 }, (_, i) => ({ id: String(i), text: "sample" }))).length, 3);
  assert.equal(batches([0, 1, 2].map((i) => ({ id: String(i), text: "A".repeat(1600) }))).length, 2);
  const rows = [
    { id: "a", text: "First." },
    { id: "b", text: "Second." },
  ];
  const out = parseTranslations('{"b":"第二段","a":"第一段","c":"别的内容"}', rows);
  assert.deepEqual(
    [...out],
    [
      ["a", "第一段"],
      ["b", "第二段"],
    ],
  );
  assert.equal(parseTranslations('{"b":"Second.","a":"第一段"}', rows).size, 1);
  assert.equal(parseTranslations("没有编号", rows).size, 0);
  assert.equal(parseTranslations("单段译文", rows.slice(0, 1)).get("a"), "单段译文");
  assert(
    checkTranslation("At 24 weeks, HDRS-17 decreased by greater than 50%.", "HDRS-17 下降 50% 以上。").length >= 2,
  );
  assert.deepEqual(checkTranslation("P < 0.031", "P < 0.031"), []);
  assert(checkTranslation("Grey lines indicate individuals.", "虚线表示个体。").length);
  assert(checkTranslation("Error bars indicate standard deviation.", "标准差。").length);
  console.log(
    "PASS: columns, cross-page references, image-only pages, batching, result alignment and translation checks",
  );
  if (!process.argv[2]) return;
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  Object.assign(globalThis, { pdfjsWorker: await import("pdfjs-dist/legacy/build/pdf.worker.mjs") });
  const task = pdf.getDocument({ data: new Uint8Array(await readFile(process.argv[2])), verbosity: 0 });
  try {
    const doc = await task.promise;
    if (process.argv.includes("--science")) {
      const pages: ReadingPage[] = [];
      for (let n = 1; n <= doc.numPages; n++) pages.push(await readLayout(await doc.getPage(n)));
      const ps = paragraphsForPages(pages);
      const visible = (page: number) => ps.filter((p) => p.pages.includes(page) && !p.secondary);
      const first = visible(1);
      assert(first.some((p) => p.text.includes("ALS and FTD precision medicine")));
      assert(first.some((p) => p.text.startsWith("Amyotrophic lateral sclerosis")));
      assert(
        first.findIndex((p) => p.text.includes("dependent expression in vitro")) >
          first.findIndex((p) => p.text.includes("A major barrier")),
      );
      assert(!visible(2).some((p) => /^[-−]ve$|^Cryptic Constitutive/.test(p.text)));
      const left = visible(8).find((p) => p.text.includes("of gene therapy expression by exploiting the"));
      const middle = visible(8).find((p) => p.text.includes("During the development of TDP-REGv2"));
      assert(left && middle);
      assert(left.text.startsWith("We have developed") && left.text.includes("predictable splicing changes"));
      assert(middle.text.includes("created an algorithm, SpliceNouveau"));
      assert(left.parts.every((r) => r.page === 8 && r.x + r.width < 0.35));
      assert(middle.parts.every((r) => r.page === 8 && r.x > 0.35 && r.x + r.width < 0.65));
      assert(visible(8).indexOf(left) < visible(8).indexOf(middle));
      console.log("PASS: Science first page title, drop cap, figure labels and isolated page 8 highlights");
      return;
    }
    const pages = await Promise.all([1, 2, 3].map(async (n) => readLayout(await doc.getPage(n))));
    const paragraphs = paragraphsForPages(pages);
    for (const s of paragraphs)
      for (const r of s.parts) {
        assert(r.x >= 0 && r.y >= 0 && r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001);
        assert(r.start >= 0 && r.end > r.start);
      }
    for (const start of [
      "At the study endpoint",
      "Error bars indicate standard deviation",
      "At an individual level",
      "For example, while depression",
    ]) {
      const row = paragraphs.find((s) => s.text.includes(start));
      assert(row && !row.secondary, start);
      if (start.startsWith("At an") || start.startsWith("For example")) assert.equal(row.pages.length, 2);
    }
    const abstract = paragraphs.find((p) => p.text.startsWith("Deep brain stimulation"));
    assert(
      abstract &&
        abstract.text.includes("At the study endpoint") &&
        abstract.text.includes("Our results demonstrate"),
    );
    assert.equal(translationUnits(abstract).length, 1);
    assert.equal(paragraphs.filter((p) => !p.secondary && p.pages.includes(1)).length, 4);
    const caption = paragraphs.find((p) => p.text.startsWith("Fig. 1"));
    assert(
      caption?.text.includes("Error bars indicate standard deviation") &&
        caption.text.includes("frontostriatal fibres."),
    );
    console.log("PASS: real-paper abstract, figure caption, two cross-page paragraphs and normalized locations");
  } finally {
    await task.destroy();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
